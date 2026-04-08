// ============================================================
// Phoenix v9 — Default Brain
//
// The default brain implementation. Provides a straightforward
// plan-decide-reflect cycle for simple goal execution.
//
// Strategy:
//   plan: Decompose goal into sequential LLM call steps
//   decide: Execute pending steps in order
//   reflect: Assess quality, retry on failure (max 2)
//
// This brain is registered automatically at platform init.
// Custom brains can be added via BrainRegistry.register().
// ============================================================

import type {
  AgentBrain,
  Goal,
  ExecutionStateView,
  BrainPlan,
  BrainPlanStep,
  BrainDecision,
  BrainReflection,
} from "@/lib/contracts";

// ── DefaultBrain ────────────────────────────────────────────

/**
 * Default Brain — simple sequential execution strategy.
 *
 * Plan: Decompose goal into a single LLM call step.
 * Decide: Execute the next pending step, or complete if done.
 * Reflect: Assess quality, suggest retry on poor results.
 *
 * This is the fallback brain used when no specialized brain
 * matches the execution type. It handles simple goals that
 * can be achieved with a single LLM interaction.
 */
export class DefaultBrain implements AgentBrain {
  readonly type = "default";
  readonly description = "Default sequential execution brain";

  /**
   * Plan — create a simple execution plan.
   *
   * For the default brain, the plan is always a single step:
   * send the goal as an LLM prompt and get a response.
   *
   * More sophisticated brains (PlannerBrain, CoderBrain) would
   * decompose the goal into multiple steps with dependencies.
   */
  async plan(goal: Goal, state: ExecutionStateView): Promise<BrainPlan> {
    // If there's already a valid plan with pending steps, keep it
    if (state.plan && state.steps.some((s) => s.index >= state.currentStepIndex)) {
      return state.plan;
    }

    const planId = `plan_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const stepId = `${planId}_step_0`;

    const steps: BrainPlanStep[] = [
      {
        id: stepId,
        index: 0,
        description: goal.description,
        dependsOn: [],
        action: {
          type: "llm_call",
          prompt: goal.description,
          systemPrompt: goal.context
            ? `Context: ${goal.context}\n\nYou are a helpful assistant. Address the user's goal directly.`
            : "You are a helpful assistant. Address the user's goal directly.",
        },
        expectedOutput: "A comprehensive response to the goal",
        suggestedTimeoutMs: 30_000,
      },
    ];

    return {
      id: planId,
      goal: goal.description,
      steps,
      strategy: "sequential",
      reasoning: `Default brain: single-step execution for goal "${goal.description}"`,
      estimatedSteps: 1,
      requiredTools: [],
      createdAt: Date.now(),
    };
  }

  /**
   * Decide — choose the next action based on execution state.
   *
   * Logic:
   * 1. If no plan → return complete (caller should invoke plan() first)
   * 2. Find next pending step → execute it
   * 3. All steps done → complete
   * 4. Too many failures → fail
   */
  async decide(state: ExecutionStateView): Promise<BrainDecision> {
    const { plan, steps, completedSteps, failedSteps } = state;

    // No plan — signal that planning is needed
    if (!plan) {
      return {
        type: "complete",
        result: "No plan available. Execution requires planning first.",
        quality: 0,
      } satisfies BrainDecision;
    }

    // Find next pending step
    const nextStep = steps.find(
      (s) => s.index >= state.currentStepIndex &&
        !completedSteps.some((cs) => cs.description === s.description) &&
        !failedSteps.some((fs) => fs.description === s.description)
    );

    if (nextStep) {
      return {
        type: "execute_step",
        step: nextStep,
        reason: `Next pending step: "${nextStep.description}"`,
      } satisfies BrainDecision;
    }

    // All steps completed
    if (completedSteps.length >= plan.steps.length) {
      const lastOutput = completedSteps[completedSteps.length - 1]?.output ?? "";
      return {
        type: "complete",
        result: lastOutput,
        quality: 1.0,
      } satisfies BrainDecision;
    }

    // All steps failed
    if (failedSteps.length >= plan.steps.length) {
      const lastError = failedSteps[failedSteps.length - 1]?.error ?? "All steps failed";
      return {
        type: "fail",
        reason: `All ${failedSteps.length} step(s) failed. Last error: ${lastError}`,
        recovery: "abort",
      } satisfies BrainDecision;
    }

    // Fallback — complete with whatever we have
    return {
      type: "complete",
      result: "Execution complete (unknown state)",
      quality: 0.5,
    } satisfies BrainDecision;
  }

  /**
   * Reflect — assess a completed step's quality.
   *
   * Simple heuristic:
   * - Success with output → satisfactory (continue)
   * - Success with empty output → partial (retry once)
   * - Failure → insufficient (retry with alternative, or abort)
   */
  async reflect(
    state: ExecutionStateView,
    stepResult: { id: string; status: string; output: string; error: string | null }
  ): Promise<BrainReflection> {
    const isFailure = stepResult.status === "failed";
    const hasOutput = stepResult.output && stepResult.output.trim().length > 0;
    const emptyOutput = stepResult.output && stepResult.output.trim().length < 10;

    // Count previous reflections for this step to limit retries
    const previousReflections = state.reflections.filter(
      (r) => r.stepId === stepResult.id
    );

    if (isFailure) {
      const errorStr = stepResult.error ?? "Unknown error";
      if (previousReflections.length >= 2) {
        return {
          stepId: stepResult.id,
          quality: 0,
          assessment: "error",
          issues: [errorStr, `Max retries (${previousReflections.length}) reached`],
          action: "abort",
          suggestedFix: undefined,
        };
      }
      return {
        stepId: stepResult.id,
        quality: 0,
        assessment: "error",
        issues: [errorStr],
        action: "retry",
        suggestedFix: `Retry with error context: "${errorStr.slice(0, 200)}"`,
      };
    }

    if (!hasOutput || emptyOutput) {
      return {
        stepId: stepResult.id,
        quality: 0.3,
        assessment: "insufficient",
        issues: ["Step output is empty or too short"],
        action: previousReflections.length >= 1 ? "continue" : "retry",
        suggestedFix: "Retry with explicit instruction to provide detailed output",
      };
    }

    // Success with good output
    return {
      stepId: stepResult.id,
      quality: 0.8,
      assessment: "satisfactory",
      issues: [],
      action: "continue",
    };
  }
}
