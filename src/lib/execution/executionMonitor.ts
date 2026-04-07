// ============================================================
// Phoenix v8.5 — Execution Heartbeat Monitor
//
// Detects blocked/stuck executions that the policy enforcer
// cannot catch. The policy enforcer checks resource limits,
// but it cannot detect:
//   - Tool call freeze (promise never resolves)
//   - Async deadlock
//   - Silent hangs (no progress but status=EXECUTING)
//
// Pattern: execution sets lastBeat on each step transition,
// monitor loop checks for stale heartbeats and cancels zombies.
//
// Loop: "execution-monitor" (supervisor registered, background)
// ============================================================

import { ExecutionStore } from "./store";
import { registerLoop, startLoop, stopLoop, runtimeLog } from "@/lib/runtime-supervisor";
import type { ExecutionRecord, ExecutionStatus } from "@/lib/platform/types";

// ── Types ───────────────────────────────────────────────────

/** Monitor configuration */
export interface ExecutionMonitorConfig {
  /** Heartbeat timeout in ms — if no beat for this long, execution is stuck (default: 120s) */
  heartbeatTimeoutMs: number;
  /** Monitor check interval in ms (default: 30s) */
  checkIntervalMs: number;
  /** Whether to auto-cancel stuck executions (default: true) */
  autoCancel: boolean;
}

/** Default monitor configuration */
export const DEFAULT_MONITOR_CONFIG: ExecutionMonitorConfig = {
  heartbeatTimeoutMs: 120_000, // 2 minutes
  checkIntervalMs: 30_000,     // 30 seconds
  autoCancel: true,
};

/** Status of a monitored execution */
export interface MonitoredExecution {
  executionId: string;
  status: ExecutionStatus;
  lastBeatAt: number;
  staleMs: number;
  stuck: boolean;
  goal: string;
}

/** Monitor statistics */
export interface ExecutionMonitorStats {
  /** Total monitor checks performed */
  totalChecks: number;
  /** Total executions detected as stuck */
  totalStuck: number;
  /** Total executions auto-cancelled */
  totalCancelled: number;
  /** Currently monitored execution count */
  monitoredCount: number;
  /** Currently stuck execution count */
  stuckCount: number;
  /** Last check timestamp */
  lastCheckAt: number;
  /** Active configuration */
  config: ExecutionMonitorConfig;
}

// ── ExecutionMonitor ────────────────────────────────────────

/** Global singleton key */
const MONITOR_KEY = "__phoenixExecutionMonitor";
const MONITOR_LOOP_NAME = "execution-monitor";

/**
 * Execution Heartbeat Monitor.
 *
 * Runs a supervisor-registered loop that checks all active executions
 * for stale heartbeats. If an execution hasn't beaten within the
 * configured timeout, it is marked as stuck and optionally cancelled.
 *
 * The execution engine is responsible for calling `updateHeartbeat()`
 * on each step transition. If the engine fails to beat, the monitor
 * will detect the execution as stuck.
 *
 * @example
 * ```ts
 * // In the execution engine, on each step transition:
 * executionMonitor?.updateHeartbeat(executionId);
 *
 * // Monitor runs automatically as a supervisor loop
 * ```
 */
export class ExecutionMonitor {
  /** Reference to execution record store */
  private store: ExecutionStore;

  /** Monitor configuration */
  private config: ExecutionMonitorConfig;

  /** Heartbeat timestamps per execution */
  private heartbeats: Map<string, number> = new Map();

  /** Whether the monitor loop is running */
  private running: boolean;

  /** Cumulative statistics */
  private stats: {
    totalChecks: number;
    totalStuck: number;
    totalCancelled: number;
    lastCheckAt: number;
  };

  /** Optional callback when an execution is cancelled */
  onCancel?: (executionId: string, reason: string) => void;

