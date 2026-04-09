// ============================================================
// Phoenix v10.4 — Execution Registry (Runtime Index)
//
// READ-ONLY runtime view over execution records.
// Store = truth. Registry = navigation.
// Pattern: lightweight CQRS — queries without mutation.
//
// Architecture:
//   ExecutionRegistry (read-only index)
//     └─ ExecutionStore (source of truth)
//
// Design rules:
//   - NEVER mutates execution records
//   - NEVER triggers lifecycle transitions
//   - NEVER calls Engine methods
//   - Only reads from ExecutionStore
//
// This prevents God Engine v2:
//   Engine does NOT list/query/control executions.
//   Registry does NOT start/pause/fail executions.
//
// Usage:
//   registry.listActive()       → all EXECUTING
//   registry.listStuck(60_000)  → all active > 60s
//   registry.stats()            → aggregated runtime metrics
// ============================================================

import type {
  ExecutionRecord,
  ExecutionStatus,
  ExecutionStats,
} from "@/lib/platform/types";
import type { ExecutionStore } from "../store";

// ── Registry Entry (lightweight projection) ──────────────────

/**
 * Lightweight execution summary for listing views.
 *
 * Registry returns projections, not full records.
 * This limits data exposure and keeps the API lean.
 */
export interface ExecutionSummary {
  readonly id: string;
  readonly sessionId: string;
  readonly goal: string;
  readonly status: ExecutionStatus;
  readonly brainType?: string;
  readonly strategy: string;
  readonly currentStep: number;
  readonly totalSteps: number;
  readonly completedSteps: number;
  readonly tokensUsed: { readonly input: number; readonly output: number };
  readonly durationMs: number;
  readonly error: string | null;
  readonly createdAt: number;
  readonly startedAt: number | null;
  readonly completedAt: number | null;
}

// ── Registry Stats (enriched runtime metrics) ────────────────

/**
 * Enriched runtime statistics beyond store.getStats().
 *
 * Adds runtime health indicators that the store doesn't compute:
 *   - Active execution ratio
 *   - Stuck execution count
 *   - Session distribution
 *   - Brain type distribution
 */
export interface RegistryStats extends ExecutionStats {
  /** Active execution count (EXECUTING + REFLECTING) */
  readonly activeExecutions: number;

  /** Executions potentially stuck (active beyond threshold) */
  readonly stuckExecutions: number;

  /** Unique sessions currently running */
  readonly activeSessions: number;

  /** Distribution of executions by brain type */
  readonly brainTypeDistribution: Readonly<Record<string, number>>;

  /** Average tokens per completed step */
  readonly averageTokensPerStep: number;

  /** Registry snapshot timestamp */
  readonly snapshotAt: number;
}

// ── Execution Registry ───────────────────────────────────────

/**
 * ExecutionRegistry — read-only runtime index over execution records.
 *
 * v10.4: The first Control Plane component. Provides runtime
 * visibility without execution authority.
 *
 * Pattern: CQRS-lite
 *   - Store = write side (truth)
 *   - Registry = read side (navigation)
 *
 * The registry enables runtime introspection:
 *   - "How many executions are active?"
 *   - "Which executions are stuck?"
 *   - "What's the brain type distribution?"
 *   - "Which sessions are running?"
 *
 * WITHOUT touching the engine. This is critical because
 * when you have 200 executions, you need an index that
 * doesn't compete with the engine for CPU time.
 *
 * @example
 * ```ts
 * const registry = new ExecutionRegistry(store);
 *
 * // Find stuck executions (> 60s active)
 * const stuck = registry.listStuck(60_000);
 *
 * // Get runtime health overview
 * const stats = registry.stats();
 * console.log(`Active: ${stats.activeExecutions}, Stuck: ${stats.stuckExecutions}`);
 * ```
 */
export class ExecutionRegistry {
  private store: ExecutionStore;

  constructor(store: ExecutionStore) {
    this.store = store;
  }

  // ══════════════════════════════════════════════════════════
  // LOOKUP
  // ══════════════════════════════════════════════════════════

  /**
   * Get a single execution record by ID.
   *
   * Returns the full record (not a projection) for detailed inspection.
   * Returns undefined if not found.
   */
  get(id: string): ExecutionRecord | undefined {
    return this.store.get(id);
  }

  /**
   * Get a lightweight summary of an execution.
   *
   * Use for listing views where full step data is not needed.
   * Returns undefined if not found.
   */
  getSummary(id: string): ExecutionSummary | undefined {
    const record = this.store.get(id);
    if (!record) return undefined;
    return this.toSummary(record);
  }

  // ══════════════════════════════════════════════════════════
  // LISTING
  // ══════════════════════════════════════════════════════════

  /**
   * List all currently active executions.
   *
   * Active = EXECUTING or REFLECTING status.
   * Sorted by creation time (newest first).
   */
  listActive(): ExecutionRecord[] {
    return this.store.query({ status: "EXECUTING" as ExecutionStatus })
      .concat(this.store.query({ status: "REFLECTING" as ExecutionStatus }))
      .sort((a, b) => b.createdAt - a.createdAt);
  }

