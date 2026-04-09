// ============================================================
// Phoenix v9.5 — Planning Module
//
// Stateless service handling the PLAN phase of brain-driven
// execution. Invokes brain.plan() and materializes the result
// into execution steps.
//
// Responsibility: ONE — plan invocation + step creation.
//
// Golden Rules enforced:
//   #1: Brain produces plan → Module creates steps
//   #2: Brain reads projection → Module passes stateView
//   #3: Brain = policy → Module = mechanics
// ============================================================

import type {
  ExecutionRecord,
  ExecutionStepRecord,
} from "@/lib/platform/types";
import type { Goal } from "@/lib/contracts";
import { runtimeLog } from "@/lib/runtime-supervisor";
import type {
  TickContext,
  PlanningTickInput,
} from "./types";
import { StepResolver } from "./stepResolver";

/** Singleton step resolver instance */
const stepResolver = new StepResolver();

/**
 * PlanningModule — handles the PLAN phase.
 *
 * On tick:
 *   1. Constructs a Goal from the execution record
 *   2. Invokes brain.plan() via BrainInvoker
 *   3. Stores the plan on the execution record
 *   4. Creates execution steps from plan steps
 *   5. Marks dependency-ready steps as "ready"
 *
 * The brain NEVER creates steps. It only produces a plan.
 * This module (the execution mechanics) creates the steps.
 */
export class PlanningModule {
  /**
   * Execute one planning tick.
   *
   * @param ctx - Dependency injection context (store, engine ops, infra)
   * @param input - Planning tick input (record, brainType, stateView, invoker)
   * @returns The updated execution record, or null
   */
  async tick(
    ctx: TickContext,
    input: PlanningTickInput
  ): Promise<ExecutionRecord | null> {
    const { executionId, record, brainType, stateView, invoker } = input;

    const goal: Goal = {
      description: record.goal,
      constraints: [],
      priority: 5,
      createdAt: record.createdAt,
    };

    runtimeLog("info", `Planning: brain.plan() invoked for ${executionId.slice(0, 8)} (brain: ${brainType})`, {
      component: "PlanningModule",
      brainType,
    });

    // Invoke brain.plan() through BrainInvoker (Golden Rule #1)
    const planResult = await invoker.invokePlan(executionId, brainType, goal, stateView);

    // Store the plan on the execution record
    ctx.store.update(executionId, {
      brainPlan: planResult.plan,
      totalSteps: planResult.plan.steps.length,
    });

    // Create execution steps from the brain plan (mechanics, not policy)
    for (const planStep of planResult.plan.steps) {
      await ctx.addStep(executionId, {
        index: planStep.index,
        description: planStep.description,
        status: "pending",
        action: planStep.action.type,
        output: "",
        toolCalls: 0,
        reflections: 0,
      });
    }

    ctx.journal(executionId, "brain.planned", {
      planId: planResult.plan.id,
      stepCount: planResult.plan.steps.length,
      strategy: planResult.plan.strategy,
      brainTimeMs: planResult.durationMs,
    });

    await ctx.emitEvent("state.changed", ctx.buildContext(record), {
      action: "brain_planned",
      planId: planResult.plan.id,
      stepCount: planResult.plan.steps.length,
      brainTimeMs: planResult.durationMs,
    });

    // Mark dependency-ready steps as "ready"
    const updatedRecord = ctx.store.get(executionId);
    if (updatedRecord) {
      const readySteps = stepResolver.findReadySteps({
        record: updatedRecord,
        plan: planResult.plan,
      });
      for (const step of readySteps) {
        await ctx.updateStep(executionId, step.id, { status: "ready" });
      }
    }

    return ctx.store.get(executionId);
  }
}
