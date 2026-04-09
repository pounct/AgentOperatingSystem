// ============================================================
// Phoenix Trace Validator — Ordering Rule
//
// Validates that trace events are strictly ordered.
//   - Sequence numbers must be strictly increasing
//   - Timestamps must be non-decreasing
//
// Invariant: I13 — No implicit state transitions
//            (ordering violations hide implicit transitions)
// ============================================================

import type { TraceRule } from "../types";

/**
 * Ordering rule: ensures trace events are in valid sequence order.
 *
 * Checks:
 *   - sequence[i] < sequence[i+1] (strictly increasing)
 *   - timestamp[i] <= timestamp[i+1] (non-decreasing)
 *
 * Violations indicate trace corruption or clock skew.
 */
export const orderingRule: TraceRule = (trace) => {
  const errors = [];

  for (let i = 0; i < trace.length - 1; i++) {
    const current = trace[i];
    const next = trace[i + 1];

    // Sequence must be strictly increasing
    if (current.sequence >= next.sequence) {
      errors.push({
        code: "ORDER_VIOLATION",
        message: `Sequence not strictly increasing: ${current.sequence} >= ${next.sequence}`,
        executionId: current.executionId,
        eventIndex: i,
      });
    }

    // Timestamps must be non-decreasing (equal = same tick, allowed)
    if (current.timestamp > next.timestamp) {
      errors.push({
        code: "ORDER_VIOLATION",
        message: `Timestamps out of order: ${current.timestamp} > ${next.timestamp}`,
        executionId: current.executionId,
        eventIndex: i,
      });
    }
  }

  return { errors };
};
