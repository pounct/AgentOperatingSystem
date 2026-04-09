// ============================================================
// Phoenix v9.5 — Reflection Module
//
// Stateless service handling the REFLECT phase of brain-driven
// execution. Invokes brain.reflect() on completed/failed steps
// and applies the engine's action decision.
//
// Responsibility: ONE — reflection invocation + action routing.
//
// Golden Rules enforced:
//   #1: Brain produces reflection → Module decides action
//   #3: Brain ASSESSES quality → Module does retry/replan/abort
//
// CRITICAL: Brain.reflect() NEVER retries. It only produces
// a BrainReflection with quality/issues/action suggestion.
// THIS module decides what to actually do.
// ============================================================

import type { ExecutionRecord } from "@/lib/platform/types";
import { runtimeLog } from "@/lib/runtime-supervisor";
import type {
  TickContext,
  ReflectionTickInput,
} from "./types";

/**
 * ReflectionModule — handles the REFLECT phase.
 *
 * On tick:
 *   1. Invokes brain.reflect() via BrainInvoker
 *   2. Increments the step's reflection counter
 *   3. Journals the reflection
 *   4. Applies the engine's action decision
 *
 * Reflection actions handled (by EXECUTION, not brain):
 *   - continue: proceed to next decision tick
 *   - retry: reset step to "ready" for re-execution
 *   - alternative: reset step to "ready" with different approach
 *   - revise_plan: clear plan → next tick re-plans
 *   - abort: fail the execution
 *
 * Secret Rule in action:
 *   Brain says "retry would be good" (action: "retry").
 *   Execution decides WHETHER to retry (could ignore brain).
 *   Currently we trust the brain's suggestion, but the
 *   architecture allows the module to override.
 */
export class ReflectionModule {
  /**
   * Execute one reflection tick.
   *
   * @param ctx - Dependency injection context
   * @param input - Reflection tick input (record, brainType, stateView, step, invoker)
   * @returns The updated execution record, or null
   */
  async tick(
    ctx: TickContext,
    input: ReflectionTickInput
  ): Promise<ExecutionRecord | null> {
    const { executionId, record, brainType, stateView, step, invoker } = input;

    runtimeLog("debug", `Reflection: brain.reflect() invoked for ${executionId.slice(0, 8)} step ${step.id.slice(0, 8)} (brain: ${brainType})`, {
      component: "ReflectionModule",
      brainType,
      stepId: step.id,
      stepStatus: step.status,
    });

    // Invoke brain.reflect() through BrainInvoker (Golden Rule #1)
    const reflectResult = await invoker.invokeReflect(executionId, brainType, stateView, step);
    const reflection = reflectResult.reflection;

    // Increment reflection counter on the step
    await ctx.updateStep(executionId, step.id, {
      reflections: (step.reflections ?? 0) + 1,
    });

    ctx.journal(executionId, "brain.reflected", {
      stepId: step.id,
      quality: reflection.quality,
      assessment: reflection.assessment,
      suggestedAction: reflection.action,
      issues: reflection.issues,
      brainTimeMs: reflectResult.durationMs,
    }, step.id);

    // EXECUTION decides what to do based on reflection (NOT brain)
    // Golden Rule #3 in action: brain assesses, execution acts
    switch (reflection.action) {
      case "continue": {
        runtimeLog("debug", `Reflection: continue (quality: ${reflection.quality})`, {
          component: "ReflectionModule",
          stepId: step.id,
        });
        break;
      }

      case "retry": {
        runtimeLog("info", `Reflection: retry step ${step.id.slice(0, 8)} (quality: ${reflection.quality})`, {
          component: "ReflectionModule",
          stepId: step.id,
          quality: reflection.quality,
          suggestedFix: reflection.suggestedFix,
        });
        // Reset step for re-execution
        await ctx.updateStep(executionId, step.id, {
          status: "ready",
          error: null,
          startedAt: null,
          completedAt: null,
        });
        break;
      }

      case "alternative": {
        runtimeLog("info", `Reflection: try alternative for step ${step.id.slice(0, 8)}`, {
          component: "ReflectionModule",
          stepId: step.id,
        });
        // Reset step for re-execution with different approach
        await ctx.updateStep(executionId, step.id, {
          status: "ready",
          error: null,
          startedAt: null,
          completedAt: null,
        });
        break;
      }

      case "revise_plan": {
        runtimeLog("info", `Reflection: revise plan (quality: ${reflection.quality}, issues: ${reflection.issues.join(", ")})`, {
          component: "ReflectionModule",
          stepId: step.id,
        });
        // Clear plan → next brainTick will re-invoke brain.plan()
        ctx.store.update(executionId, { brainPlan: null });
        break;
      }

      case "abort": {
        runtimeLog("info", `Reflection: abort execution (quality: ${reflection.quality}, issues: ${reflection.issues.join(", ")})`, {
          component: "ReflectionModule",
          stepId: step.id,
        });
        await ctx.failExecution(
          executionId,
          `Aborted after reflection: quality ${reflection.quality}, issues: ${reflection.issues.join(", ")}`
        );
        break;
      }
    }

    return ctx.store.get(executionId);
  }
}
