// ============================================================
// Phoenix v8 Execution Engine — Garbage Collector
//
// Automatic GC loop that prevents memory explosion in the
// in-memory ExecutionStore. Uses a tiered retention policy:
//   1. Full retention: keep complete records (with steps/events)
//   2. Summary retention: strip step details, keep only stats
//   3. Stats retention: keep minimal metadata forever (optional)
//
// The GC runs as a registered supervisor loop with "background"
// priority. Emergency mode triggers when store size exceeds
// the emergency threshold — aggressive removal without compaction.
//
// Singleton via globalThis — matches other v8 modules.
// ============================================================

import { ExecutionStore } from "./store";
import { runtimeLog, registerLoop, startLoop, stopLoop } from "@/lib/runtime-supervisor";
import type { ExecutionRecord, ExecutionStatus } from "@/lib/platform/types";

// ── Retention Policy ─────────────────────────────────────────

/**
 * Configurable retention policy for execution records.
 *
 * Controls how long records are kept at each retention tier
 * before being compacted or removed.
 */
export interface RetentionPolicy {
  /** Keep full execution records (with steps/events) for N ms. Default: 1 hour */
  fullRetentionMs: number;
  /** Keep summaries (without step details) for N ms. Default: 24 hours */
  summaryRetentionMs: number;
  /** Keep only stats metadata for N ms. Default: forever (0 = infinite) */
  statsRetentionMs: number;
  /** GC sweep interval in ms. Default: 5 minutes */
  sweepIntervalMs: number;
  /** Maximum store size before emergency cleanup. Default: 1000 */
  emergencyThreshold: number;
}

/** Default retention policy — reasonable defaults for development */
export const DEFAULT_RETENTION_POLICY: RetentionPolicy = {
  fullRetentionMs: 60 * 60 * 1000,        // 1 hour
  summaryRetentionMs: 24 * 60 * 60 * 1000, // 24 hours
  statsRetentionMs: 0,                      // forever
  sweepIntervalMs: 5 * 60 * 1000,          // 5 minutes
  emergencyThreshold: 1000,
};

// ── Terminal Status Check ────────────────────────────────────

/** Set of terminal execution statuses — eligible for GC */
const TERMINAL_STATUSES: ReadonlySet<ExecutionStatus> = new Set([
  "COMPLETED",
  "FAILED",
  "CANCELLED",
]);

/**
 * Check if an execution status is terminal (no longer active).
 *
 * @param status - The execution status to check
 * @returns True if the status is terminal
 */
function isTerminal(status: ExecutionStatus): boolean {
  return TERMINAL_STATUSES.has(status);
}

// ── GC Stats ─────────────────────────────────────────────────

/** Statistics tracked across all GC sweeps */
export interface GCStats {
  /** Total number of sweeps performed */
  totalSweeps: number;
  /** Total records removed across all sweeps */
  totalRemoved: number;
  /** Total records compacted across all sweeps */
  totalCompacted: number;
  /** Timestamp of the last sweep (0 if never swept) */
  lastSweepAt: number;
  /** The active retention policy */
  policy: RetentionPolicy;
}

/** Result of a single GC sweep */
export interface SweepResult {
  /** Number of records removed */
  removed: number;
  /** Number of records compacted (steps stripped) */
  compacted: number;
  /** Whether this was an emergency sweep (store exceeded threshold) */
  emergency: boolean;
}

// ── ExecutionGC ──────────────────────────────────────────────

/** Global singleton key */
const GC_KEY = "__phoenixExecutionGC";

/** Supervisor loop name for the GC sweep */
const GC_LOOP_NAME = "execution-gc";

/**
 * Execution Garbage Collector.
 *
 * Periodically sweeps the ExecutionStore, applying a tiered
 * retention policy to prevent unbounded memory growth:
 *
 * 1. **Emergency mode**: If store size > emergencyThreshold,
 *    aggressively removes all terminal records older than
 *    fullRetentionMs without compaction.
 *
 * 2. **Normal mode**: Two-phase sweep:
 *    - **Phase 1 (Remove)**: Terminal records older than
 *      summaryRetentionMs are removed entirely (if statsRetentionMs
 *      is 0, stats-only records are kept forever).
 *    - **Phase 2 (Compact)**: Terminal records between
 *      fullRetentionMs and summaryRetentionMs have their step
 *      details stripped (compacted = true, steps = []).
 *
 * Access via singleton: `getExecutionGC()`.
 */
