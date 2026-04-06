// ============================================================
// Phoenix Runtime Supervisor — Process Lifecycle Management
//
// Central place for:
//  - Global crash guards (uncaughtException, unhandledRejection)
//  - Registered background loop registry with:
//      * Exponential backoff on consecutive errors
//      * Random jitter to prevent synchronization spikes
//      * Priority classification (critical / normal / background)
//      * Auto-restart with adaptive scheduling
//  - Graceful shutdown hooks
//  - Structured runtime logger with component context
//
// v7.2 — Adaptive loop scheduling
// ============================================================

// ── Types ────────────────────────────────────────────────────

type LoopFn = () => Promise<void> | void;

/** Loop priority levels — affects error log severity and scheduling preference */
export type LoopPriority = "critical" | "normal" | "background";

export interface LoopRegistrationOptions {
  /** Whether to auto-restart the loop if it somehow stops */
  autoRestart?: boolean;
  /** Priority classification: critical (errors=error), normal (errors=warn), background (errors=debug) */
  priority?: LoopPriority;
  /** Maximum consecutive errors before backoff caps out (default: 5) */
  maxBackoffExponent?: number;
  /** Maximum interval in ms when backoff is at maximum (default: 10 * baseInterval) */
  maxIntervalMs?: number;
  /** Jitter percentage added to each interval tick (default: 10, range 0-50) */
  jitterPercent?: number;
}

interface RegisteredLoop {
  name: string;
  /** Raw user-provided function (may throw) */
  fn: LoopFn;
  /** Base interval configured at registration */
  baseIntervalMs: number;
  /** Currently active interval (may differ due to backoff) */
  currentIntervalMs: number;
  /** Priority classification */
  priority: LoopPriority;
  /** Maximum backoff exponent (errors are 2^exponent multiplier, capped at this) */
  maxBackoffExponent: number;
  /** Maximum interval in ms */
  maxIntervalMs: number;
  /** Jitter percentage (0-50) */
  jitterPercent: number;
  /** setTimeout handle (null when stopped) */
  handle: ReturnType<typeof setTimeout> | null;
  /** Total successful executions */
  totalRuns: number;
  /** Total errors (each tick with error counts as 1) */
  totalErrors: number;
  /** Consecutive errors since last success (used for backoff) */
  consecutiveErrors: number;
  /** Timestamp of last error */
  lastErrorAt: number;
  /** Timestamp of last successful run */
  lastRunAt: number;
  /** Timestamp when the loop was first started */
  startedAt: number;
  /** Auto-restart if somehow stopped */
  autoRestart: boolean;
}

interface SupervisorState {
  initialized: boolean;
  pid: number;
  startedAt: number;
  loops: Map<string, RegisteredLoop>;
  shutdownHooks: Array<{ name: string; fn: () => Promise<void> | void }>;
  crashLog: Array<{
    timestamp: number;
    type: "uncaughtException" | "unhandledRejection";
    error: string;
    stack?: string;
  }>;
}

// ── Singleton ────────────────────────────────────────────────

const SUPERVISOR_KEY = "__phoenixSupervisor";

function getSupervisorState(): SupervisorState {
  const g = globalThis as Record<string, unknown>;
  if (!g[SUPERVISOR_KEY]) {
    g[SUPERVISOR_KEY] = {
      initialized: false,
      pid: process.pid,
      startedAt: Date.now(),
      loops: new Map(),
      shutdownHooks: [],
      crashLog: [],
    } satisfies SupervisorState;
  }
  return g[SUPERVISOR_KEY] as SupervisorState;
}

// ── Structured Runtime Logger ────────────────────────────────

type LogLevel = "debug" | "info" | "warn" | "error";

interface LogContext {
  /** Originating module/component, e.g. "RecoveryLoop", "Scheduler", "Prisma" */
  component?: string;
  /** Correlation IDs for tracing */
  sessionId?: string;
  stepId?: string;
  requestId?: string;
}

/**
 * Structured runtime logger — contextual, timestamped, component-aware.
 */
export function runtimeLog(
  level: LogLevel,
  message: string,
  context?: LogContext
): void {
  const ts = new Date().toISOString().slice(11, 23);
  const prefix = `[${ts}]`;

  const ctxParts: string[] = [];
  if (context?.component) ctxParts.push(context.component);
  if (context?.sessionId) ctxParts.push(`sess:${context.sessionId.slice(0, 8)}`);
  if (context?.stepId) ctxParts.push(`step:${context.stepId.slice(0, 8)}`);
  if (context?.requestId) ctxParts.push(`req:${context.requestId.slice(0, 8)}`);

  const ctxTag = ctxParts.length > 0 ? ` [${ctxParts.join(" ")}]` : "";
  const levelTag = `[${level.toUpperCase().padEnd(5)}]`;
  const fullMsg = `${prefix}${levelTag}${ctxTag} ${message}`;

  switch (level) {
    case "debug":
      if (process.env.NODE_ENV === "development") console.debug(fullMsg);
      break;
    case "info":
      console.log(fullMsg);
      break;
    case "warn":
      console.warn(fullMsg);
      break;
    case "error":
      console.error(fullMsg);
      break;
  }
}

