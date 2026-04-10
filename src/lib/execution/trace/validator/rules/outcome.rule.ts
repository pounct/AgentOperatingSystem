// ============================================================
// Phoenix Trace Validator — Outcome Consistency Rule
//
// Validates that execution.outcome events have valid structure.
//   - action must be in: continue, pause, fail, retry
//   - authority must be in: policy, phase, engine
//
// Reference: ExecutionOutcome.ts (v10.3)
// Invariant: I7 — Decision normalization
// ============================================================

import type { TraceRule } from "../types";

/** Valid ExecutionAction values (mirrors ExecutionOutcome) */
const VALID_ACTIONS = ["continue", "pause", "fail", "retry"] as const;

/** Valid ExecutionAuthority values (mirrors ExecutionOutcome) */
const VALID_AUTHORITIES = ["policy", "phase", "engine"] as const;

/**
 * Outcome consistency rule: validates execution.outcome event structure.
 *
 * Checks:
 *   - outcome.action ∈ {continue, pause, fail, retry}
 *   - outcome.authority ∈ {policy, phase, engine}
 *
 * Violations indicate corrupted or unnormalized decisions.
 */
export const outcomeRule: TraceRule = (trace) => {
  const errors = [];

  trace.forEach((event, index) => {
    if (event.type !== "execution.outcome") return;

    const action = event.payload?.action;
    const authority = event.payload?.authority;

    if (!VALID_ACTIONS.includes(action as typeof VALID_ACTIONS[number])) {
      errors.push({
        code: "INVALID_ACTION",
        message: `Invalid action in outcome: ${String(action)}`,
        executionId: event.executionId,
        eventIndex: index,
      });
    }

    if (!VALID_AUTHORITIES.includes(authority as typeof VALID_AUTHORITIES[number])) {
      errors.push({
        code: "INVALID_AUTHORITY",
        message: `Invalid authority in outcome: ${String(authority)}`,
        executionId: event.executionId,
        eventIndex: index,
      });
    }
  });

  return { errors };
};
