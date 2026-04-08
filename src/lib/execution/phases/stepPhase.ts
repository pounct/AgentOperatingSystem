// ============================================================
// Phoenix v9.5 — Step Phase
//
// Stateless phase that resolves which execution steps are
// ready to run based on dependency analysis.
//
// Responsibility: ONE — find steps whose dependencies are
// all satisfied (completed).
//
// Note: This phase is currently used INTERNALLY by
// PlanningPhase (after creating steps from a plan).
// In v10 it may become a standalone pipeline phase.
// ============================================================

import type { ExecutionRecord, ExecutionStepRecord } from "@/lib/platform/types";
import type { BrainPlan } from "@/lib/contracts";

/**
 * StepPhase — finds execution steps whose dependencies
 * are all completed, making them eligible for execution.
 */
export class StepPhase {
  /**
   * Find steps that are ready to execute.
   *
   * A step is ready when:
   *   - Its status is "pending"
   *   - Its plan step exists in the BrainPlan
   *   - All plan dependencies (dependsOn IDs) have their
   *     corresponding execution steps completed
   */
  findReadySteps(record: ExecutionRecord, plan: BrainPlan): ExecutionStepRecord[] {
    const completedDescriptions = new Set(
      record.steps
        .filter((s) => s.status === "completed")
        .map((s) => s.description)
    );

    return record.steps.filter((step) => {
      if (step.status !== "pending") return false;

      const planStep = plan.steps.find(
        (ps) => ps.description === step.description
      );
      if (!planStep) return false;

      return planStep.dependsOn.every((depId) => {
        const depStep = plan.steps.find((ps) => ps.id === depId);
        if (!depStep) return true;
        return completedDescriptions.has(depStep.description);
      });
    });
  }
}
