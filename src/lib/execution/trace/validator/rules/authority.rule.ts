// ============================================================
// Phoenix Trace Validator — Authority Rule
//
// Validates that only the engine can produce mutations.
//   - execution.mutation events must have authority="engine"
//   - policy must never appear as mutation authority
//
// Invariant: I1 — Single Execution Authority
//            I2 — applyOutcome is sole mutation gate
//            I3 — Policies are read-only
// ============================================================

import type { TraceRule } from "../types";

/**
 * Authority rule: ensures only engine can mutate execution state.
 *
 * Checks:
 *   - execution.mutation events must have authority="engine"
 *
 * Violations indicate a component bypassed applyOutcome().
 */
export const authorityRule: TraceRule = (trace) => {
  const errors = [];

  trace.forEach((event, index) => {
    if (event.type !== "execution.mutation") return;

    const authority = event.payload?.authority;

    if (authority !== "engine") {
      errors.push({
        code: "INVALID_AUTHORITY",
        message: `Only engine can mutate execution state, found authority="${String(authority)}"`,
        executionId: event.executionId,
        eventIndex: index,
      });
    }
  });

  return { errors };
};
