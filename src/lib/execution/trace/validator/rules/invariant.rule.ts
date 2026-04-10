// ============================================================
// Phoenix Trace Validator — Invariant Rule
//
// Validates that formal invariants (I1-I15) are respected.
//
// Checks implemented:
//   I1: Single Execution Authority
//       → Only one component may produce mutations
//   I2: applyOutcome is sole mutation gate
//       → All mutations must have engine authority
//   I7: Decision normalization
//       → Every execution must have at least one outcome
//
// Reference: docs/phoenix-invariants.md
// ============================================================

import type { TraceRule } from "../types";

/**
 * Invariant rule: validates formal invariants from the Invariant Catalog.
 *
 * Checks:
 *   - I1: No more than one authority producing mutations
 *   - I2: All mutations must have authority="engine"
 *   - I7: Every execution must have at least one execution.outcome
 *
 * Violations indicate fundamental architectural invariant breaches.
 */
export const invariantRule: TraceRule = (trace) => {
  const errors = [];

  // ── I7: Every execution must have outcome ────────────────
  const hasOutcome = trace.some((e) => e.type === "execution.outcome");

  if (trace.length > 0 && !hasOutcome) {
    errors.push({
      code: "INVARIANT_BROKEN",
      message: "I7 violated: execution has no outcome event",
      executionId: trace[0].executionId,
    });
  }

  // ── I1 + I2: Single authority for mutations ──────────────
  const mutationAuthorities = new Set<string>();

  for (const event of trace) {
    if (event.type === "execution.mutation") {
      const authority = event.payload?.authority as string | undefined;
      if (authority) {
        mutationAuthorities.add(authority);
      }
    }
  }

  // I2: Only engine may mutate
  for (const authority of mutationAuthorities) {
    if (authority !== "engine") {
      errors.push({
        code: "INVARIANT_BROKEN",
        message: `I2 violated: non-engine authority produced mutation: "${authority}"`,
        executionId: trace[0]?.executionId ?? "unknown",
      });
    }
  }

  // I1: At most one mutation authority
  if (mutationAuthorities.size > 1) {
    errors.push({
      code: "INVARIANT_BROKEN",
      message: `I1 violated: multiple mutation authorities found: ${[...mutationAuthorities].join(", ")}`,
      executionId: trace[0]?.executionId ?? "unknown",
    });
  }

  return { errors };
};
