// ============================================================
// Phoenix v10.7 — Ordering Rule
//
// Validates strict monotonic ordering of trace events.
//
// Invariants enforced:
//   - sequence must be strictly increasing (sequence[i] < sequence[i+1])
//   - timestamp must be non-decreasing (timestamp[i] <= timestamp[i+1])
//
// References:
//   - Trace Spec: "Events must be strictly ordered per execution"
//   - Invariant I13: "No implicit state transitions" (ordering enables this)
// ============================================================

import type { TraceRule } from "../types";

/**
 * Validate that trace events are in strict monotonic order.
 *
 * Checks two ordering constraints:
 * 1. Sequence numbers must be strictly increasing
 * 2. Timestamps must be non-decreasing (equal is OK for
 *    micro-batch or same-tick events, but sequence must differ)
 *
 * A single event trace is always valid (nothing to compare).
 */
export const orderingRule: TraceRule = (trace) => {
  const errors = [];

  for (let i = 0; i < trace.length - 1; i++) {
    const current = trace[i];
    const next = trace[i + 1];

    // Sequence must be STRICTLY increasing
    if (current.sequence >= next.sequence) {
      errors.push({
        code: "ORDER_VIOLATION",
        message: `Sequence not strictly increasing: ${current.sequence} >= ${next.sequence}`,
        executionId: current.executionId,
        eventIndex: i + 1,
      });
    }

    // Timestamp must be non-decreasing (equal allowed, sequence breaks ties)
    if (current.timestamp > next.timestamp) {
      errors.push({
        code: "ORDER_VIOLATION",
        message: `Timestamp out of order: ${current.timestamp} > ${next.timestamp}`,
        executionId: current.executionId,
        eventIndex: i + 1,
      });
    }
  }

  return { errors };
};
