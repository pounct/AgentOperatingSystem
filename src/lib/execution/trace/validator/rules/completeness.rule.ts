// ============================================================
// Phoenix v10.7 — Completeness Rule
//
// Validates that all critical events are present in the trace.
//
// Invariants enforced:
//   - Every trace must contain at least one execution.outcome
//   - This ensures no execution ends without a recorded decision
//
// References:
//   - Invariant I2: "applyOutcome is the sole mutation gate"
//   - Invariant I7: "Decision normalization"
//   - Failure Model: "No silent failure"
// ============================================================

import type { TraceRule, TraceValidationError, TraceValidationWarning } from "../types";

/**
 * Validate that the trace contains all required event types.
 *
 * Currently enforces:
 * 1. At least one execution.outcome must exist
 *
 * An execution without an outcome means the engine stopped
 * without recording WHY — this violates the Single Authority
 * Principle (I1) and makes the execution unexplainable.
 */
export const completenessRule: TraceRule = (trace) => {
  const errors: TraceValidationError[] = [];
  const warnings: TraceValidationWarning[] = [];

  if (trace.length === 0) {
    errors.push({
      code: "MISSING_OUTCOME",
      message: "Trace is empty — no events recorded",
      executionId: "unknown",
    });
    return { errors, warnings };
  }

  const hasOutcome = trace.some((e) => e.type === "execution.outcome");

  if (!hasOutcome) {
    errors.push({
      code: "MISSING_OUTCOME",
      message: "Trace has no execution.outcome event — decision not recorded",
      executionId: trace[0].executionId,
    });
  }

  // Warning: execution started but never reached a terminal state
  const hasStarted = trace.some((e) => e.type === "execution.started");
  const hasTerminal = trace.some(
    (e) =>
      e.type === "execution.completed" ||
      e.type === "execution.failed" ||
      e.type === "execution.cancelled"
  );

  if (hasStarted && !hasTerminal) {
    warnings.push({
      message: "Execution started but no terminal event found",
      executionId: trace[0].executionId,
    });
  }

  return { errors, warnings };
};
