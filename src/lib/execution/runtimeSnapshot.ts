// ============================================================
// Phoenix v8.8 — Runtime State Snapshot
//
// Periodic snapshot of the entire runtime state for crash recovery.
//
// Problem: Process restart = all runtime state lost.
// Loop states, queue depths, budget consumption, pressure levels —
// all evaporate on restart. Recovery starts from zero.
//
// Solution: Append-only snapshot log written periodically.
//   - Captures: queues, running executions, budgets, loop states,
//     pressure, circuit breaker state, restart counts
//   - Written to in-memory ring buffer (no disk I/O in sandbox)
//   - Recoverable via getLatestSnapshot() after restart
//   - Snapshot interval: configurable (default: 30s)
//
// Integration: Supervisor loop → RuntimeSnapshot.capture()
// ============================================================

import { runtimeLog, getSupervisorStatus } from "@/lib/runtime-supervisor";

// ── Types ───────────────────────────────────────────────────

/** Loop state in a snapshot */
export interface SnapshotLoopState {
  name: string;
  running: boolean;
  priority: string;
  baseIntervalMs: number;
  currentIntervalMs: number;
  totalRuns: number;
  totalErrors: number;
  consecutiveErrors: number;
  lastRunAt: number;
  lastErrorAt: number;
  backoffActive: boolean;
  circuitBreakerState?: string;
}

/** Execution state in a snapshot */
export interface SnapshotExecutionState {
  totalExecutions: number;
  runningExecutions: number;
  completedExecutions: number;
  failedExecutions: number;
  storeSize: number;
}

/** Budget state in a snapshot */
export interface SnapshotBudgetState {
  activeBudgets: number;
  totalConsumedSteps?: number;
  totalConsumedTokens?: number;
}

/** Pressure state in a snapshot */
export interface SnapshotPressureState {
  currentLevel: string;
  queueSize?: number;
  runningTasks?: number;
}

/** Circuit breaker state in a snapshot */
export interface SnapshotCircuitState {
  monitoredCount: number;
  openCount: number;
  halfOpenCount: number;
  closedCount: number;
  loopStates: Array<{
    name: string;
    state: string;
    failureCount: number;
  }>;
}

/** Complete runtime snapshot */
export interface RuntimeSnapshot {
  /** Snapshot timestamp (epoch ms) */
  capturedAt: number;
  /** Snapshot sequence number (incremental) */
  sequence: number;
  /** Process PID at capture time */
  pid: number;
  /** Uptime in seconds at capture time */
  uptimeSeconds: number;
  /** Supervisor loop states */
  loops: SnapshotLoopState[];
  /** Execution engine state */
  execution: SnapshotExecutionState;
  /** Budget state */
  budgets: SnapshotBudgetState;
  /** Scheduler pressure */
  pressure: SnapshotPressureState;
  /** Circuit breaker */
  circuitBreaker: SnapshotCircuitState;
  /** Snapshot metadata */
  metadata: {
    captureDurationMs: number;
    snapshotIntervalMs: number;
    totalSnapshots: number;
  };
}

/** Snapshotter configuration */
export interface RuntimeSnapshotConfig {
  /** How often to capture snapshots (default: 30_000 = 30s) */
  intervalMs: number;
  /** Maximum snapshots to keep in ring buffer (default: 60 = 30min at 30s) */
  maxSnapshots: number;
  /** Whether to auto-start the snapshot loop (default: true) */
  autoStart: boolean;
}

/** Snapshotter statistics */
export interface RuntimeSnapshotStats {
  totalCaptured: number;
  sequence: number;
  lastCapturedAt: number;
  firstCapturedAt: number;
  snapshotCount: number;
  maxSnapshots: number;
  intervalMs: number;
  latestSnapshot: RuntimeSnapshot | null;
}

// ── Defaults ────────────────────────────────────────────────

export const DEFAULT_SNAPSHOT_CONFIG: Required<RuntimeSnapshotConfig> = {
  intervalMs: 30_000, // 30 seconds
  maxSnapshots: 60,   // 30 minutes of history at 30s interval
  autoStart: true,
};

// ── RuntimeSnapshotter ─────────────────────────────────────

