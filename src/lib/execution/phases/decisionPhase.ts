// ============================================================
// Phoenix v9.8 — Decision Phase
//
// Pipeline phase handling the DECIDE phase of execution.
// Invokes brain.decide() and applies the decision to
// execution state.
//
// Phase contract:
//   - Returns { handled: true } when a decision is applied
//   - Returns { handled: false } when no decision needed
//
// This is the LAST phase in the default pipeline.
// If it doesn't handle, the cycle returns as-is.
// ============================================================

import type { ExecutionRecord } from "@/lib/platform/types";
import { runtimeLog } from "@/lib/runtime-supervisor";
import type { ExecutionCycle } from "../cycle";
import type { PhaseContext, PhaseResult } from "../pipeline";

/**
 * DecisionPhase — invokes brain.decide() and applies action.
 *
 * Runs last in the default pipeline. At this point:
 *   - Plan exists (PlanningPhase handled)
 *   - Last step was reflected on (or no reflection needed)
 *   - No step is running
 *
 * The brain says WHAT to do. This phase does HOW.
 */
export class DecisionPhase {
  readonly name = "decision" as const;
  readonly order = 300 as const;

  async run(cycle: ExecutionCycle, ctx: PhaseContext): Promise<PhaseResult> {
    // Skip if terminal
    if (cycle.isTerminal) return { handled: false };

    // Skip if no plan (planning phase will handle)
    if (!cycle.hasPlan) return { handled: false };

    // Skip if a step is running (wait for it)
    if (cycle.hasRunningStep) return { handled: false };

    const { executionId, record, brainType } = cycle;
    const invoker = cycle.invoker;
    const stateView = cycle.stateView;

    if (!invoker || !stateView) return { handled: false };

    runtimeLog("debug", `Decision: brain.decide() invoked for ${executionId.slice(0, 8)} (brain: ${brainType})`, {
      component: "DecisionPhase",
      brainType,
    });

    const decisionResult = await invoker.invokeDecide(executionId, brainType, stateView);
    const decision = decisionResult.decision;

    ctx.journal(executionId, "brain.decided", {
      decisionType: decision.type,
      reason: "reason" in decision ? decision.reason : undefined,
      brainTimeMs: decisionResult.durationMs,
    });

    // Apply the decision (Golden Rule #3: execution acts, brain decides)
    switch (decision.type) {
      case "execute_step": {
        const matchStep = record.steps.find(
          (s) => s.description === decision.step.description && s.status === "pending"
        );
        if (matchStep) {
          await ctx.startStep(executionId, matchStep.id);
          await ctx.updateStep(executionId, matchStep.id, { status: "ready" });
          runtimeLog("info", `Decision: execute step "${decision.step.description.slice(0, 40)}"`, {
            component: "DecisionPhase",
            brainType,
            stepId: matchStep.id,
          });
        } else {
          runtimeLog("warn", `Decision: execute_step but step not found: "${decision.step.description.slice(0, 40)}"`, {
            component: "DecisionPhase",
            brainType,
          });
        }
        break;
      }

      case "complete": {
        await ctx.completeExecution(executionId, decision.result);
        runtimeLog("info", `Decision: complete (quality: ${decision.quality})`, {
          component: "DecisionPhase",
          brainType,
          quality: decision.quality,
        });
        break;
      }

      case "fail": {
        await ctx.failExecution(executionId, decision.reason);
        runtimeLog("info", `Decision: fail — ${decision.reason.slice(0, 80)}`, {
          component: "DecisionPhase",
          brainType,
          recovery: decision.recovery,
        });
        break;
      }

      case "wait": {
        runtimeLog("debug", `Decision: wait — ${decision.reason}`, {
          component: "DecisionPhase",
          brainType,
          maxWaitMs: decision.maxWaitMs,
        });
        break;
      }

      case "delegate": {
        runtimeLog("info", `Decision: delegate to "${decision.brainType}" — ${decision.reason}`, {
          component: "DecisionPhase",
          fromBrain: brainType,
          toBrain: decision.brainType,
        });
        ctx.store.update(executionId, {
          brainType: decision.brainType,
          brainPlan: null,
        });
        ctx.journal(executionId, "brain.delegated", {
          fromBrain: brainType,
          toBrain: decision.brainType,
          reason: decision.reason,
        });
        break;
      }

      case "revise_plan": {
        runtimeLog("info", `Decision: revise plan — ${decision.reason.slice(0, 80)}`, {
          component: "DecisionPhase",
          brainType,
        });
        ctx.store.update(executionId, {
          brainPlan: decision.revisedPlan,
        });
        ctx.journal(executionId, "brain.plan_revised", {
          reason: decision.reason,
          newStepCount: decision.revisedPlan.steps.length,
        });
        break;
      }
    }

    cycle.record = ctx.store.get(executionId)!;
    return { handled: true, record: cycle.record, next: "stop" };
  }
}
