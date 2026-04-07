// ============================================================
// Phoenix v8.5 — Execution Journal
//
// Append-only step log for each execution. Unlike the execution
// store (which tracks final state), the journal records every
// state transition and operation within an execution.
//
// This enables:
//   - Safe retry (resume from last journal entry)
//   - Debug replay (reconstruct execution timeline)
//   - Audit trail (who did what, when)
//
// Simple append-only ring buffer per execution. Max 500 entries
// per execution to prevent memory explosion.
//
// Architecture: ExecutionEngine → ExecutionJournal
// ============================================================

import { runtimeLog } from "@/lib/runtime-supervisor";

// ── Types ───────────────────────────────────────────────────

/** Journal entry types */
export type JournalEntryType =
  | "execution.created"
  | "execution.started"
  | "execution.completed"
  | "execution.failed"
  | "execution.cancelled"
  | "execution.paused"
  | "execution.resumed"
  | "step.added"
  | "step.started"
  | "step.completed"
  | "step.failed"
  | "step.retrying"
  | "tool.called"
  | "tool.completed"
  | "tool.timeout"
  | "tool.error"
  | "model.called"
  | "model.response"
  | "model.error"
  | "memory.read"
  | "memory.write"
  | "reflection.evaluated"
  | "state.changed"
  | "policy.violation"
  | "budget.exhausted"
  | "heartbeat"
  | "admission.rejected";

/** A single journal entry */
export interface JournalEntry {
  /** Unique entry ID */
  id: string;
  /** Execution ID this entry belongs to */
  executionId: string;
  /** Entry type */
  type: JournalEntryType;
  /** Timestamp (epoch ms) */
  timestamp: number;
  /** Entry-specific data payload */
  data?: Record<string, unknown>;
  /** Optional step ID for step-scoped entries */
  stepId?: string;
  /** Sequence number within this execution (monotonic) */
  sequence: number;
}

/** Journal configuration */
export interface JournalConfig {
  /** Maximum entries per execution before ring buffer eviction (default: 500) */
  maxEntriesPerExecution: number;
  /** Maximum total entries across all executions (default: 50,000) */
  maxTotalEntries: number;
}

/** Default journal configuration */
export const DEFAULT_JOURNAL_CONFIG: JournalConfig = {
  maxEntriesPerExecution: 500,
  maxTotalEntries: 50_000,
};

/** Journal statistics */
export interface JournalStats {
  /** Total entries across all executions */
  totalEntries: number;
  /** Number of executions with journal entries */
  executionCount: number;
  /** Total entries evicted by ring buffer */
  totalEvicted: number;
  /** Last append timestamp */
  lastAppendAt: number;
  /** Active configuration */
  config: JournalConfig;
}

// ── ExecutionJournal ────────────────────────────────────────

/** Global singleton key */
const JOURNAL_KEY = "__phoenixExecutionJournal";

let idCounter = 0;
function generateEntryId(): string {
  idCounter++;
  return `j_${Date.now().toString(36)}_${idCounter.toString(36)}`;
}

/**
 * Execution Journal — append-only step log per execution.
 *
 * Records every significant event within an execution lifecycle.
 * Uses ring buffer eviction to prevent memory growth:
 *   - Per-execution cap (500 entries)
 *   - Global cap (50,000 entries total)
 *
 * The journal is separate from the ExecutionStore because:
 *   - Store tracks final state (queryable, filterable)
 *   - Journal tracks event timeline (append-only, sequential)
 *
 * @example
 * ```ts
 * const journal = getExecutionJournal();
 * journal.append(executionId, "step.started", { stepId, stepIndex: 3 });
 * journal.append(executionId, "tool.called", { toolName: "web_search", stepId });
 *
 * // For debug replay:
 * const entries = journal.getEntries(executionId);
 * for (const entry of entries) {
 *   console.log(`[${entry.timestamp}] ${entry.type}`, entry.data);
 * }
 * ```
 */
export class ExecutionJournal {
  /** Journal entries per execution (executionId → entries[]) */
  private journals: Map<string, JournalEntry[]> = new Map();

  /** Sequence counters per execution */
  private sequences: Map<string, number> = new Map();

  /** Journal configuration */
  private config: JournalConfig;

