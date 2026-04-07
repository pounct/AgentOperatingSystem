// ============================================================
// Phoenix v8 Execution Engine — Execution Record Store
//
// In-memory CRUD store for execution records.
// Supports querying by status/session, statistics computation,
// and automatic cleanup of expired records.
//
// Thread model: single-threaded (Node.js event loop).
// No locking required — all operations are synchronous.
// ============================================================

import type {
  ExecutionRecord,
  ExecutionQuery,
  ExecutionStats,
  ExecutionStatus,
} from "@/lib/platform/types";

/** Default maximum age for execution records before auto-cleanup (1 hour) */
const DEFAULT_MAX_AGE_MS = 60 * 60 * 1000;

/**
 * In-memory execution record store.
 *
 * Provides CRUD operations, filtered queries, aggregate statistics,
 * and TTL-based cleanup for execution records. All operations are
 * synchronous and O(n) or better.
 *
 * @example
 * ```ts
 * const store = new ExecutionStore({ maxAge: 30 * 60 * 1000 });
 * const record = store.create({ id: crypto.randomUUID(), ... });
 * const stats = store.getStats();
 * const cleaned = store.cleanup();
 * ```
 */
export class ExecutionStore {
  /** Internal map of execution records keyed by ID */
  private executions: Map<string, ExecutionRecord> = new Map();

  /** Maximum age in milliseconds before records are eligible for cleanup */
  private maxAge: number;

  /**
   * Create a new ExecutionStore.
   *
   * @param options - Configuration options
   * @param options.maxAge - Maximum record age in ms (default: 1 hour)
   */
  constructor(options?: { maxAge?: number }) {
    this.maxAge = options?.maxAge ?? DEFAULT_MAX_AGE_MS;
  }

  /**
   * Create and store a new execution record.
   * The record is stored as-is; the caller is responsible for providing a valid ID.
   *
   * @param record - The execution record to store
   * @returns The stored execution record (same reference)
   */
  create(record: ExecutionRecord): ExecutionRecord {
    this.executions.set(record.id, record);
    return record;
  }

  /**
   * Update an existing execution record by merging partial updates.
   *
   * @param id - The execution ID to update
   * @param updates - Partial updates to merge into the record
   * @returns The updated record, or null if not found
   */
  update(id: string, updates: Partial<ExecutionRecord>): ExecutionRecord | null {
    const existing = this.executions.get(id);
    if (!existing) return null;

    const updated: ExecutionRecord = {
      ...existing,
      ...updates,
      // Preserve the original ID even if accidentally included in updates
      id: existing.id,
    };

    this.executions.set(id, updated);
    return updated;
  }

  /**
   * Retrieve an execution record by ID.
   *
   * @param id - The execution ID to look up
   * @returns The execution record, or undefined if not found
   */
  get(id: string): ExecutionRecord | undefined {
    return this.executions.get(id);
  }

  /**
   * Query execution records with optional filters.
   *
   * Supports filtering by status, sessionId, and creation time.
   * Results are sorted by createdAt descending (newest first).
   *
   * @param filters - Optional query filters
   * @returns Array of matching execution records
   */
  query(filters?: ExecutionQuery): ExecutionRecord[] {
    let results = Array.from(this.executions.values());

    if (filters?.status) {
      results = results.filter((r) => r.status === filters.status);
    }

    if (filters?.sessionId) {
      results = results.filter((r) => r.sessionId === filters.sessionId);
    }

    if (filters?.since) {
      results = results.filter((r) => r.createdAt >= filters.since!);
    }

    // Sort by creation time descending (newest first)
    results.sort((a, b) => b.createdAt - a.createdAt);

    // Apply pagination
    if (filters?.offset) {
      results = results.slice(filters.offset);
    }
    if (filters?.limit) {
      results = results.slice(0, filters.limit);
    }

    return results;
  }

  /**
   * Delete an execution record by ID.
   *
   * @param id - The execution ID to delete
   * @returns True if the record was found and deleted, false otherwise
   */
  delete(id: string): boolean {
    return this.executions.delete(id);
  }

  /**
   * Get the total number of stored execution records.
   *
   * @returns The count of records in the store
   */
  count(): number {
    return this.executions.size;
  }

  /**
   * Compute aggregate statistics from all stored execution records.
   *
   * Averages are computed from actual stored data — zero-division
   * guards ensure defaults of 0 when no matching records exist.
   *
   * @returns Aggregate execution statistics
   */
  getStats(): ExecutionStats {
    const records = Array.from(this.executions.values());

    const runningExecutions = records.filter((r) => r.status === "EXECUTING").length;
    const completedExecutions = records.filter((r) => r.status === "COMPLETED").length;
    const failedExecutions = records.filter((r) => r.status === "FAILED").length;
    const cancelledExecutions = records.filter((r) => r.status === "CANCELLED").length;

    const totalStepsExecuted = records.reduce(
      (sum, r) => sum + r.completedSteps,
      0
    );

    const completedRecords = records.filter((r) => r.status === "COMPLETED");
    const averageDurationMs =
      completedRecords.length > 0
        ? completedRecords.reduce((sum, r) => sum + r.durationMs, 0) / completedRecords.length
        : 0;

    const averageStepsPerExecution =
      records.length > 0
        ? records.reduce((sum, r) => sum + r.completedSteps, 0) / records.length
        : 0;

    const totalTokensUsed = records.reduce(
      (acc, r) => ({
        input: acc.input + r.tokensUsed.input,
        output: acc.output + r.tokensUsed.output,
      }),
      { input: 0, output: 0 }
    );

    return {
      totalExecutions: records.length,
      runningExecutions,
      completedExecutions,
      failedExecutions,
      cancelledExecutions,
      totalStepsExecuted,
      averageStepsPerExecution: Math.round(averageStepsPerExecution * 100) / 100,
      averageDurationMs: Math.round(averageDurationMs * 100) / 100,
      totalTokensUsed,
    };
  }

  /**
   * Remove expired execution records from the store.
   *
   * A record is considered expired if its `createdAt` timestamp
   * is older than `maxAge` milliseconds from the current time.
   * Terminal states (COMPLETED, FAILED, CANCELLED) are always
   * eligible for cleanup. Active states are cleaned only if expired.
   *
   * @returns The number of records that were removed
   */
  cleanup(): number {
    const now = Date.now();
    const expiredIds: string[] = [];

    for (const [id, record] of this.executions) {
      const age = now - record.createdAt;

      // Terminal states: always eligible if expired
      const isTerminal =
        record.status === "COMPLETED" ||
        record.status === "FAILED" ||
        record.status === "CANCELLED";

      if (isTerminal && age > this.maxAge) {
        expiredIds.push(id);
      } else if (!isTerminal && age > this.maxAge * 2) {
        // Active states get double the max age before cleanup
        expiredIds.push(id);
      }
    }

    for (const id of expiredIds) {
      this.executions.delete(id);
    }

    return expiredIds.length;
  }

  /**
   * Count records matching a specific execution status.
   *
   * @param status - The execution status to count
   * @returns Number of records with the given status
   */
  countByStatus(status: ExecutionStatus): number {
    let count = 0;
    for (const record of this.executions.values()) {
      if (record.status === status) count++;
    }
    return count;
  }
}