  /**
   * Create a new ExecutionMonitor.
   *
   * @param store - The execution record store
   * @param config - Optional configuration overrides
   */
  constructor(store: ExecutionStore, config?: Partial<ExecutionMonitorConfig>) {
    this.store = store;
    this.config = { ...DEFAULT_MONITOR_CONFIG, ...config };
    this.running = false;
    this.stats = {
      totalChecks: 0,
      totalStuck: 0,
      totalCancelled: 0,
      lastCheckAt: 0,
    };
  }

  // ══════════════════════════════════════════════════════════
  // HEARTBEAT API
  // ══════════════════════════════════════════════════════════

  /**
   * Update the heartbeat for an execution.
   *
   * Should be called by the execution engine on every step transition:
   * startStep, completeStep, failStep. This is the "I'm alive" signal.
   *
   * @param executionId - The execution to beat for
   */
  updateHeartbeat(executionId: string): void {
    this.heartbeats.set(executionId, Date.now());
  }

  /**
   * Remove heartbeat tracking for an execution.
   *
   * Should be called when an execution reaches a terminal state.
   *
   * @param executionId - The execution to remove
   */
  removeHeartbeat(executionId: string): void {
    this.heartbeats.delete(executionId);
  }

  /**
   * Get the last heartbeat timestamp for an execution.
   *
   * @param executionId - The execution to query
   * @returns Timestamp of last heartbeat, or 0 if never beaten
   */
  getLastBeat(executionId: string): number {
    return this.heartbeats.get(executionId) ?? 0;
  }

  // ══════════════════════════════════════════════════════════
  // MONITOR LOOP
  // ══════════════════════════════════════════════════════════

  /**
   * Start the execution monitor loop.
   *
   * Registers a "background" priority loop with the supervisor.
   * The loop checks all active executions for stale heartbeats.
   */
  start(): void {
    if (this.running) return;

    registerLoop(MONITOR_LOOP_NAME, () => this.checkStuckExecutions(), this.config.checkIntervalMs, {
      priority: "normal",
      autoRestart: true,
      jitterPercent: 10,
      maxBackoffExponent: 4,
    });

    startLoop(MONITOR_LOOP_NAME);
    this.running = true;

    runtimeLog("info", `Execution Monitor started (timeout: ${this.config.heartbeatTimeoutMs}ms, interval: ${this.config.checkIntervalMs}ms, autoCancel: ${this.config.autoCancel})`, {
      component: "ExecutionMonitor",
    });
  }

  /**
   * Stop the execution monitor loop.
   */
  stop(): void {
    if (!this.running) return;

    stopLoop(MONITOR_LOOP_NAME);
    this.running = false;

    runtimeLog("info", `Execution Monitor stopped (checks: ${this.stats.totalChecks}, stuck: ${this.stats.totalStuck}, cancelled: ${this.stats.totalCancelled})`, {
      component: "ExecutionMonitor",
    });
  }

