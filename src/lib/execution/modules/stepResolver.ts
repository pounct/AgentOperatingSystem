// ============================================================
// Phoenix v9.5 — Step Resolver Module
//
// Stateless service that resolves which execution steps are
// ready to run based on dependency analysis.
//
// Responsibility: ONE — find steps whose dependencies are
// all satisfied (completed).
//
// This is a pure function module — no side effects, no state.
// ============================================================

import type { ExecutionRecord, ExecutionStepRecord } from "@/lib/platform/types";
import type { BrainPlan } from "@/lib/contracts";
import type { StepResolverInput } from "./types";

/**
 * StepResolver — finds execution steps whose dependencies
 * are all completed, making them eligible for execution.
 *
 * Uses description-based matching between plan steps
 * (BrainPlanStep) and execution steps (ExecutionStepRecord).
 *
 * Rules:
 *   1. Step must be in "pending" status
 *   2. Step must have a matching plan step
 *   3. All dependency steps (by plan ID) must be completed
 */
export class StepResolver {
  /**
   * Find steps that are ready to execute.
   *
   * A step is ready when:
   *   - Its status is "pending"
   *   - Its plan step exists in the BrainPlan
   *   - All plan dependencies (dependsOn IDs) have their
   *     corresponding execution steps completed
   *
   * @param input - The resolver input (record + plan)
   * @returns Array of execution steps ready to run
   */
  findReadySteps(input: StepResolverInput): ExecutionStepRecord[] {
    const { record, plan } = input;

    // Build a set of completed step descriptions for O(1) lookup
    const completedDescriptions = new Set(
      record.steps
        .filter((s) => s.status === "completed")
        .map((s) => s.description)
    );

    return record.steps.filter((step) => {
      if (step.status !== "pending") return false;

      // Find matching plan step by description
      const planStep = plan.steps.find(
        (ps) => ps.description === step.description
      );
      if (!planStep) return false;

      // Check all dependencies are completed
      return planStep.dependsOn.every((depId) => {
        const depStep = plan.steps.find((ps) => ps.id === depId);
        if (!depStep) return true; // Unknown dep → assume satisfied
        return completedDescriptions.has(depStep.description);
      });
    });
  }
}