  /** Cumulative statistics */
  private stats: {
    totalEntries: number;
    totalEvicted: number;
    lastAppendAt: number;
  };

  /**
   * Create a new ExecutionJournal.
   *
   * @param config - Optional configuration overrides
   */
  constructor(config?: Partial<JournalConfig>) {
    this.config = { ...DEFAULT_JOURNAL_CONFIG, ...config };
    this.stats = {
      totalEntries: 0,
      totalEvicted: 0,
      lastAppendAt: 0,
    };
  }

  // ══════════════════════════════════════════════════════════
  // APPEND
  // ══════════════════════════════════════════════════════════

  /**
   * Append a journal entry.
   *
   * Creates a new JournalEntry with auto-generated ID and
   * monotonically increasing sequence number. Applies ring
   * buffer eviction if per-execution or global limits are exceeded.
   *
   * @param executionId - The execution to append to
   * @param type - The entry type
   * @param data - Optional data payload
   * @param stepId - Optional step ID for step-scoped entries
   * @returns The created JournalEntry
   */
  append(
    executionId: string,
    type: JournalEntryType,
    data?: Record<string, unknown>,
    stepId?: string
  ): JournalEntry {
    // Get or create journal for this execution
    let entries = this.journals.get(executionId);
    if (!entries) {
      entries = [];
      this.journals.set(executionId, entries);
    }

    // Get or create sequence counter
    let sequence = (this.sequences.get(executionId) ?? 0) + 1;
    this.sequences.set(executionId, sequence);

    // Create entry
    const entry: JournalEntry = {
      id: generateEntryId(),
      executionId,
      type,
      timestamp: Date.now(),
      data,
      stepId,
      sequence,
    };

    // Append
    entries.push(entry);

    // Evict if per-execution limit exceeded
    if (entries.length > this.config.maxEntriesPerExecution) {
      const evicted = entries.length - this.config.maxEntriesPerExecution;
      entries.splice(0, evicted);
      this.stats.totalEvicted += evicted;
    }

    // Evict from oldest executions if global limit exceeded
    this.enforceGlobalLimit();

    // Update stats
    this.stats.totalEntries++;
    this.stats.lastAppendAt = Date.now();

    return entry;
  }

  // ══════════════════════════════════════════════════════════
  // QUERY
  // ══════════════════════════════════════════════════════════

  /**
   * Get all journal entries for an execution.
   *
   * @param executionId - The execution to query
   * @returns Array of journal entries (empty if none)
   */
  getEntries(executionId: string): JournalEntry[] {
    return this.journals.get(executionId) ?? [];
  }

  /**
   * Get the most recent journal entries for an execution.
   *
   * @param executionId - The execution to query
   * @param limit - Maximum entries to return (default: 50)
   * @returns Array of journal entries, most recent last
   */
  getRecentEntries(executionId: string, limit: number = 50): JournalEntry[] {
    const entries = this.journals.get(executionId);
    if (!entries) return [];
    return entries.slice(-limit);
  }

  /**
   * Get journal entries for an execution filtered by type.
   *
   * @param executionId - The execution to query
   * @param type - Entry type to filter by
   * @returns Array of matching journal entries
   */
  getEntriesByType(executionId: string, type: JournalEntryType): JournalEntry[] {
    const entries = this.journals.get(executionId);
    if (!entries) return [];
    return entries.filter((e) => e.type === type);
  }

  /**
   * Get journal entries for an execution within a time range.
   *
   * @param executionId - The execution to query
   * @param since - Start timestamp (epoch ms)
   * @param until - End timestamp (epoch ms, default: now)
   * @returns Array of journal entries in the time range
   */
  getEntriesByTimeRange(
    executionId: string,
    since: number,
    until: number = Date.now()
  ): JournalEntry[] {
    const entries = this.journals.get(executionId);
    if (!entries) return [];
    return entries.filter((e) => e.timestamp >= since && e.timestamp <= until);
  }

  /**
   * Get the last journal entry for an execution.
   *
   * Useful for determining the last operation before a failure.
   *
   * @param executionId - The execution to query
   * @returns The last journal entry, or undefined
   */
  getLastEntry(executionId: string): JournalEntry | undefined {
    const entries = this.journals.get(executionId);
    if (!entries || entries.length === 0) return undefined;
    return entries[entries.length - 1];
  }

