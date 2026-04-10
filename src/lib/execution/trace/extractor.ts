// ============================================================
// Phoenix Trace Extraction Layer
//
// Bridges ExecutionJournal → TraceEvent[].
// Converts operational journal entries into structural trace
// events that the TraceValidator can verify.
//
// Design rules:
//   - Lossless: every journal entry becomes at least one trace event
//   - Faithful: never fabricates events that didn't happen
//   - Idempotent: same journal input = same trace output
//   - Categorized: maps journal types to Trace Spec event categories
//
// The extractor CAN know about journal types (it converts FROM them).
// The validator CANNOT (it validates structure only).
// This separation is critical — see Constitution Article 7.
//
// Reference: docs/phoenix-execution-trace-spec.md (event categories E1-E6)
// ============================================================

import type { JournalEntry, JournalEntryType } from "../executionJournal";
import type { TraceEvent } from "./validator/types";

// ── Trace Event Category Mapping ─────────────────────────

/**
 * Maps journal entry types to Trace Spec event categories.
 *
 * Categories follow the Trace Spec (docs/phoenix-execution-trace-spec.md):
 *   E1 — Lifecycle: execution.* events
 *   E2 — Decision:  execution.outcome events
 *   E3 — Phase:     phase.* events
 *   E4 — Step:      step.* events
 *   E5 — Tool:      tool.* events
 *   E6 — Policy:    policy.* events
 */

/** Lifecycle journal types → trace event types */
const LIFECYCLE_MAP: Record<string, string> = {
  "execution.created": "execution.started",
  "execution.started": "execution.started",
  "execution.completed": "execution.completed",
  "execution.failed": "execution.failed",
  "execution.cancelled": "execution.failed",
  "execution.paused": "execution.paused",
  "execution.resumed": "execution.resumed",
};

/** Step journal types → trace event types */
const STEP_MAP: Record<string, string> = {
  "step.added": "step.created",
  "step.started": "step.started",
  "step.completed": "step.completed",
  "step.failed": "step.failed",
  "step.retrying": "step.started",
};

/** Tool journal types → trace event types */
const TOOL_MAP: Record<string, string> = {
  "tool.called": "tool.requested",
  "tool.completed": "tool.completed",
  "tool.timeout": "tool.failed",
  "tool.error": "tool.failed",
};

/** Policy journal types → trace event types */
const POLICY_MAP: Record<string, string> = {
  "policy.violation": "policy.denied",
  "budget.exhausted": "policy.denied",
};

/** Model journal types → trace event types (informational, not validated) */
const MODEL_MAP: Record<string, string> = {
  "model.called": "model.requested",
  "model.response": "model.completed",
  "model.error": "model.failed",
};

/** Memory journal types → trace event types (informational) */
const MEMORY_MAP: Record<string, string> = {
  "memory.read": "memory.read",
  "memory.write": "memory.write",
};

/** All journal types that map to a trace category */
const ALL_MAPPINGS: Record<string, Record<string, string>> = {
  lifecycle: LIFECYCLE_MAP,
  step: STEP_MAP,
  tool: TOOL_MAP,
  policy: POLICY_MAP,
  model: MODEL_MAP,
  memory: MEMORY_MAP,
};

/**
 * Resolve a journal entry type to a trace event type.
 * Returns the journal type as-is if no mapping exists (passthrough).
 */
function resolveTraceType(journalType: JournalEntryType): string {
  for (const mapping of Object.values(ALL_MAPPINGS)) {
    const mapped = mapping[journalType];
    if (mapped) return mapped;
  }
  return journalType;
}

/**
 * Determine the trace category for a given journal type.
 * Used for enrichment metadata.
 */
function resolveCategory(journalType: JournalEntryType): string {
  if (LIFECYCLE_MAP[journalType]) return "lifecycle";
  if (STEP_MAP[journalType]) return "step";
  if (TOOL_MAP[journalType]) return "tool";
  if (POLICY_MAP[journalType]) return "policy";
  if (MODEL_MAP[journalType]) return "model";
  if (MEMORY_MAP[journalType]) return "memory";
  if (journalType === "reflection.evaluated") return "reflection";
  if (journalType === "state.changed") return "lifecycle";
  if (journalType === "heartbeat") return "system";
  if (journalType === "admission.rejected") return "policy";
  return "unknown";
}

