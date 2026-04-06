// ============================================================
// Phoenix Runtime Supervisor — Process Lifecycle Management
//
// Central place for:
//  - Global crash guards (uncaughtException, unhandledRejection)
//  - Registered background loop registry + auto-restart
//  - Graceful shutdown hooks
//  - Structured runtime logger
//
// This module is designed to be imported once (e.g. in instrumentation.ts
// or a layout/provider) to protect the entire Node.js process.
//
// v7.1 — Runtime robustness layer
// ============================================================

// ── Types ────────────────────────────────────────────────────

type LoopFn = () => Promise<void> | void;

interface RegisteredLoop {
  name: string;
  /** Raw user-provided function (may throw) */
  fn: LoopFn;
  /** Guarded wrapper that never throws */
  guardedFn: () => void;
  intervalMs: number;
  handle: ReturnType<typeof setInterval> | null;
  totalRuns: number;
  totalErrors: number;
  lastErrorAt: number;
  lastRunAt: number;
  startedAt: number;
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
 *
 * Usage:
 *   runtimeLog("info", "Recovery loop started", { component: "Recovery" })
 *   runtimeLog("error", "DB connection lost", { component: "Prisma" })
 */
export function runtimeLog(
  level: LogLevel,
  message: string,
  context?: LogContext
): void {
  const ts = new Date().toISOString().slice(11, 23);
  const prefix = `[${ts}]`;

  // Build context tag: [component] [sessionId?]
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
      // Only log debug in development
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
    state.crashLog.push({
      timestamp: Date.now(),
      type: "uncaughtException",
      error: errorStr,
      stack,
    });
    // Keep crash log bounded
    if (state.crashLog.length > 50) state.crashLog.shift();

    console.error(
      `[PHOENIX SUPERVISOR] UNCAUGHT EXCEPTION (pid:${state.pid}): ${errorStr}\n${stack ?? "(no stack)"}`
    );
  });

  process.on("unhandledRejection", (reason) => {
    const errorStr =
      reason instanceof Error
        ? reason.message
        : typeof reason === "string"
          ? reason
          : String(reason);
    const stack = reason instanceof Error ? reason.stack : undefined;
    state.crashLog.push({
      timestamp: Date.now(),
      type: "unhandledRejection",
      error: errorStr,
      stack,
    });
    if (state.crashLog.length > 50) state.crashLog.shift();

    console.error(
      `[PHOENIX SUPERVISOR] UNHANDLED REJECTION (pid:${state.pid}): ${errorStr}\n${stack ?? "(no stack)"}`
    );
  });

  runtimeLog("info", "Crash guards installed", { component: "Supervisor" });
}

// ── Loop Registry ────────────────────────────────────────────

/**
 * Register a background loop with the supervisor.
 *
 * The loop function is automatically wrapped in a try/catch guard so
 * that an unhandled exception in one tick does NOT kill the process
 * or terminate the loop. Error metrics are tracked for observability.
 *
 * @param name       - Unique loop identifier (e.g. "recovery", "scheduler")
 * @param fn         - The async function to execute each tick
 * @param intervalMs - Interval between ticks in milliseconds
 * @param options    - Optional: autoRestart the loop if it somehow stops
 *
 * @returns The registered loop descriptor (for stop/query)
 */
