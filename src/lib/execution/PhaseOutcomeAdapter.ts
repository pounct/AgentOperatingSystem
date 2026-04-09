// ============================================================
// Phoenix v10.3 — Phase Outcome Adapter
//
// Maps pipeline execution result → ExecutionOutcome.
//
// The pipeline returns an ExecutionRecord after running all
// phases. This adapter observes the record's state and
// derives a unified outcome.
//
// Authority rule:
//   Phase outcomes always have authority: "phase"
//   → Engine is the one who applies lifecycle transitions
//
// v10.3 note:
//   Phases currently mutate lifecycle via facades (e.g.,
//   ctx.executionLifecycle.failExecution()). So the phase
//   outcome is OBSERVATIONAL — the lifecycle transition
//   already happened inside the phase.
//
//   In v11+, phases return outcomes instead of mutating
//   directly, and applyOutcome becomes the sole enforcement
//   point for both policies AND phases.
// ============================================================

import type { ExecutionRecord } from "@/lib/platform/types";
import type { ExecutionOutcome } from "./ExecutionOutcome";

/**
 * Convert a pipeline execution result to an ExecutionOutcome.
 *
 * Derives the outcome from the record's status after the
 * pipeline ran. This is observational in v10.3 (phases still
 * mutate via facades) but establishes the unified decision
 * pattern for future enforcement.
 *
 * @param record - The execution record after pipeline run (may be null)
 * @param handledBy - Which phase handled the tick (from cycle.handledBy)
 * @returns Normalized execution outcome with authority: "phase"
 *
 * @example
 * ```ts
 * // Phase failed the execution
 * phaseToOutcome({ status: "FAILED", error: "budget exceeded" }, "decision")
 * // → { action: "fail", authority: "phase", reason: "budget exceeded", metadata: { handledBy: "decision" } }
 *
 * // Phase completed the execution
 * phaseToOutcome({ status: "COMPLETED" }, "planning")
 * // → { action: "continue", authority: "phase", reason: "execution completed", metadata: { handledBy: "planning" } }
 *
 * // No phase handled (pipeline returned unchanged record)
 * phaseToOutcome({ status: "EXECUTING" }, undefined)
 * // → { action: "continue", authority: "phase" }
 * ```
 */
export function phaseToOutcome(
  record: ExecutionRecord | null,
  handledBy?: string
): ExecutionOutcome {
  // No record — nothing happened
  if (!record) {
    return { action: "continue", authority: "phase" };
  }

  const metadata = handledBy ? { handledBy } : undefined;

  // Terminal states — derive action from status
  switch (record.status) {
    case "FAILED":
      return {
        action: "fail",
        authority: "phase",
        reason: record.error ?? undefined,
        metadata,
      };

    case "PAUSED":
      return {
        action: "pause",
        authority: "phase",
        reason: "phase requested pause",
        metadata,
      };

    case "COMPLETED":
      return {
        action: "continue",
        authority: "phase",
        reason: "execution completed",
        metadata,
      };

    case "CANCELLED":
      return {
        action: "fail",
        authority: "phase",
        reason: record.error ?? "execution cancelled",
        metadata,
      };

    default:
      // Still executing — phase didn't trigger terminal transition
      return {
        action: "continue",
        authority: "phase",
        metadata,
      };
  }
}