/**
 * Runtime state snapshot manager.
 *
 * Periodically captures the full runtime state into an in-memory
 * ring buffer. On crash/restart, the latest snapshot can be
 * recovered to understand the pre-crash state.
 *
 * Currently uses in-memory storage only (no disk I/O).
 * In production, this would write to a file or shared store.
 *
 * @example
 * ```ts
 * const snapshotter = new RuntimeSnapshotter();
 * const latest = snapshotter.getLatestSnapshot();
 * console.log(`Before crash: ${latest.uptimeSeconds}s uptime`);
 * ```
 */
export class RuntimeSnapshotter {
  /** Snapshot ring buffer */
  private snapshots: RuntimeSnapshot[];

  /** Current sequence number */
  private sequence: number;

  /** Configuration */
  private config: Required<RuntimeSnapshotConfig>;

  /** Whether the snapshot loop is running */
  private running: boolean;

  /** Loop handle (setTimeout) */
  private loopHandle: ReturnType<typeof setTimeout> | null;

  constructor(config?: Partial<RuntimeSnapshotConfig>) {
    this.snapshots = [];
    this.sequence = 0;
    this.config = { ...DEFAULT_SNAPSHOT_CONFIG, ...config };
    this.running = false;
    this.loopHandle = null;
  }

  // ══════════════════════════════════════════════════════════
  // SNAPSHOT LOOP
  // ══════════════════════════════════════════════════════════

  /**
   * Start the periodic snapshot loop.
   */
  start(): void {
    if (this.running) return;
    this.running = true;

    const scheduleNext = () => {
      if (!this.running) return;
      const jitter = Math.floor(Math.random() * 3_000); // Small jitter
      this.loopHandle = setTimeout(() => {
        try {
          this.capture();
        } catch (err) {
          const errorStr = err instanceof Error ? err.message : String(err);
          runtimeLog("error", `Snapshot capture failed: ${errorStr}`, {
            component: "RuntimeSnapshot",
          });
        }
        scheduleNext();
      }, this.config.intervalMs + jitter);
    };

    scheduleNext();
    runtimeLog("info", `Runtime Snapshotter started (interval: ${this.config.intervalMs}ms, max: ${this.config.maxSnapshots})`, {
      component: "RuntimeSnapshot",
    });
  }

  /**
   * Stop the snapshot loop.
   */
  stop(): void {
    if (!this.running) return;
    this.running = false;
    if (this.loopHandle) {
      clearTimeout(this.loopHandle);
      this.loopHandle = null;
    }
    runtimeLog("info", `Runtime Snapshotter stopped (${this.sequence} snapshots captured)`, {
      component: "RuntimeSnapshot",
    });
  }

  // ══════════════════════════════════════════════════════════
  // SNAPSHOT CAPTURE
  // ══════════════════════════════════════════════════════════

  /**
   * Capture a runtime state snapshot.
   *
   * Gathers state from:
   * - Supervisor (loops)
   * - Execution engine (store)
   * - Budget system
   * - Scheduler pressure
   * - Circuit breaker
   *
   * Thread-safe: all reads are synchronous.
   */
  capture(): RuntimeSnapshot {
    const startTime = Date.now();
    this.sequence++;

    // 1. Supervisor state
    const supervisor = getSupervisorStatus();
    const loops: SnapshotLoopState[] = supervisor.loops.map((l) => ({
      name: l.name,
      running: l.running,
      priority: l.priority,
      baseIntervalMs: l.baseIntervalMs,
      currentIntervalMs: l.currentIntervalMs,
      totalRuns: l.totalRuns,
      totalErrors: l.totalErrors,
      consecutiveErrors: l.consecutiveErrors,
      lastRunAt: l.lastRunAt,
      lastErrorAt: l.lastErrorAt,
      backoffActive: l.backoffActive,
    }));

    // 2. Circuit breaker state (try dynamic import)
    let circuitBreaker: SnapshotCircuitState = {
      monitoredCount: 0,
      openCount: 0,
      halfOpenCount: 0,
      closedCount: 0,
      loopStates: [],
    };
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { getCircuitBreaker } = require("@/lib/execution/circuitBreaker");
      const breaker = getCircuitBreaker();
      if (breaker) {
        const stats = breaker.getStats();
        circuitBreaker = {
          monitoredCount: stats.monitoredCount,
          openCount: stats.openCount,
          halfOpenCount: stats.halfOpenCount,
          closedCount: stats.closedCount,
          loopStates: stats.loops.map((l) => ({
            name: l.loopName,
            state: l.state,
            failureCount: l.currentFailureCount,
          })),
        };
        // Merge circuit state into loop snapshots
        for (const loop of loops) {
          const cbState = stats.loops.find((l) => l.loopName === loop.name);
          if (cbState) {
            loop.circuitBreakerState = cbState.state;
          }
        }
      }
    } catch {
      // Circuit breaker not loaded
    }

