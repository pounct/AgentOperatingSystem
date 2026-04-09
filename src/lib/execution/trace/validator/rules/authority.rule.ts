// ============================================================
// Phoenix v10.x — Authority Rule
//
// Validates that only the engine can mutate execution state.
//
// Invariant: I1 Single Execution Authority
//   Only the engine may apply lifecycle transitions.
//
// If an execution.mutation event exists with authority !== "engine",
// the trace violates Single Authority Principle.
//
// If violated → INVALID_AUTHORITY
// ============================================================

import type { TraceRule } from "../types";

export const authorityRule: TraceRule = (trace) => {
  const errors = [];

  trace.forEach((event, index) => {
    if (event.type === "execution.mutation") {
      const authority = event.payload?.authority;

      if (authority !== "engine") {
        errors.push({
          code: "INVALID_AUTHORITY",
          message: `Only engine can mutate execution state, got authority: "${authority as string}"`,
          executionId: event.executionId,
          eventIndex: index,
        });
      }
    }
  });

  return { errors };
};