export class ExecutionGC {
  /** Reference to the execution record store */
  private store: ExecutionStore;

  /** Active retention policy */
  private policy: RetentionPolicy;

  /** Cumulative statistics across all sweeps */
  private stats: {
    totalSweeps: number;
    totalRemoved: number;
    totalCompacted: number;
    lastSweepAt: number;
  };

  /** Whether the GC loop is currently running */
  private running: boolean;

  /**
   * Create a new ExecutionGC instance.
   *
   * @param store - The execution record store to manage
   * @param policy - Optional retention policy overrides (merged with defaults)
   */
  constructor(store: ExecutionStore, policy?: Partial<RetentionPolicy>) {
    this.store = store;
    this.policy = { ...DEFAULT_RETENTION_POLICY, ...policy };
    this.stats = {
      totalSweeps: 0,
      totalRemoved: 0,
      totalCompacted: 0,
      lastSweepAt: 0,
    };
    this.running = false;
  }

  /**
   * Perform a single GC sweep against the store.
   *
   * Two modes of operation:
   *
   * **Emergency mode** (store size > emergencyThreshold):
   * - Remove ALL terminal records older than fullRetentionMs
   * - No compaction — aggressive removal to reduce memory pressure
   *
   * **Normal mode**:
   * - Remove terminal records older than summaryRetentionMs
   *   (or older than statsRetentionMs if statsRetentionMs > 0)
   * - Compact terminal records between fullRetentionMs and
   *   summaryRetentionMs (strip steps, keep stats)
   *
   * @returns Sweep result with removal/compaction counts and emergency flag
   */
  sweep(): SweepResult {
    const now = Date.now();
    const records = this.store.query();
    const storeSize = this.store.count();
    const emergency = storeSize > this.policy.emergencyThreshold;

    let removed = 0;
    let compacted = 0;

    for (const record of records) {
      // Only process terminal records — active records are never GC'd
      if (!isTerminal(record.status)) continue;

      const age = now - record.createdAt;

      if (emergency) {
        // Emergency mode: remove all terminal records past full retention
        if (age > this.policy.fullRetentionMs) {
          this.store.delete(record.id);
          removed++;
        }
      } else {
        // Normal mode: tiered retention

        // Phase 1: Remove records past summary retention
        // (or past stats retention if statsRetentionMs > 0)
        const removeThreshold = this.policy.statsRetentionMs > 0
          ? this.policy.statsRetentionMs
          : this.policy.summaryRetentionMs;

        if (age > removeThreshold) {
          this.store.delete(record.id);
          removed++;
          continue;
        }

        // Phase 2: Compact records between full and summary retention
        if (age > this.policy.fullRetentionMs && !record.compacted && record.steps.length > 0) {
          this.compactRecord(record);
          compacted++;
        }
      }
    }

    // Update cumulative stats
    this.stats.totalSweeps++;
    this.stats.totalRemoved += removed;
    this.stats.totalCompacted += compacted;
    this.stats.lastSweepAt = now;

    // Log the sweep result
    if (removed > 0 || compacted > 0) {
      runtimeLog(
        "info",
        `GC sweep #${this.stats.totalSweeps}: removed ${removed}, compacted ${compacted} (${storeSize} → ${storeSize - removed} records)${emergency ? " [EMERGENCY]" : ""}`,
        { component: "ExecutionGC" }
      );
    } else {
      runtimeLog(
        "debug",
        `GC sweep #${this.stats.totalSweeps}: no action needed (${storeSize} records)`,
        { component: "ExecutionGC" }
      );
    }

    return { removed, compacted, emergency };
  }