// ── Outcome Derivation ───────────────────────────────────

/**
 * Journal entries that imply an execution outcome.
 * These entries mean a decision was made that should produce
 * an execution.outcome event for the validator's completeness check.
 */
const OUTCOME_IMPLYING_TYPES: ReadonlySet<JournalEntryType> = new Set([
  "policy.violation",
  "budget.exhausted",
  "state.changed",
  "execution.failed",
  "execution.cancelled",
  "execution.paused",
]);

/**
 * Derive an ExecutionOutcome trace event from a journal entry
 * that implies a decision was made.
 *
 * This is NOT fabrication — it's explicit derivation from
 * journal entries that already contain decision data.
 */
function deriveOutcomeEvent(entry: JournalEntry): TraceEvent | null {
  if (!OUTCOME_IMPLYING_TYPES.has(entry.type)) return null;

  const data = entry.data ?? {};
  const action = deriveAction(entry.type, data);
  const authority = deriveAuthority(entry.type, data);
  const reason = deriveReason(entry.type, data);

  if (!action || !authority) return null;

  return {
    id: `${entry.id}_outcome`,
    executionId: entry.executionId,
    type: "execution.outcome",
    timestamp: entry.timestamp,
    sequence: entry.sequence + 0.5, // Insert between original events
    payload: {
      action,
      authority,
      reason,
      source: entry.type, // Traceability: which journal entry produced this
      originalData: data,
    },
  };
}

function deriveAction(
  journalType: JournalEntryType,
  data: Record<string, unknown>
): string | null {
  // Explicit action in data takes precedence
  if (data.action && typeof data.action === "string") {
    return data.action;
  }

  switch (journalType) {
    case "policy.violation":
    case "budget.exhausted":
      return data.action as string ?? "fail";
    case "execution.failed":
    case "execution.cancelled":
      return "fail";
    case "execution.paused":
      return "pause";
    case "state.changed":
      // state.changed may or may not imply an outcome
      if (data.action && typeof data.action === "string") {
        return data.action;
      }
      return null; // Not all state changes are decisions
    default:
      return null;
  }
}

function deriveAuthority(
  journalType: JournalEntryType,
  data: Record<string, unknown>
): string | null {
  // Explicit authority in data takes precedence
  if (data.authority && typeof data.authority === "string") {
    return data.authority;
  }

  switch (journalType) {
    case "policy.violation":
    case "budget.exhausted":
      return "policy";
    case "state.changed":
      return data.authority as string ?? null;
    default:
      return "engine"; // Lifecycle events are engine authority
  }
}

function deriveReason(
  journalType: JournalEntryType,
  data: Record<string, unknown>
): string | undefined {
  if (data.reason && typeof data.reason === "string") {
    return data.reason;
  }

  switch (journalType) {
    case "policy.violation":
      return "Policy violation detected";
    case "budget.exhausted":
      return "Budget exhausted";
    case "execution.failed":
      return "Execution failed";
    case "execution.cancelled":
      return "Execution cancelled";
    case "execution.paused":
      return "Execution paused";
    default:
      return undefined;
  }
}

// ── Mutation Derivation ──────────────────────────────────

/**
 * Journal entries that imply a state mutation.
 * These map to execution.mutation events for the authority rule.
 */
const MUTATION_IMPLYING_TYPES: ReadonlySet<JournalEntryType> = new Set([
  "execution.started",
  "execution.completed",
  "execution.failed",
  "execution.cancelled",
  "execution.paused",
  "execution.resumed",
]);

/**
 * Derive a mutation event from a lifecycle journal entry.
 * All lifecycle transitions are engine-authority mutations.
 */
function deriveMutationEvent(entry: JournalEntry): TraceEvent | null {
  if (!MUTATION_IMPLYING_TYPES.has(entry.type)) return null;

  return {
    id: `${entry.id}_mutation`,
    executionId: entry.executionId,
    type: "execution.mutation",
    timestamp: entry.timestamp,
    sequence: entry.sequence + 0.3, // Insert before outcome
    payload: {
      authority: "engine",
      from: entry.data?.previousStatus as string | undefined,
      to: deriveStateFromType(entry.type),
      source: entry.type,
    },
  };
}