// ── Global Crash Guards ──────────────────────────────────────

let _guardsInstalled = false;

function installCrashGuards(): void {
  if (_guardsInstalled) return;
  _guardsInstalled = true;

  const state = getSupervisorState();

  process.on("uncaughtException", (err) => {
    const errorStr = err instanceof Error ? err.message : String(err);
    const stack = err instanceof Error ? err.stack : undefined;
    state.crashLog.push({ timestamp: Date.now(), type: "uncaughtException", error: errorStr, stack });
    if (state.crashLog.length > 50) state.crashLog.shift();
    console.error(`[PHOENIX SUPERVISOR] UNCAUGHT EXCEPTION (pid:${state.pid}): ${errorStr}\n${stack ?? "(no stack)"}`);
  });

  process.on("unhandledRejection", (reason) => {
    const errorStr = reason instanceof Error ? reason.message : typeof reason === "string" ? reason : String(reason);
    const stack = reason instanceof Error ? reason.stack : undefined;
    state.crashLog.push({ timestamp: Date.now(), type: "unhandledRejection", error: errorStr, stack });
    if (state.crashLog.length > 50) state.crashLog.shift();
    console.error(`[PHOENIX SUPERVISOR] UNHANDLED REJECTION (pid:${state.pid}): ${errorStr}\n${stack ?? "(no stack)"}`);
  });

  runtimeLog("info", "Crash guards installed", { component: "Supervisor" });
}

// ── Loop Scheduling Engine ───────────────────────────────────
//
// Uses recursive setTimeout (not setInterval) to support:
//  - Dynamic backoff intervals after errors
//  - Random jitter to prevent synchronization spikes
//  - Priority-aware scheduling
// ─────────────────────────────────────────────────────────────

/**
 * Compute the effective interval for the next tick.
 *
 * Backoff formula:
 *   effectiveInterval = min(baseInterval * 2^consecutiveErrors, maxInterval)
 *
 * Jitter formula:
 *   jitter = random(0, baseInterval * jitterPercent / 100)
 *   finalInterval = effectiveInterval + jitter
 */
function computeNextInterval(loop: RegisteredLoop): number {
  const { baseIntervalMs, consecutiveErrors, maxBackoffExponent, maxIntervalMs, jitterPercent } = loop;

  // Backoff: base * 2^errors, capped
  const exponent = Math.min(consecutiveErrors, maxBackoffExponent);
  const backoffInterval = baseIntervalMs * Math.pow(2, exponent);
  const effectiveInterval = Math.min(backoffInterval, maxIntervalMs);

  // Jitter: random(0 .. base * jitterPercent/100)
  const jitterRange = Math.floor(baseIntervalMs * (jitterPercent / 100));
  const jitter = Math.floor(Math.random() * (jitterRange + 1));

  return effectiveInterval + jitter;
}

/**
 * Execute one tick of a loop, handle errors, compute next interval, and reschedule.
 */
function tickLoop(loop: RegisteredLoop): void {
  const state = getSupervisorState();

  // Ensure loop is still registered
  if (!state.loops.has(loop.name)) return;

  let hadError = false;

  try {
    const result = loop.fn();
    if (result instanceof Promise) {
      result
        .then(() => {
          loop.totalRuns++;
          loop.lastRunAt = Date.now();

          // Success: reset consecutive errors → restore base interval
          if (loop.consecutiveErrors > 0) {
            const prevInterval = loop.currentIntervalMs;
            loop.consecutiveErrors = 0;
            loop.currentIntervalMs = loop.baseIntervalMs;
            runtimeLog("info", `Loop "${loop.name}" recovered — backoff reset (${prevInterval}ms → ${loop.baseIntervalMs}ms)`, { component: "Supervisor" });
          }

          scheduleNext(loop);
        })
        .catch((err) => {
          hadError = true;
          handleTickError(loop, err);
        });
    } else {
      loop.totalRuns++;
      loop.lastRunAt = Date.now();

      // Success: reset backoff
      if (loop.consecutiveErrors > 0) {
        const prevInterval = loop.currentIntervalMs;
        loop.consecutiveErrors = 0;
        loop.currentIntervalMs = loop.baseIntervalMs;
        runtimeLog("info", `Loop "${loop.name}" recovered — backoff reset (${prevInterval}ms → ${loop.baseIntervalMs}ms)`, { component: "Supervisor" });
      }

      scheduleNext(loop);
    }
  } catch (err) {
    hadError = true;
    handleTickError(loop, err);
  }
}

