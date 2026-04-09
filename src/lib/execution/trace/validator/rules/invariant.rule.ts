// ============================================================
// Phoenix v10.x — Invariant Rule
//
// Validates structural invariants from docs/phoenix-invariants.md.
//
// Current checks:
//   I7 — Decision Normalization: every execution must produce
//        at least one ExecutionOutcome event.
//
// This rule is the bridge between documentation invariants
// and automated trace verification. As new invariants are
// formalized, they should be added here.
//
// If violated → INVARIANT_BROKEN
// ============================================================

import type { TraceRule } from "../types";

export const invariantRule: TraceRule = (trace) => {
  const errors = [];

  if (trace.length === 0) {
    return { errors };
  }

  // I7: Decision Normalization — every execution must have outcome
  const hasOutcome = trace.some((e) => e.type === "execution.outcome");

  if (!hasOutcome) {
    errors.push({
      code: "INVARIANT_BROKEN",
      message: "Invariant I7 violated: every execution must produce an ExecutionOutcome",
      executionId: trace[0].executionId,
    });
  }

  return { errors };
};
