// ============================================================
// Phoenix Trace Validator — Types
//
// Structural validation types for execution traces.
// The validator checks structural integrity, ordering,
// completeness, and invariant compliance of trace events.
//
// Design rule: Validator NEVER knows about Brain, Tools,
// Memory, or concrete Policies. It validates structure only.
//
// Reference: docs/phoenix-execution-trace-spec.md
//            docs/phoenix-invariants.md
// ============================================================

// ── Execution Decision Types (structural subset) ──────────

/** Valid execution actions (mirrors ExecutionOutcome) */
export type ExecutionAction = "continue" | "pause" | "fail" | "retry";

/** Valid execution authorities (mirrors ExecutionOutcome) */
export type ExecutionAuthority = "policy" | "phase" | "engine";

// ── Trace Event ───────────────────────────────────────────

/**
 * A single immutable event in an execution trace.
 *
 * Must contain:
 *   - id: unique event identifier
 *   - executionId: which execution this belongs to
 *   - type: event category (e.g. "execution.outcome")
 *   - timestamp: monotonic epoch ms
 *   - sequence: strictly increasing per execution
 *   - payload: optional structured data
 */
export interface TraceEvent {
  id: string;
  executionId: string;
  type: string;
  timestamp: number;
  sequence: number;
  payload?: Record<string, unknown>;
}

// ── Validation Error Codes ────────────────────────────────

/**
 * Structurally meaningful error codes for trace validation.
 *
 * Each code maps to a specific architectural violation:
 *   - ORDER_VIOLATION: events out of sequence/timestamp order
 *   - MISSING_OUTCOME: no execution.outcome event in trace
 *   - INVALID_ACTION: outcome action not in allowed set
 *   - INVALID_AUTHORITY: outcome authority not in allowed set
 *   - ILLEGAL_TRANSITION: lifecycle state transition not allowed
 *   - INVARIANT_BROKEN: formal invariant (I1-I15) violated
 *   - TRACE_CORRUPTION: required fields missing or malformed
 */
export type TraceValidationErrorCode =
  | "ORDER_VIOLATION"
  | "MISSING_OUTCOME"
  | "INVALID_ACTION"
  | "INVALID_AUTHORITY"
  | "ILLEGAL_TRANSITION"
  | "INVARIANT_BROKEN"
  | "TRACE_CORRUPTION";

// ── Validation Result Types ───────────────────────────────

/** A structural error found during trace validation */
export interface TraceValidationError {
  code: TraceValidationErrorCode;
  message: string;
  executionId: string;
  eventIndex?: number;
}

/** A non-fatal warning found during trace validation */
export interface TraceValidationWarning {
  message: string;
  executionId: string;
  eventIndex?: number;
}

/** Full result of trace validation */
export interface TraceValidationResult {
  valid: boolean;
  errors: TraceValidationError[];
  warnings: TraceValidationWarning[];
  stats: {
    events: number;
    outcomes: number;
    violations: number;
  };
}

// ── Rule Interface ────────────────────────────────────────

/**
 * A trace validation rule.
 *
 * Rules are pure functions: trace in → errors out.
 * They NEVER know about Brain, Tools, Memory, or Policies.
 * They validate structure, ordering, completeness only.
 *
 * @param trace - Array of trace events to validate
 * @returns Object containing errors and optional warnings
 */
export type TraceRule = (
  trace: TraceEvent[]
) => {
  errors: TraceValidationError[];
  warnings?: TraceValidationWarning[];
};
