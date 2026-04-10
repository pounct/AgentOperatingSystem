// ============================================================
// Phoenix Trace Validator — Lifecycle Rule
//
// Validates that lifecycle state transitions are legal.
//   - running → paused ✅
//   - running → failed ✅
//   - running → completed ✅
//   - paused → running ✅
//   - paused → failed ✅ (timeout, cancellation)
//   - failed → running ❌ (terminal)
//   - failed → paused ❌ (terminal)
//
// Reference: Failure Model (docs/phoenix-failure-model.md)
// Reference: Expected Graph (docs/phoenix-invariants.md I19)
// Invariant: I13 — No implicit state transitions
// ============================================================

import type { TraceRule } from "../types";

/**
 * Valid lifecycle state transitions.
 *
 * Key rules:
 *   - running can go to paused or failed
 *   - paused can go back to running
 *   - Terminal states (failed, completed, cancelled) cannot transition
 */
const VALID_TRANSITIONS: Record<string, string[]> = {
  running: ["paused", "failed", "completed"],
  paused: ["running", "failed"],
  failed: [],
  completed: [],
  cancelled: [],
};

/**
 * Lifecycle rule: validates execution state transitions.
 *
 * Checks:
 *   - execution.state events follow valid state machine transitions
 *   - Terminal states (failed, completed, cancelled) never transition
 *
 * Violations indicate illegal lifecycle manipulation.
 */
export const lifecycleRule: TraceRule = (trace) => {
  const errors = [];
  let lastState: string | null = null;

  trace.forEach((event, index) => {
    if (event.type !== "execution.state") return;

    const nextState = event.payload?.state as string | undefined;

    if (!nextState) return;

    if (lastState !== null) {
      const allowed = VALID_TRANSITIONS[lastState];

      if (!allowed || !allowed.includes(nextState)) {
        errors.push({
          code: "ILLEGAL_TRANSITION",
          message: `Illegal lifecycle transition: ${lastState} → ${nextState}`,
          executionId: event.executionId,
          eventIndex: index,
        });
      }
    }

    lastState = nextState;
  });

  return { errors };
};