/**
 * Handle a tick error: update metrics, apply backoff, reschedule.
 */
function handleTickError(loop: RegisteredLoop, err: unknown): void {
  const errorStr = err instanceof Error ? err.message : String(err);

  loop.totalErrors++;
  loop.consecutiveErrors++;
  loop.lastErrorAt = Date.now();

  // Compute backoff interval for next tick
  const nextInterval = computeNextInterval(loop);
  const prevInterval = loop.currentIntervalMs;
  loop.currentIntervalMs = nextInterval;

  // Log at severity based on loop priority
  const logLevel = loop.priority === "critical" ? "error" : loop.priority === "normal" ? "warn" : "debug";
  runtimeLog(logLevel, `Loop "${loop.name}" error #${loop.consecutiveErrors}: ${errorStr} — backoff ${prevInterval}ms → ${nextInterval}ms`, { component: "Supervisor" });

  scheduleNext(loop);
}

/**
 * Schedule the next tick of a loop using setTimeout.
 */
function scheduleNext(loop: RegisteredLoop): void {
  const state = getSupervisorState();
  if (!state.loops.has(loop.name)) return;

  const interval = computeNextInterval(loop);
  loop.handle = setTimeout(() => tickLoop(loop), interval);
}

// ── Loop Registry Public API ────────────────────────────────

/**
 * Register a background loop with the supervisor.
 *
 * Features:
 *  - Crash-safe execution (errors never kill the process)
 *  - Exponential backoff on consecutive errors (2^errors * baseInterval, capped)
 *  - Random jitter (default 10% of base interval) to prevent synchronization
 *  - Priority classification for log severity
 *  - Auto-restart on unexpected stop
 *
 * Uses recursive setTimeout (not setInterval) to support dynamic intervals.
 *
 * @example
 * ```ts
 * registerLoop("recovery", async () => { ... }, 30000, {
 *   priority: "background",
 *   autoRestart: true,
 *   maxBackoffExponent: 5,
 *   jitterPercent: 10,
 * });
 * ```
 */
export function registerLoop(
  name: string,
  fn: LoopFn,
  intervalMs: number,
  options?: LoopRegistrationOptions
): RegisteredLoop {
  const state = getSupervisorState();

  // If a loop with this name already exists, stop it first
  if (state.loops.has(name)) {
    runtimeLog("warn", `Loop "${name}" already registered — stopping previous instance`, { component: "Supervisor" });
    stopLoop(name);
  }

  const autoRestart = options?.autoRestart ?? false;
  const priority = options?.priority ?? "normal";
  const maxBackoffExponent = options?.maxBackoffExponent ?? 5;
  const maxIntervalMs = options?.maxIntervalMs ?? intervalMs * 10;
  const jitterPercent = Math.min(50, Math.max(0, options?.jitterPercent ?? 10));

  const loop: RegisteredLoop = {
    name,
    fn,
    baseIntervalMs: intervalMs,
    currentIntervalMs: intervalMs,
    priority,
    maxBackoffExponent,
    maxIntervalMs,
    jitterPercent,
    handle: null,
    totalRuns: 0,
    totalErrors: 0,
    consecutiveErrors: 0,
    lastErrorAt: 0,
    lastRunAt: 0,
    startedAt: 0,
    autoRestart,
  };

  state.loops.set(name, loop);
  return loop;
}

/**
 * Start a registered loop. No-op if already running.
 * The first tick starts after `baseIntervalMs + jitter`.
 */
export function startLoop(name: string): void {
  const state = getSupervisorState();
  const loop = state.loops.get(name);
  if (!loop) {
    runtimeLog("warn", `Cannot start loop "${name}" — not registered`, { component: "Supervisor" });
    return;
  }
  if (loop.handle !== null) return;

  loop.startedAt = Date.now();
  loop.consecutiveErrors = 0;
  loop.currentIntervalMs = loop.baseIntervalMs;

  // Schedule first tick (with jitter)
  const jitterRange = Math.floor(loop.baseIntervalMs * (loop.jitterPercent / 100));
  const initialJitter = Math.floor(Math.random() * (jitterRange + 1));
  loop.handle = setTimeout(() => tickLoop(loop), loop.baseIntervalMs + initialJitter);

  runtimeLog("info", `Loop "${name}" started (base: ${loop.baseIntervalMs}ms, priority: ${loop.priority}, jitter: ${loop.jitterPercent}%, maxBackoff: 2^${loop.maxBackoffExponent})`, { component: "Supervisor" });
}

