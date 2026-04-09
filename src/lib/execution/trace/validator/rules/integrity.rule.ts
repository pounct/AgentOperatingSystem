// ============================================================
// Phoenix Trace Validator — Integrity Rule
//
// Validates that trace events are self-sufficient.
//   - Every event must have id and executionId
//   - Every event must have a type
//
// Reference: Trace Spec — Rule 3: No gaps
//            Trace Spec — Event Structure
// ============================================================

import type { TraceRule } from "../types";

/** Required fields for every trace event */
const REQUIRED_FIELDS = ["id", "executionId", "type", "timestamp", "sequence"] as const;

/**
 * Integrity rule: ensures trace events are well-formed.
 *
 * Checks:
 *   - Every event has all required fields (id, executionId, type, timestamp, sequence)
 *   - Field values are non-empty where applicable
 *
 * Violations indicate trace corruption or malformed event emission.
 */
export const integrityRule: TraceRule = (trace) => {
  const errors = [];

  trace.forEach((event, index) => {
    for (const field of REQUIRED_FIELDS) {
      const value = event[field as keyof typeof event];

      if (value === undefined || value === null) {
        errors.push({
          code: "TRACE_CORRUPTION",
          message: `Missing required field: ${field}`,
          executionId: event.executionId ?? "unknown",
          eventIndex: index,
        });
      }
    }

    // String fields must be non-empty
    if (typeof event.id === "string" && event.id.length === 0) {
      errors.push({
        code: "TRACE_CORRUPTION",
        message: "Event id must be non-empty",
        executionId: event.executionId ?? "unknown",
        eventIndex: index,
      });
    }

    if (typeof event.executionId === "string" && event.executionId.length === 0) {
      errors.push({
        code: "TRACE_CORRUPTION",
        message: "Event executionId must be non-empty",
        executionId: event.executionId ?? "unknown",
        eventIndex: index,
      });
    }
  });

  return { errors };
};