  /**
   * List active executions as lightweight summaries.
   *
   * Use for UI listing where full records are unnecessary.
   */
  listActiveSummaries(): ExecutionSummary[] {
    return this.listActive().map((r) => this.toSummary(r));
  }

  /**
   * List all executions with a given status.
   *
   * @param status - Execution status to filter by
   */
  listByStatus(status: ExecutionStatus): ExecutionRecord[] {
    return this.store.query({ status });
  }

  /**
   * List executions by brain type.
   *
   * @param brainType - Brain type to filter by (e.g., "default", "planner")
   */
  listByBrain(brainType: string): ExecutionRecord[] {
    return this.store.query().filter(
      (r) => r.brainType === brainType
    );
  }

  /**
   * List executions by session ID.
   *
   * @param sessionId - Session ID to filter by
   */
  listBySession(sessionId: string): ExecutionRecord[] {
    return this.store.query({ sessionId });
  }

  /**
   * List executions that appear stuck.
   *
   * An execution is considered "stuck" if it's been active
   * (EXECUTING or REFLECTING) for longer than the given threshold.
   * This is critical for production debugging.
   *
   * @param timeoutMs - Milliseconds of inactivity to consider stuck
   * @returns Array of stuck execution records
   */
  listStuck(timeoutMs: number): ExecutionRecord[] {
    const now = Date.now();

    return this.listActive().filter((record) => {
      // If started, check elapsed time since start
      if (record.startedAt) {
        return (now - record.startedAt) > timeoutMs;
      }
      // If created but not started, check age
      return (now - record.createdAt) > timeoutMs;
    });
  }

  /**
   * List executions created within a time window.
   *
   * @param since - Unix timestamp (ms) for the start of the window
   */
  listSince(since: number): ExecutionRecord[] {
    return this.store.query({ since });
  }

  // ══════════════════════════════════════════════════════════
  // STATISTICS
  // ══════════════════════════════════════════════════════════

  /**
   * Get store-level statistics (pass-through).
   *
   * For enriched stats with health indicators, use stats().
   */
  getStoreStats(): ExecutionStats {
    return this.store.getStats();
  }

  /**
   * Get enriched runtime statistics with health indicators.
   *
   * Extends store.getStats() with runtime-specific metrics:
   *   - Active execution ratio
   *   - Stuck detection
   *   - Session distribution
   *   - Brain type distribution
   *   - Token efficiency
   */
  stats(): RegistryStats {
    const allRecords = this.store.query();
    const storeStats = this.store.getStats();

    const activeExecutions = allRecords.filter(
      (r) => r.status === "EXECUTING" || r.status === "REFLECTING"
    ).length;

    // Stuck = active for > 5 minutes (conservative default)
    const stuckExecutions = this.listStuck(5 * 60 * 1000).length;

    // Active sessions = unique sessions with at least one active execution
    const activeSessionsSet = new Set<string>();
    for (const record of allRecords) {
      if (record.status === "EXECUTING" || record.status === "REFLECTING") {
        activeSessionsSet.add(record.sessionId);
      }
    }

    // Brain type distribution
    const brainTypeDistribution: Record<string, number> = {};
    for (const record of allRecords) {
      const key = record.brainType ?? "none";
      brainTypeDistribution[key] = (brainTypeDistribution[key] ?? 0) + 1;
    }

    // Token efficiency
    const totalSteps = storeStats.totalStepsExecuted || 1;
    const totalTokens = storeStats.totalTokensUsed.input + storeStats.totalTokensUsed.output;
    const averageTokensPerStep = Math.round((totalTokens / totalSteps) * 100) / 100;

    return {
      ...storeStats,
      activeExecutions,
      stuckExecutions,
      activeSessions: activeSessionsSet.size,
      brainTypeDistribution,
      averageTokensPerStep,
      snapshotAt: Date.now(),
    };
  }

  /**
   * Get the total count of stored executions.
   */
  count(): number {
    return this.store.count();
  }

  // ══════════════════════════════════════════════════════════
  // INTERNAL
  // ══════════════════════════════════════════════════════════

  /**
   * Convert a full ExecutionRecord to a lightweight summary.
   */
  private toSummary(record: ExecutionRecord): ExecutionSummary {
    return {
      id: record.id,
      sessionId: record.sessionId,
      goal: record.goal,
      status: record.status,
      brainType: record.brainType,
      strategy: record.strategy,
      currentStep: record.currentStep,
      totalSteps: record.totalSteps,
      completedSteps: record.completedSteps,
      tokensUsed: { ...record.tokensUsed },
      durationMs: record.durationMs,
      error: record.error,
      createdAt: record.createdAt,
      startedAt: record.startedAt,
      completedAt: record.completedAt,
    };
  }
}