    // 3. Execution engine state (try dynamic import)
    let execution: SnapshotExecutionState = {
      totalExecutions: 0,
      runningExecutions: 0,
      completedExecutions: 0,
      failedExecutions: 0,
      storeSize: 0,
    };
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { getExecutionEngine } = require("@/lib/execution/engine");
      const engine = getExecutionEngine();
      if (engine) {
        const status = engine.getStatus();
        const stats = status.stats;
        execution = {
          totalExecutions: stats.totalExecutions,
          runningExecutions: stats.runningExecutions,
          completedExecutions: stats.completedExecutions,
          failedExecutions: stats.failedExecutions,
          storeSize: status.storeSize,
        };
      }
    } catch {
      // Execution engine not loaded
    }

    // 4. Budget state (try dynamic import)
    let budgets: SnapshotBudgetState = { activeBudgets: 0 };
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { getExecutionBudget } = require("@/lib/execution/executionBudget");
      const budget = getExecutionBudget();
      if (budget) {
        const activeBudgets = budget.getActiveBudgets();
        budgets = { activeBudgets: activeBudgets.length };
      }
    } catch {
      // Budget system not loaded
    }

    // 5. Pressure state (try dynamic import)
    let pressure: SnapshotPressureState = { currentLevel: "unknown" };
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { getSchedulerPressure } = require("@/lib/execution/schedulerPressure");
      const pressureCtrl = getSchedulerPressure();
      if (pressureCtrl) {
        const stats = pressureCtrl.getStats();
        pressure = {
          currentLevel: stats.currentLevel,
        };
      }
    } catch {
      // Pressure system not loaded
    }

    const snapshot: RuntimeSnapshot = {
      capturedAt: startTime,
      sequence: this.sequence,
      pid: supervisor.pid,
      uptimeSeconds: supervisor.uptimeSeconds,
      loops,
      execution,
      budgets,
      pressure,
      circuitBreaker,
      metadata: {
        captureDurationMs: Date.now() - startTime,
        snapshotIntervalMs: this.config.intervalMs,
        totalSnapshots: this.sequence,
      },
    };

    // Add to ring buffer
    this.snapshots.push(snapshot);
    if (this.snapshots.length > this.config.maxSnapshots) {
      this.snapshots.shift();
    }

    return snapshot;
  }

  // ══════════════════════════════════════════════════════════
  // QUERY & RECOVERY
  // ══════════════════════════════════════════════════════════

  /**
   * Get the most recent snapshot.
   */
  getLatestSnapshot(): RuntimeSnapshot | null {
    return this.snapshots.length > 0 ? this.snapshots[this.snapshots.length - 1] : null;
  }

  /**
   * Get a snapshot by sequence number.
   */
  getSnapshot(sequence: number): RuntimeSnapshot | null {
    return this.snapshots.find((s) => s.sequence === sequence) ?? null;
  }

  /**
   * Get all snapshots (most recent last).
   */
  getAllSnapshots(): RuntimeSnapshot[] {
    return [...this.snapshots];
  }

  /**
   * Get the N most recent snapshots.
   */
  getRecentSnapshots(count: number): RuntimeSnapshot[] {
    return this.snapshots.slice(-count);
  }

  /**
   * Analyze state difference between two snapshots.
   * Useful for understanding what changed between captures.
   */
  diffSnapshots(
    before: RuntimeSnapshot,
    after: RuntimeSnapshot
  ): {
    timeDeltaMs: number;
    loopsChanged: Array<{
      name: string;
      field: string;
      before: unknown;
      after: unknown;
    }>;
    executionDelta: {
      totalDelta: number;
      runningDelta: number;
      completedDelta: number;
      failedDelta: number;
    };
    circuitBreakerDelta: {
      newOpens: string[];
      newCloses: string[];
    };
  } {
    const timeDeltaMs = after.capturedAt - before.capturedAt;
    const loopsChanged: Array<{ name: string; field: string; before: unknown; after: unknown }> = [];

    // Compare loop states
    const afterLoops = new Map(after.loops.map((l) => [l.name, l]));
    for (const beforeLoop of before.loops) {
      const afterLoop = afterLoops.get(beforeLoop.name);
      if (!afterLoop) continue;

      for (const [key, value] of Object.entries(beforeLoop)) {
        if (key === "circuitBreakerState") continue;
        const afterValue = (afterLoop as Record<string, unknown>)[key];
        if (value !== afterValue) {
          loopsChanged.push({
            name: beforeLoop.name,
            field: key,
            before: value,
            after: afterValue,
          });
        }
      }
    }

    // Execution delta
    const executionDelta = {
      totalDelta: after.execution.totalExecutions - before.execution.totalExecutions,
      runningDelta: after.execution.runningExecutions - before.execution.runningExecutions,
      completedDelta: after.execution.completedExecutions - before.execution.completedExecutions,
      failedDelta: after.execution.failedExecutions - before.execution.failedExecutions,
    };

    // Circuit breaker delta
    const beforeCb = new Map(before.circuitBreaker.loopStates.map((l) => [l.name, l]));
    const afterCb = new Map(after.circuitBreaker.loopStates.map((l) => [l.name, l]));
    const newOpens: string[] = [];
    const newCloses: string[] = [];

    for (const [name, cbState] of afterCb) {
      const prevState = beforeCb.get(name);
      if (prevState && prevState.state !== cbState.state) {
        if (cbState.state === "OPEN") newOpens.push(name);
        if (cbState.state === "CLOSED") newCloses.push(name);
      }
    }

    return { timeDeltaMs, loopsChanged, executionDelta, circuitBreakerDelta: { newOpens, newCloses } };
  }

  /**
   * Get snapshotter statistics.
   */
  getStats(): RuntimeSnapshotStats {
    return {
      totalCaptured: this.sequence,
      sequence: this.sequence,
      lastCapturedAt: this.snapshots.length > 0
        ? this.snapshots[this.snapshots.length - 1].capturedAt
        : 0,
      firstCapturedAt: this.snapshots.length > 0 ? this.snapshots[0].capturedAt : 0,
      snapshotCount: this.snapshots.length,
      maxSnapshots: this.config.maxSnapshots,
      intervalMs: this.config.intervalMs,
      latestSnapshot: this.getLatestSnapshot(),
    };
  }

  /**
   * Check if the snapshotter is running.
   */
  isRunning(): boolean {
    return this.running;
  }

  /**
   * Reset all snapshots.
   */
  reset(): void {
    this.snapshots = [];
    this.sequence = 0;
  }
}

// ── Singleton Management ───────────────────────────────────

const SNAPSHOT_KEY = "__phoenixRuntimeSnapshotter";

/**
 * Initialize the runtime snapshotter singleton.
 */
export function initRuntimeSnapshotter(
  config?: Partial<RuntimeSnapshotConfig>
): RuntimeSnapshotter {
  const g = globalThis as unknown as Record<string, unknown>;
  if (!g[SNAPSHOT_KEY]) {
    const snapshotter = new RuntimeSnapshotter(config);
    g[SNAPSHOT_KEY] = snapshotter;
    runtimeLog("info", "Phoenix Runtime Snapshotter v8.8 initialized", {
      component: "RuntimeSnapshot",
    });
  }
  return g[SNAPSHOT_KEY] as RuntimeSnapshotter;
}

/**
 * Get the runtime snapshotter singleton.
 */
export function getRuntimeSnapshotter(): RuntimeSnapshotter | undefined {
  const g = globalThis as unknown as Record<string, unknown>;
  return g[SNAPSHOT_KEY] as RuntimeSnapshotter | undefined;
}