  /**
   * Start the periodic GC loop.
   *
   * Registers a "background" priority loop with the runtime supervisor.
   * The loop calls `sweep()` on every tick at the configured interval.
   * Safe to call multiple times — subsequent calls are no-ops.
   */
  start(): void {
    if (this.running) return;

    registerLoop(GC_LOOP_NAME, () => this.sweep(), this.policy.sweepIntervalMs, {
      priority: "background",
      autoRestart: true,
      jitterPercent: 15,
      maxBackoffExponent: 4,
    });

    startLoop(GC_LOOP_NAME);
    this.running = true;

    runtimeLog(
      "info",
      `Execution GC started (interval: ${this.policy.sweepIntervalMs}ms, emergency: ${this.policy.emergencyThreshold}, full: ${this.policy.fullRetentionMs}ms, summary: ${this.policy.summaryRetentionMs}ms)`,
      { component: "ExecutionGC" }
    );
  }

  /**
   * Stop the periodic GC loop.
   *
   * Unregisters the loop from the runtime supervisor.
   * The GC can be restarted later via `start()`.
   */
  stop(): void {
    if (!this.running) return;

    stopLoop(GC_LOOP_NAME);
    this.running = false;

    runtimeLog(
      "info",
      `Execution GC stopped (total sweeps: ${this.stats.totalSweeps}, removed: ${this.stats.totalRemoved}, compacted: ${this.stats.totalCompacted})`,
      { component: "ExecutionGC" }
    );
  }

  /**
   * Get cumulative GC statistics.
   *
   * @returns Current GC stats including policy, sweep counts, and timing
   */
  getStats(): GCStats {
    return {
      totalSweeps: this.stats.totalSweeps,
      totalRemoved: this.stats.totalRemoved,
      totalCompacted: this.stats.totalCompacted,
      lastSweepAt: this.stats.lastSweepAt,
      policy: { ...this.policy },
    };
  }

  /**
   * Check if the GC loop is currently running.
   *
   * @returns True if the GC loop is active
   */
  isRunning(): boolean {
    return this.running;
  }

  // ══════════════════════════════════════════════════════════
  // INTERNAL HELPERS
  // ══════════════════════════════════════════════════════════

  /**
   * Compact a record by stripping step details.
   *
   * Creates a compacted version of the record that keeps only
   * essential metadata: id, status, goal, tokensUsed, durationMs,
   * createdAt, completedAt. Step details are replaced with an
   * empty array and `compacted` is set to true.
   *
   * @param record - The original execution record
   */
  private compactRecord(record: ExecutionRecord): void {
    const compacted: ExecutionRecord = {
      id: record.id,
      sessionId: record.sessionId,
      goal: record.goal,
      status: record.status,
      strategy: record.strategy,
      totalSteps: record.totalSteps,
      currentStep: record.currentStep,
      completedSteps: record.completedSteps,
      tokensUsed: record.tokensUsed,
      durationMs: record.durationMs,
      error: record.error,
      createdAt: record.createdAt,
      startedAt: record.startedAt,
      completedAt: record.completedAt,
      dagStats: record.dagStats,
      steps: [],
      compacted: true,
    };

    this.store.update(record.id, compacted);
  }
}

// ── Singleton Management ───────────────────────────────────

/**
 * Initialize the execution GC singleton.
 *
 * The GC requires an ExecutionStore instance — typically obtained
 * from the ExecutionEngine via `getExecutionEngine().getStore()`.
 *
 * Safe to call multiple times — returns the existing instance
 * if already initialized.
 *
 * @param store - The execution record store to manage
 * @param policy - Optional retention policy overrides
 * @returns The singleton ExecutionGC instance
 */
export function initExecutionGC(store: ExecutionStore, policy?: Partial<RetentionPolicy>): ExecutionGC {
  const g = globalThis as unknown as Record<string, unknown>;
  if (!g[GC_KEY]) {
    g[GC_KEY] = new ExecutionGC(store, policy);
    runtimeLog("info", "Phoenix Execution GC initialized", {
      component: "ExecutionGC",
    });
  }
  return g[GC_KEY] as ExecutionGC;
}

/**
 * Get the execution GC singleton.
 *
 * @returns The singleton ExecutionGC instance, or undefined if not initialized
 */
export function getExecutionGC(): ExecutionGC | undefined {
  const g = globalThis as unknown as Record<string, unknown>;
  return g[GC_KEY] as ExecutionGC | undefined;
}
