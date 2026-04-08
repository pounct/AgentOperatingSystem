// ============================================================
// Phoenix v9.8 — Planning Phase
//
// Pipeline phase handling the PLAN phase of execution.
// Invokes brain.plan() and materializes the result into
// execution steps.
//
// Phase contract:
//   - Returns { handled: true } when plan is created
//   - Returns { handled: false } when plan already exists
//
// Golden Rules enforced:
//   #1: Brain produces plan → Phase creates steps
//   #2: Brain reads projection → Phase passes stateView
//   #3: Brain = policy → Phase = mechanics
// ============================================================

import type { Goal } from "@/lib/contracts";
import { runtimeLog } from "@/lib/runtime-supervisor";
import type { ExecutionCycle } from "../cycle";
import type { PhaseContext, PhaseResult } from "../pipeline";
import { StepPhase } from "./stepPhase";

/** Singleton step resolver */
const stepPhase = new StepPhase();

/**
 * PlanningPhase — creates a plan if the execution has none.
 *
 * Runs first in the pipeline. If a plan already exists,
 * returns { handled: false } to let subsequent phases run.
 *
 * After creating the plan:
 *   1. Stores plan on execution record
 *   2. Creates execution steps from plan steps
 *   3. Marks dependency-ready steps as "ready"
 */
export class PlanningPhase {
  readonly name = "planning" as const;
  readonly order = 100 as const;

  async run(cycle: ExecutionCycle, ctx: PhaseContext): Promise<PhaseResult> {
    // Skip if terminal
    if (cycle.isTerminal) return { handled: false };

    // Skip if plan already exists
    if (cycle.hasPlan) return { handled: false };

    const { executionId, record, brainType } = cycle;
    const invoker = cycle.invoker;
    const stateView = cycle.stateView;

    if (!invoker || !stateView) {
      runtimeLog("warn", `Planning: missing invoker or stateView for ${executionId.slice(0, 8)}`, {
        component: "PlanningPhase",
      });
      return { handled: false };
    }

    const goal: Goal = {
      description: record.goal,
      constraints: [],
      priority: 5,
      createdAt: record.createdAt,
    };

    runtimeLog("info", `Planning: brain.plan() invoked for ${executionId.slice(0, 8)} (brain: ${brainType})`, {
      component: "PlanningPhase",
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
      const readySteps = stepPhase.findReadySteps(updatedRecord, planResult.plan);
      for (const step of readySteps) {
        await ctx.updateStep(executionId, step.id, { status: "ready" });
      }
      cycle.record = ctx.store.get(executionId)!;
    }

    return { handled: true, record: cycle.record, next: "stop" };
  }
}