function deriveStateFromType(journalType: JournalEntryType): string {
  switch (journalType) {
    case "execution.started":
    case "execution.resumed":
      return "running";
    case "execution.completed":
      return "completed";
    case "execution.failed":
      return "failed";
    case "execution.cancelled":
      return "cancelled";
    case "execution.paused":
      return "paused";
    default:
      return "unknown";
  }
}

// ── State Derivation ─────────────────────────────────────

/**
 * Derive a state change event from a lifecycle journal entry.
 */
function deriveStateEvent(entry: JournalEntry): TraceEvent | null {
  if (!LIFECYCLE_MAP[entry.type]) return null;

  return {
    id: `${entry.id}_state`,
    executionId: entry.executionId,
    type: "execution.state",
    timestamp: entry.timestamp,
    sequence: entry.sequence + 0.1,
    payload: {
      state: deriveStateFromType(entry.type),
      source: entry.type,
    },
  };
}

// ── TraceExtractor ───────────────────────────────────────

/** Extraction statistics */
export interface TraceExtractionStats {
  journalEntries: number;
  traceEvents: number;
  outcomesDerived: number;
  mutationsDerived: number;
  statesDerived: number;
  categories: Record<string, number>;
}

/** Extraction result */
export interface TraceExtractionResult {
  trace: TraceEvent[];
  stats: TraceExtractionStats;
}

/**
 * Extract a structural trace from journal entries.
 *
 * Converts operational JournalEntry[] into TraceEvent[] suitable
 * for TraceValidator. The conversion is:
 *   - Lossless: every journal entry produces a trace event
 *   - Faithful: outcome/mutation events are DERIVED from journal data, not fabricated
 *   - Idempotent: same input always produces same output
 *
 * @param entries - Journal entries from ExecutionJournal
 * @returns Extracted trace and extraction statistics
 */
export function extractTrace(entries: JournalEntry[]): TraceExtractionResult {
  const trace: TraceEvent[] = [];
  const categories: Record<string, number> = {};
  let outcomesDerived = 0;
  let mutationsDerived = 0;
  let statesDerived = 0;

  // Sort entries by sequence to ensure ordering
  const sorted = [...entries].sort((a, b) => a.sequence - b.sequence);

  for (const entry of sorted) {
    const category = resolveCategory(entry.type);
    categories[category] = (categories[category] ?? 0) + 1;

    // Primary trace event (one-to-one from journal)
    const primaryEvent: TraceEvent = {
      id: entry.id,
      executionId: entry.executionId,
      type: resolveTraceType(entry.type),
      timestamp: entry.timestamp,
      sequence: entry.sequence,
      payload: {
        ...entry.data,
        _category: category,
        _journalType: entry.type,
      },
    };
    trace.push(primaryEvent);

    // Derived events (from journal data, not fabricated)
    const stateEvent = deriveStateEvent(entry);
    if (stateEvent) {
      trace.push(stateEvent);
      statesDerived++;
    }

    const mutationEvent = deriveMutationEvent(entry);
    if (mutationEvent) {
      trace.push(mutationEvent);
      mutationsDerived++;
    }

    const outcomeEvent = deriveOutcomeEvent(entry);
    if (outcomeEvent) {
      trace.push(outcomeEvent);
      outcomesDerived++;
    }
  }

  // Re-sort trace by sequence (derived events have fractional sequences)
  trace.sort((a, b) => a.sequence - b.sequence || a.timestamp - b.timestamp);

  return {
    trace,
    stats: {
      journalEntries: entries.length,
      traceEvents: trace.length,
      outcomesDerived,
      mutationsDerived,
      statesDerived,
      categories,
    },
  };
}

/**
 * Extract and validate a trace in one step.
 *
 * Convenience function that combines extraction + validation.
 * Returns both the extraction result and validation result.
 *
 * @param entries - Journal entries from ExecutionJournal
 * @param validator - TraceValidator instance
 * @returns Object with trace, extraction stats, and validation result
 */
export function extractAndValidate(
  entries: JournalEntry[],
  validator: { validate: (trace: TraceEvent[]) => { valid: boolean; errors: Array<{ code: string; message: string }> } }
): { extraction: TraceExtractionResult; validation: ReturnType<typeof validator.validate> } {
  const extraction = extractTrace(entries);
  const validation = validator.validate(extraction.trace);
  return { extraction, validation };
}