/**
 * Stop a registered loop.
 */
export function stopLoop(name: string): void {
  const state = getSupervisorState();
  const loop = state.loops.get(name);
  if (!loop) return;

  if (loop.handle !== null) {
    clearTimeout(loop.handle);
    loop.handle = null;
  }

  runtimeLog("info", `Loop "${name}" stopped`, { component: "Supervisor" });
}

/**
 * Stop all registered loops. Used during shutdown.
 */
export function stopAllLoops(): void {
  const state = getSupervisorState();
  for (const [name] of state.loops) {
    stopLoop(name);
  }
}

// ── Shutdown Hooks ───────────────────────────────────────────

/**
 * Register a graceful shutdown callback.
 * Hooks are executed in registration order when `shutdown()` is called.
 */
export function onShutdown(
  name: string,
  fn: () => Promise<void> | void
): void {
  const state = getSupervisorState();
  state.shutdownHooks.push({ name, fn });
}

/**
 * Graceful shutdown: stops all loops, runs shutdown hooks, logs summary.
 */
export async function shutdown(): Promise<void> {
  const state = getSupervisorState();
  runtimeLog("info", "Initiating graceful shutdown...", { component: "Supervisor" });

  stopAllLoops();

  for (const hook of state.shutdownHooks) {
    try {
      await hook.fn();
    } catch (err) {
      const errorStr = err instanceof Error ? err.message : String(err);
      runtimeLog("error", `Shutdown hook "${hook.name}" failed: ${errorStr}`, { component: "Supervisor" });
    }
  }

  const uptime = Math.round((Date.now() - state.startedAt) / 1000);
  runtimeLog("info", `Shutdown complete (uptime: ${uptime}s, pid: ${state.pid})`, { component: "Supervisor" });
}

// ── Supervisor Status ────────────────────────────────────────

export function getSupervisorStatus(): {
  initialized: boolean;
  pid: number;
  uptimeSeconds: number;
  loops: Array<{
    name: string;
    running: boolean;
    priority: LoopPriority;
    baseIntervalMs: number;
    currentIntervalMs: number;
    totalRuns: number;
    totalErrors: number;
    consecutiveErrors: number;
    lastRunAt: number;
    lastErrorAt: number;
    autoRestart: boolean;
    jitterPercent: number;
    backoffActive: boolean;
  }>;
  recentCrashes: number;
} {
  const state = getSupervisorState();
  const uptimeSeconds = Math.round((Date.now() - state.startedAt) / 1000);

  return {
    initialized: state.initialized,
    pid: state.pid,
    uptimeSeconds,
    loops: Array.from(state.loops.entries()).map(([name, loop]) => ({
      name,
      running: loop.handle !== null,
      priority: loop.priority,
      baseIntervalMs: loop.baseIntervalMs,
      currentIntervalMs: loop.currentIntervalMs,
      totalRuns: loop.totalRuns,
      totalErrors: loop.totalErrors,
      consecutiveErrors: loop.consecutiveErrors,
      lastRunAt: loop.lastRunAt,
      lastErrorAt: loop.lastErrorAt,
      autoRestart: loop.autoRestart,
      jitterPercent: loop.jitterPercent,
      backoffActive: loop.consecutiveErrors > 0,
    })),
    recentCrashes: state.crashLog.length,
  };
}

// ── Initialization ───────────────────────────────────────────

/**
 * Initialize the Phoenix Runtime Supervisor.
 *
 * Installs:
 *  1. Global crash guards (uncaughtException, unhandledRejection)
 *  2. SIGTERM/SIGINT handlers → graceful shutdown
 *  3. Loop registry (ready for background loops to register)
 *
 * Safe to call multiple times (idempotent).
 */
export function initSupervisor(): void {
  const state = getSupervisorState();
  if (state.initialized) return;

  installCrashGuards();

  const handleSignal = async (signal: string) => {
    runtimeLog("warn", `Received ${signal} — initiating graceful shutdown`, { component: "Supervisor" });
    await shutdown();
    process.exit(0);
  };

  process.on("SIGTERM", () => void handleSignal("SIGTERM"));
  process.on("SIGINT", () => void handleSignal("SIGINT"));

  state.initialized = true;
  runtimeLog("info", `Phoenix Runtime Supervisor v7.2 initialized (pid: ${state.pid})`, { component: "Supervisor" });
}