  /**
   * Check all active executions for stale heartbeats.
   *
   * Called by the supervisor loop on each tick.
   * For each stuck execution:
   * 1. Log a warning
   * 2. If autoCancel is enabled, call onCancel callback
   * 3. Clean up heartbeat tracking
   */
  checkStuckExecutions(): void {
    this.stats.totalChecks++;
    this.stats.lastCheckAt = Date.now();

    const now = Date.now();
    const activeExecutions = this.store.query().filter(
      (r) => r.status === "EXECUTING" || r.status === "REFLECTING" || r.status === "RETRYING"
    );

    let stuckThisCheck = 0;

    for (const execution of activeExecutions) {
      const lastBeat = this.heartbeats.get(execution.id) ?? execution.startedAt ?? execution.createdAt;
      const staleMs = now - lastBeat;

      // Check if execution is stuck (no heartbeat within timeout)
      if (staleMs > this.config.heartbeatTimeoutMs) {
        stuckThisCheck++;
        this.stats.totalStuck++;

        runtimeLog("warn", `Stuck execution detected: ${execution.id.slice(0, 8)} — no heartbeat for ${Math.round(staleMs / 1000)}s (goal: "${execution.goal.slice(0, 50)}")`, {
          component: "ExecutionMonitor",
        });

        // Auto-cancel if configured
        if (this.config.autoCancel && this.onCancel) {
          try {
            const reason = `Execution stuck: no heartbeat for ${Math.round(staleMs / 1000)}s (timeout: ${this.config.heartbeatTimeoutMs}ms)`;
            this.onCancel(execution.id, reason);
            this.stats.totalCancelled++;
          } catch (err) {
            const errorStr = err instanceof Error ? err.message : String(err);
            runtimeLog("error", `Failed to cancel stuck execution ${execution.id.slice(0, 8)}: ${errorStr}`, {
              component: "ExecutionMonitor",
            });
          }
        }

        // Clean up heartbeat for terminal or cancelled executions
        this.heartbeats.delete(execution.id);
      }
    }

    if (stuckThisCheck > 0) {
      runtimeLog("warn", `Monitor check #${this.stats.totalChecks}: ${stuckThisCheck} stuck execution(s) detected (monitored: ${activeExecutions.length})`, {
        component: "ExecutionMonitor",
      });
    }
  }

  // ══════════════════════════════════════════════════════════
  // QUERY
  // ══════════════════════════════════════════════════════════

  /**
   * Get the current list of monitored executions with stale status.
   *
   * @returns Array of monitored execution statuses
   */
  getMonitoredExecutions(): MonitoredExecution[] {
    const now = Date.now();
    const activeExecutions = this.store.query().filter(
      (r) => r.status === "EXECUTING" || r.status === "REFLECTING" || r.status === "RETRYING"
    );

    return activeExecutions.map((r) => {
      const lastBeat = this.heartbeats.get(r.id) ?? r.startedAt ?? r.createdAt;
      const staleMs = now - lastBeat;
      return {
        executionId: r.id,
        status: r.status,
        lastBeatAt: lastBeat,
        staleMs,
        stuck: staleMs > this.config.heartbeatTimeoutMs,
        goal: r.goal,
      };
    });
  }

  /**
   * Get monitor statistics.
   *
   * @returns ExecutionMonitorStats snapshot
   */
  getStats(): ExecutionMonitorStats {
    const monitored = this.getMonitoredExecutions();
    return {
      totalChecks: this.stats.totalChecks,
      totalStuck: this.stats.totalStuck,
      totalCancelled: this.stats.totalCancelled,
      monitoredCount: monitored.length,
      stuckCount: monitored.filter((m) => m.stuck).length,
      lastCheckAt: this.stats.lastCheckAt,
      config: { ...this.config },
    };
  }

  /**
   * Check if the monitor loop is running.
   */
  isRunning(): boolean {
    return this.running;
  }
}

// ── Singleton Management ───────────────────────────────────

/**
 * Initialize the execution monitor singleton.
 *
 * @param store - The execution record store
 * @param config - Optional configuration overrides
 * @returns The singleton ExecutionMonitor instance
 */
export function initExecutionMonitor(
  store: ExecutionStore,
  config?: Partial<ExecutionMonitorConfig>
): ExecutionMonitor {
  const g = globalThis as unknown as Record<string, unknown>;
  if (!g[MONITOR_KEY]) {
    g[MONITOR_KEY] = new ExecutionMonitor(store, config);
    runtimeLog("info", "Phoenix Execution Monitor initialized", {
      component: "ExecutionMonitor",
    });
  }
  return g[MONITOR_KEY] as ExecutionMonitor;
}

/**
 * Get the execution monitor singleton.
 *
 * @returns The singleton ExecutionMonitor instance, or undefined
 */
export function getExecutionMonitor(): ExecutionMonitor | undefined {
  const g = globalThis as unknown as Record<string, unknown>;
  return g[MONITOR_KEY] as ExecutionMonitor | undefined;
}
