// ============================================================
// Phoenix v10.7 — Outcome Rule
//
// Validates structure of execution.outcome events.
//
// Invariants enforced:
//   - action must be a known ExecutionAction
//   - authority must be a known ExecutionAuthority
//
// References:
//   - Invariant I7: "Decision normalization"
//   - Invariant I2: "applyOutcome is the sole mutation gate"
// ============================================================

import type { TraceRule, TraceValidationError } from "../types";

/** Valid execution actions */
const VALID_ACTIONS = new Set(["continue", "pause", "fail", "retry"]);

/** Valid execution authorities */
const VALID_AUTHORITIES = new Set(["policy", "phase", "engine"]);

/**
 * Validate that all execution.outcome events have valid structure.
 *
 * Checks:
 * 1. payload.action must be a known ExecutionAction
 * 2. payload.authority must be a known ExecutionAuthority
 *
 * Unknown actions or authorities indicate a decision format
 * that doesn't conform to the ExecutionOutcome model — this
 * means the decision normalization contract (I7) is broken.
 */
export const outcomeRule: TraceRule = (trace) => {
  const errors: TraceValidationError[] = [];

  for (let i = 0; i < trace.length; i++) {
    const event = trace[i];

    if (event.type !== "execution.outcome") continue;

    const action = event.payload?.action;
    const authority = event.payload?.authority;

    if (action === undefined || action === null) {
      errors.push({
        code: "INVALID_ACTION",
        message: "execution.outcome missing 'action' in payload",
        executionId: event.executionId,
        eventIndex: i,
      });
    } else if (!VALID_ACTIONS.has(action as string)) {
      errors.push({
        code: "INVALID_ACTION",
        message: `Unknown action: "${action}" — must be one of: continue, pause, fail, retry`,
        executionId: event.executionId,
        eventIndex: i,
      });
    }

    if (authority === undefined || authority === null) {
      errors.push({
        code: "INVALID_AUTHORITY",
        message: "execution.outcome missing 'authority' in payload",
        executionId: event.executionId,
        eventIndex: i,
      });
    } else if (!VALID_AUTHORITIES.has(authority as string)) {
      errors.push({
        code: "INVALID_AUTHORITY",
        message: `Unknown authority: "${authority}" — must be one of: policy, phase, engine`,
        executionId: event.executionId,
        eventIndex: i,
      });
    }
  }

  return { errors };
};
