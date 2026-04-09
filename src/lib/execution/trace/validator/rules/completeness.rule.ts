// ============================================================
// Phoenix Trace Validator — Completeness Rule
//
// Validates that critical events are present.
//   - Every execution trace must contain at least one outcome
//
// Invariant: I7 — Decision normalization
//            (all decisions must produce ExecutionOutcome)
// ============================================================

import type { TraceRule } from "../types";

/**
 * Completeness rule: ensures critical events exist in trace.
 *
 * Checks:
 *   - At least one execution.outcome event present
 *
 * Violations indicate a decision was made without being
 * normalized through the ExecutionOutcome model.
 */
export const completenessRule: TraceRule = (trace) => {
  const errors = [];
  let hasOutcome = false;

  for (let i = 0; i < trace.length; i++) {
    if (trace[i].type === "execution.outcome") {
      hasOutcome = true;
    }
  }

  if (!hasOutcome) {
    errors.push({
      code: "MISSING_OUTCOME",
      message: "Trace has no execution.outcome event",
      executionId: trace[0]?.executionId ?? "unknown",
    });
  }

  return { errors };
};
