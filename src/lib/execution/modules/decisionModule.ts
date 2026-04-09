// ============================================================
// Phoenix v9.5 — Decision Module
//
// Stateless service handling the DECIDE phase of brain-driven
// execution. Invokes brain.decide() and applies the decision
// to execution state.
//
// Responsibility: ONE — decision invocation + application.
//
// Golden Rules enforced:
//   #1: Brain produces decision → Module applies it
//   #3: Brain says WHAT → Module does HOW
// ============================================================

import type { ExecutionRecord } from "@/lib/platform/types";
import { runtimeLog } from "@/lib/runtime-supervisor";
import type {
  TickContext,
  DecisionTickInput,
} from "./types";

/**
 * DecisionModule — handles the DECIDE phase.
 *
 * On tick:
 *   1. Invokes brain.decide() via BrainInvoker
 *   2. Journals the decision
 *   3. Applies the decision to execution state
 *
 * Decision types handled:
 *   - execute_step: mark matching step as ready
 *   - complete: complete the execution
 *   - fail: fail the execution
 *   - wait: no-op (scheduler handles re-tick)
 *   - delegate: swap brain type, clear plan
 *   - revise_plan: update plan on record
 *
 * The brain NEVER executes. This module acts on decisions.
 */
export class DecisionModule {
  /**
   * Execute one decision tick.
   *
   * @param ctx - Dependency injection context
   * @param input - Decision tick input (record, brainType, stateView, invoker)
   * @returns The updated execution record, or null
   */
  async tick(
    ctx: TickContext,
    input: DecisionTickInput
  ): Promise<ExecutionRecord | null> {
    const { executionId, record, brainType, stateView, invoker } = input;

    runtimeLog("debug", `Decision: brain.decide() invoked for ${executionId.slice(0, 8)} (brain: ${brainType})`, {
      component: "DecisionModule",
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
          // Mark as ready for external execution
          await ctx.updateStep(executionId, matchStep.id, { status: "ready" });
          runtimeLog("info", `Decision: execute step "${decision.step.description.slice(0, 40)}"`, {
            component: "DecisionModule",
            brainType,
            stepId: matchStep.id,
          });
        } else {
          runtimeLog("warn", `Decision: execute_step but step not found: "${decision.step.description.slice(0, 40)}"`, {
            component: "DecisionModule",
            brainType,
          });
        }
        break;
      }

      case "complete": {
        await ctx.completeExecution(executionId, decision.result);
        runtimeLog("info", `Decision: complete (quality: ${decision.quality})`, {
          component: "DecisionModule",
          brainType,
          quality: decision.quality,
        });
        break;
      }

      case "fail": {
        await ctx.failExecution(executionId, decision.reason);
        runtimeLog("info", `Decision: fail — ${decision.reason.slice(0, 80)}`, {
          component: "DecisionModule",
          brainType,
          recovery: decision.recovery,
        });
        break;
      }

      case "wait": {
        runtimeLog("debug", `Decision: wait — ${decision.reason}`, {
          component: "DecisionModule",
          brainType,
          maxWaitMs: decision.maxWaitMs,
        });
        break;
      }

      case "delegate": {
        runtimeLog("info", `Decision: delegate to "${decision.brainType}" — ${decision.reason}`, {
          component: "DecisionModule",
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
          component: "DecisionModule",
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

    return ctx.store.get(executionId);
  }
}
