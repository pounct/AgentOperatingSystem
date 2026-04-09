// ============================================================
// Phoenix v10.7 — Trace Validator Types
//
// Defines the type system for execution trace validation.
// The validator verifies structural correctness of execution
// traces without knowledge of tools, brain, or concrete policies.
//
// Architecture:
//   TraceValidator (pipeline) → TraceRule (per-rule) → Result
//
// Design rule: Structural-only validation.
//   - The validator never imports tools, brain, memory, or
//     concrete policy implementations.
//   - It validates STRUCTURE → ORDER → COHERENCE → COMPLETENESS
//
// This prevents Capability Collapse in the validator itself.
// ============================================================

// ── Execution Outcome Types (aligned with ExecutionOutcome.ts) ──

/** Actions an execution can take (mirror of ExecutionAction) */
export type TraceAction = "continue" | "pause" | "fail" | "retry";

/** Authorities that can produce execution decisions (mirror of ExecutionAuthority) */
export type TraceAuthority = "policy" | "phase" | "engine";

// ── Trace Event ──────────────────────────────────────────────

/**
 * A single event in an execution trace.
 *
 * Each event is:
 *   - Immutable (once appended, never modified)
 *   - Timestamped (monotonic within an execution)
 *   - Ordered (sequence number strictly increasing)
 *   - Self-describing (type + payload)
 *
 * @example
 * ```ts
 * {
 *   id: "evt_abc123",
 *   executionId: "exec_456",
 *   type: "execution.outcome",
 *   timestamp: 1710000000000,
 *   sequence: 42,
 *   payload: { action: "fail", authority: "policy", reason: "budget exceeded" }
 * }
 * ```
 */
export interface TraceEvent {
  /** Unique event identifier */
  readonly id: string;
  /** Execution this event belongs to */
  readonly executionId: string;
  /** Event type (e.g. "execution.outcome", "phase.started") */
  readonly type: string;
  /** Monotonic timestamp (epoch ms) */
  readonly timestamp: number;
  /** Strictly increasing sequence number within execution */
  readonly sequence: number;
  /** Event-specific data payload */
  readonly payload?: Record<string, unknown>;
}

// ── Validation Error Codes ───────────────────────────────────

/**
 * Error codes for trace validation failures.
 *
 * Each code maps to a specific structural invariant violation:
 *
 * - ORDER_VIOLATION      — events out of monotonic order
 * - MISSING_OUTCOME      — no execution.outcome event in trace
 * - INVALID_ACTION       — unknown action in outcome payload
 * - INVALID_AUTHORITY    — unknown or unauthorized authority
 * - ILLEGAL_TRANSITION   — lifecycle state machine violation
 * - INVARIANT_BROKEN     — formal invariant (I1-I15) violation
 * - TRACE_CORRUPTION     — missing required identifiers or structure
 */
export type TraceValidationErrorCode =
  | "ORDER_VIOLATION"
  | "MISSING_OUTCOME"
  | "INVALID_ACTION"
  | "INVALID_AUTHORITY"
  | "ILLEGAL_TRANSITION"
  | "INVARIANT_BROKEN"
  | "TRACE_CORRUPTION";

// ── Validation Error ─────────────────────────────────────────

/**
 * A trace validation error.
 *
 * Each error is tied to a specific execution and optionally
 * a specific event index for pinpointing the violation.
 */
export interface TraceValidationError {
  /** Machine-readable error code */
  readonly code: TraceValidationErrorCode;
  /** Human-readable error description */
  readonly message: string;
  /** Execution ID where the violation occurred */
  readonly executionId: string;
  /** Index of the offending event in the trace (if applicable) */
  readonly eventIndex?: number;
}

// ── Validation Warning ───────────────────────────────────────

/**
 * A trace validation warning (non-blocking).
 *
 * Warnings indicate potential issues that do not invalidate
 * the trace but may warrant investigation.
 */
export interface TraceValidationWarning {
  /** Human-readable warning description */
  readonly message: string;
  /** Execution ID where the warning was raised */
  readonly executionId: string;
  /** Index of the relevant event (if applicable) */
  readonly eventIndex?: number;
}

// ── Validation Result ────────────────────────────────────────

/**
 * Result of trace validation.
 *
 * `valid === true`  → trace passes all structural rules
 * `valid === false` → at least one rule violation detected
 *
 * Stats provide aggregate information for observability:
 *   - events: total events in the trace
 *   - outcomes: number of execution.outcome events
 *   - violations: total error count
 */
export interface TraceValidationResult {
  /** Whether the trace is structurally valid */
  readonly valid: boolean;
  /** All structural errors found */
  readonly errors: TraceValidationError[];
  /** Non-blocking warnings */
  readonly warnings: TraceValidationWarning[];
  /** Aggregate statistics */
  readonly stats: {
    /** Total events in the trace */
    readonly events: number;
    /** Number of execution.outcome events */
    readonly outcomes: number;
    /** Total validation errors */
    readonly violations: number;
  };
}

// ── Validation Rule ──────────────────────────────────────────

/**
 * A validation rule that checks a trace for structural violations.
 *
 * Rules are pure functions — they receive a trace and return
 * errors and optional warnings. Rules must NEVER:
 *   - Import tools, brain, memory, or concrete policies
 *   - Modify the trace
 *   - Have side effects
 *   - Depend on external state
 *
 * This ensures the validator remains capability-neutral and
 * compatible with future Capability Kernel (v11).
 *
 * @example
 * ```ts
 * const myRule: TraceRule = (trace) => ({
 *   errors: trace.length === 0
 *     ? [{ code: "TRACE_CORRUPTION", message: "Empty trace", executionId: "unknown" }]
 *     : [],
 * });
 * ```
 */
export type TraceRule = (
  trace: readonly TraceEvent[]
) => {
  errors: TraceValidationError[];
  warnings?: TraceValidationWarning[];
};

// ── Valid Actions / Authorities ──────────────────────────────

/** Set of valid ExecutionAction values for validation */
export const VALID_TRACE_ACTIONS: readonly TraceAction[] = [
  "continue",
  "pause",
  "fail",
  "retry",
] as const;

/** Set of valid ExecutionAuthority values for validation */
export const VALID_TRACE_AUTHORITIES: readonly TraceAuthority[] = [
  "policy",
  "phase",
  "engine",
] as const;

/** Valid lifecycle transitions (from → allowed targets) */
export const VALID_LIFECYCLE_TRANSITIONS: Readonly<Record<string, readonly string[]>> = {
  running: ["paused", "failed", "completed"],
  paused: ["running"],
  completed: [],
  failed: [],
  cancelled: [],
} as const;
