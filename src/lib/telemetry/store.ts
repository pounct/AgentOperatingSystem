// ============================================================
// Phoenix v8 Telemetry — Trace Store
//
// Persistent ring buffer for completed execution traces.
// Provides query capabilities for filtering traces by status,
// time range, and pagination.
//
// Uses a simple array-based ring buffer with shift() eviction
// for oldest-first removal when capacity is exceeded.
// ============================================================

import type {
  ExecutionTrace,
  ExecutionStatus,
} from "@/lib/platform/types";
import { runtimeLog } from "@/lib/runtime-supervisor";

/** Options for querying traces */
export interface TraceQueryOptions {
  /** Filter by execution status */
  status?: ExecutionStatus;
  /** Only traces that started after this timestamp (ms) */
  since?: number;
  /** Maximum number of traces to return */
  limit?: number;
  /** Number of traces to skip (pagination) */
  offset?: number;
}

/** Default maximum number of traces stored */
const DEFAULT_MAX_SIZE = 200;

/**
 * Trace Store — ring buffer for completed execution traces.
 *
 * Stores execution traces in a bounded array. When the store exceeds
 * maxSize, the oldest traces are evicted via shift().
 *
 * Provides query capabilities for filtering by status, time range,
 * and pagination support via offset/limit.
 *
 * @example
 * ```ts
 * const store = new TraceStore();
 * store.store(completedTrace);
 * const recent = store.getRecent(10);
 * const failed = store.query({ status: "FAILED", limit: 5 });
 * ```
 */
export class TraceStore {
  /** Ring buffer of execution traces (newest at the end) */
  private traces: ExecutionTrace[];

  /** Maximum traces before eviction */
  private readonly maxSize: number;

  constructor(maxSize: number = DEFAULT_MAX_SIZE) {
    this.traces = [];
    this.maxSize = maxSize;
  }

  /**
   * Store a completed execution trace.
   *
   * The trace is appended to the buffer. If the buffer exceeds
   * maxSize, the oldest trace is evicted via shift().
   *
   * @param trace - The ExecutionTrace to store
   */
  store(trace: ExecutionTrace): void {
    this.traces.push(trace);

    // Evict oldest traces if over capacity
    while (this.traces.length > this.maxSize) {
      this.traces.shift();
    }

    runtimeLog("debug", `Trace stored: [${trace.executionId}] (buffer: ${this.traces.length}/${this.maxSize})`, {
      component: "TraceStore",
      sessionId: trace.sessionId,
    });
  }

  /**
   * Retrieve a trace by execution ID.
   *
   * @param executionId - The execution ID to look up
   * @returns The ExecutionTrace, or undefined if not found
   */
  get(executionId: string): ExecutionTrace | undefined {
    return this.traces.find((t) => t.executionId === executionId);
  }

  /**
   * Query traces with optional filters.
   *
   * Traces are returned sorted by startTime descending (most recent first).
   * Supports filtering by status, time range, and pagination.
   *
   * @param options - Query filter options
   * @returns Array of matching ExecutionTraces
   */
  query(options?: TraceQueryOptions): ExecutionTrace[] {
    let results = this.traces;

    // Filter by status
    if (options?.status) {
      results = results.filter((t) => t.status === options.status);
    }

    // Filter by time (started after `since`)
    if (options?.since !== undefined) {
      results = results.filter((t) => t.startTime >= options.since!);
    }

    // Sort by startTime descending (most recent first)
    results = [...results].sort((a, b) => b.startTime - a.startTime);

    // Apply pagination offset
    if (options?.offset && options.offset > 0) {
      results = results.slice(options.offset);
    }

    // Apply limit
    if (options?.limit !== undefined && options.limit > 0) {
      results = results.slice(0, options.limit);
    }

    return results;
  }

  /**
   * Get the most recently stored traces.
   *
   * @param limit - Maximum number of traces to return (default 20)
   * @returns Array of ExecutionTraces sorted by startTime descending
   */
  getRecent(limit: number = 20): ExecutionTrace[] {
    return [...this.traces]
      .sort((a, b) => b.startTime - a.startTime)
      .slice(0, limit);
  }

  /**
   * Get the total number of stored traces.
   *
   * @returns Current trace count
   */
  count(): number {
    return this.traces.length;
  }

  /**
   * Clear all stored traces.
   */
  clear(): void {
    this.traces = [];
    runtimeLog("info", "Trace store cleared — all traces removed", {
      component: "TraceStore",
    });
  }

  /**
   * Get store statistics.
   *
   * @returns Object with stored count, max size, and utilization percentage
   */
  getStats(): {
    stored: number;
    maxSize: number;
    utilization: number;
  } {
    return {
      stored: this.traces.length,
      maxSize: this.maxSize,
      utilization: this.traces.length / this.maxSize,
    };
  }
}
