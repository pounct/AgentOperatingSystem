// ============================================================
// Phoenix v10.x — Lifecycle Rule
//
// Validates that execution state transitions follow the
// closed state machine defined in the Failure Model.
//
// Valid transitions:
//   running  → paused, failed
//   paused   → running
//
// Terminal states (failed, completed) have no outgoing transitions.
//
// If violated → ILLEGAL_TRANSITION
// ============================================================

import type { TraceRule } from "../types";

/**
 * Closed set of valid lifecycle transitions.
 * Missing entry = no transition allowed (terminal state).
 */
const VALID_TRANSITIONS: Record<string, ReadonlySet<string>> = {
  running: new Set(["paused", "failed", "completed"]),
  paused: new Set(["running"]),
};

export const lifecycleRule: TraceRule = (trace) => {
  const errors = [];
  let lastState: string | null = null;

  trace.forEach((event, index) => {
    if (event.type !== "execution.state") return;

    const nextState = event.payload?.state as string | undefined;

    if (!nextState) {
      errors.push({
        code: "ILLEGAL_TRANSITION",
        message: "execution.state event missing state in payload",
        executionId: event.executionId,
        eventIndex: index,
      });
      return;
    }

    if (lastState !== null) {
      const allowed = VALID_TRANSITIONS[lastState];
      if (!allowed || !allowed.has(nextState)) {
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