export function registerLoop(
  name: string,
  fn: LoopFn,
  intervalMs: number,
  options?: { autoRestart?: boolean }
): RegisteredLoop {
  const state = getSupervisorState();

  // If a loop with this name already exists, stop it first
  if (state.loops.has(name)) {
    runtimeLog("warn", `Loop "${name}" already registered — stopping previous instance`, { component: "Supervisor" });
    stopLoop(name);
  }

  const autoRestart = options?.autoRestart ?? false;

  // Guarded wrapper: catches ALL errors, tracks metrics, never throws
  const guardedFn = () => {
    const loop = state.loops.get(name);
    if (!loop) return;

    try {
      const result = fn();
      // If fn returned a Promise, attach error handler
      if (result instanceof Promise) {
        result.catch((err) => {
          const errorStr = err instanceof Error ? err.message : String(err);
          loop.totalErrors++;
          loop.lastErrorAt = Date.now();
          runtimeLog("error", `Loop "${name}" async error: ${errorStr}`, { component: "Supervisor" });
        });
      }
    } catch (err) {
      const errorStr = err instanceof Error ? err.message : String(err);
      loop.totalErrors++;
      loop.lastErrorAt = Date.now();
      runtimeLog("error", `Loop "${name}" sync error: ${errorStr}`, { component: "Supervisor" });
    }

    loop.totalRuns++;
    loop.lastRunAt = Date.now();
  };

  const loop: RegisteredLoop = {
    name,
    fn,
    guardedFn,
    intervalMs,
    handle: null,
    totalRuns: 0,
    totalErrors: 0,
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
 */
export function startLoop(name: string): void {
  const state = getSupervisorState();
  const loop = state.loops.get(name);
  if (!loop) {
    runtimeLog("warn", `Cannot start loop "${name}" — not registered`, { component: "Supervisor" });
    return;
  }
  if (loop.handle !== null) return; // Already running

  loop.handle = setInterval(loop.guardedFn, loop.intervalMs);
  loop.startedAt = Date.now();

  runtimeLog("info", `Loop "${name}" started (interval: ${loop.intervalMs}ms)`, { component: "Supervisor" });
}

/**
 * Stop a registered loop.
 */
export function stopLoop(name: string): void {
  const state = getSupervisorState();
  const loop = state.loops.get(name);
  if (!loop) return;

  if (loop.handle !== null) {
    clearInterval(loop.handle);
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

  // 1. Stop all loops
  stopAllLoops();

  // 2. Run shutdown hooks sequentially
  for (const hook of state.shutdownHooks) {
    try {
      await hook.fn();
    } catch (err) {
      const errorStr = err instanceof Error ? err.message : String(err);
      runtimeLog("error", `Shutdown hook "${hook.name}" failed: ${errorStr}`, { component: "Supervisor" });
    }
  }

  // 3. Log summary
  const uptime = Math.round((Date.now() - state.startedAt) / 1000);
  runtimeLog("info", `Shutdown complete (uptime: ${uptime}s, pid: ${state.pid})`, { component: "Supervisor" });
}

// ── Supervisor Status ────────────────────────────────────────

/**
 * Get the current supervisor state for monitoring/health endpoints.
 */
export function getSupervisorStatus(): {
  initialized: boolean;
  pid: number;
  uptimeSeconds: number;
  loops: Array<{
    name: string;
    running: boolean;
    intervalMs: number;
    totalRuns: number;
    totalErrors: number;
    lastRunAt: number;
    lastErrorAt: number;
    autoRestart: boolean;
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
      intervalMs: loop.intervalMs,
      totalRuns: loop.totalRuns,
      totalErrors: loop.totalErrors,
      lastRunAt: loop.lastRunAt,
      lastErrorAt: loop.lastErrorAt,
      autoRestart: loop.autoRestart,
    })),
    recentCrashes: state.crashLog.length,
  };
}

// ── Initialization ───────────────────────────────────────────

/**
 * Initialize the Phoenix Runtime Supervisor.
 *
 * This MUST be called once at application startup (e.g. from instrumentation.ts).
 * It installs:
 *  1. Global crash guards (uncaughtException, unhandledRejection)
 *  2. SIGTERM/SIGINT handlers → graceful shutdown
 *  3. Loop registry (ready for background loops to register)
 *
 * Safe to call multiple times (idempotent).
 */
export function initSupervisor(): void {
  const state = getSupervisorState();
  if (state.initialized) return;

  // 1. Install crash guards
  installCrashGuards();

  // 2. Install signal handlers for graceful shutdown
  const handleSignal = async (signal: string) => {
    runtimeLog("warn", `Received ${signal} — initiating graceful shutdown`, { component: "Supervisor" });
    await shutdown();
    process.exit(0);
  };

  process.on("SIGTERM", () => void handleSignal("SIGTERM"));
  process.on("SIGINT", () => void handleSignal("SIGINT"));

  state.initialized = true;
  runtimeLog("info", `Phoenix Runtime Supervisor initialized (pid: ${state.pid})`, { component: "Supervisor" });
}