  /**
   * Get journal entries for a specific step within an execution.
   *
   * @param executionId - The execution to query
   * @param stepId - The step ID to filter by
   * @returns Array of journal entries for that step
   */
  getEntriesForStep(executionId: string, stepId: string): JournalEntry[] {
    const entries = this.journals.get(executionId);
    if (!entries) return [];
    return entries.filter((e) => e.stepId === stepId);
  }

  // ══════════════════════════════════════════════════════════
  // LIFECYCLE
  // ══════════════════════════════════════════════════════════

  /**
   * Clear all journal entries for an execution.
   *
   * Should be called when an execution is fully GC'd.
   *
   * @param executionId - The execution to clear
   * @returns Number of entries cleared
   */
  clearExecution(executionId: string): number {
    const entries = this.journals.get(executionId);
    const count = entries?.length ?? 0;
    this.journals.delete(executionId);
    this.sequences.delete(executionId);
    this.stats.totalEntries -= count;
    if (this.stats.totalEntries < 0) this.stats.totalEntries = 0;
    return count;
  }

  /**
   * Clear all journal entries across all executions.
   *
   * @returns Number of entries cleared
   */
  clearAll(): number {
    const totalEntries = this.stats.totalEntries;
    this.journals.clear();
    this.sequences.clear();
    this.stats.totalEntries = 0;
    this.stats.totalEvicted = 0;
    return totalEntries;
  }

  // ══════════════════════════════════════════════════════════
  // STATS
  // ══════════════════════════════════════════════════════════

  /**
   * Get journal statistics.
   *
   * @returns JournalStats snapshot
   */
  getStats(): JournalStats {
    return {
      totalEntries: this.stats.totalEntries,
      executionCount: this.journals.size,
      totalEvicted: this.stats.totalEvicted,
      lastAppendAt: this.stats.lastAppendAt,
      config: { ...this.config },
    };
  }

  // ══════════════════════════════════════════════════════════
  // INTERNAL HELPERS
  // ══════════════════════════════════════════════════════════

  /**
   * Enforce global entry limit by evicting oldest executions first.
   */
  private enforceGlobalLimit(): void {
    if (this.stats.totalEntries <= this.config.maxTotalEntries) return;

    // Calculate how many entries to remove
    const excess = this.stats.totalEntries - this.config.maxTotalEntries;

    // Sort executions by their oldest entry timestamp
    const executionIds = Array.from(this.journals.keys());

    // Remove entries from oldest executions first
    let removed = 0;
    for (const execId of executionIds) {
      if (removed >= excess) break;

      const entries = this.journals.get(execId);
      if (!entries || entries.length === 0) continue;

      // Remove oldest 20% of entries from this execution
      const toRemove = Math.max(1, Math.ceil(entries.length * 0.2));
      const actualRemove = Math.min(toRemove, excess - removed);

      entries.splice(0, actualRemove);
      this.stats.totalEvicted += actualRemove;
      this.stats.totalEntries -= actualRemove;
      removed += actualRemove;

      // If all entries removed, clean up the execution entirely
      if (entries.length === 0) {
        this.journals.delete(execId);
        this.sequences.delete(execId);
      }
    }
  }
}

// ── Singleton Management ───────────────────────────────────

/**
 * Initialize the execution journal singleton.
 *
 * @param config - Optional configuration overrides
 * @returns The singleton ExecutionJournal instance
 */
export function initExecutionJournal(config?: Partial<JournalConfig>): ExecutionJournal {
  const g = globalThis as unknown as Record<string, unknown>;
  if (!g[JOURNAL_KEY]) {
    g[JOURNAL_KEY] = new ExecutionJournal(config);
    runtimeLog("info", "Phoenix Execution Journal initialized", {
      component: "ExecutionJournal",
    });
  }
  return g[JOURNAL_KEY] as ExecutionJournal;
}

/**
 * Get the execution journal singleton.
 *
 * @returns The singleton ExecutionJournal instance, or undefined
 */
export function getExecutionJournal(): ExecutionJournal | undefined {
  const g = globalThis as unknown as Record<string, unknown>;
  return g[JOURNAL_KEY] as ExecutionJournal | undefined;
}
