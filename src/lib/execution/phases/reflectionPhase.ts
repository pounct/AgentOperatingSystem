// ============================================================
// Phoenix v9.8 — Reflection Phase
//
// Pipeline phase handling the REFLECT phase of execution.
// Invokes brain.reflect() on completed/failed steps and
// applies the engine's action decision.
//
// Phase contract:
//   - Returns { handled: true } when reflection is applied
//   - Returns { handled: false } when no reflection needed
//
// CRITICAL: Brain.reflect() NEVER retries. It only produces
// a BrainReflection. THIS phase decides what to do.
// ============================================================

import type { ExecutionRecord } from "@/lib/platform/types";
import { runtimeLog } from "@/lib/runtime-supervisor";
import type { ExecutionCycle } from "../cycle";
import type { PhaseContext, PhaseResult } from "../pipeline";

/**
 * ReflectionPhase — reflects on the last step if needed.
 *
 * Runs after planning in the pipeline. If the last step
 * has not been reflected on yet, this phase invokes
 * brain.reflect() and applies the action decision.
 *
 * Reflection actions (decided by EXECUTION, not brain):
 *   - continue: proceed to next phase (decision)
 *   - retry: reset step to "ready"
 *   - alternative: reset step to "ready"
 *   - revise_plan: clear plan → next tick re-plans
 *   - abort: fail the execution
 */
export class ReflectionPhase {
  readonly name = "reflection" as const;
  readonly order = 200 as const;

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

    // Check if last step needs reflection
    const lastStep = record.steps[record.steps.length - 1];
    if (!lastStep) return { handled: false };

    if (lastStep.status !== "completed" && lastStep.status !== "failed") {
      return { handled: false };
    }

    // Already reflected → skip, let decision phase handle
    const wasReflected = (lastStep.reflections ?? 0) > 0;
    if (wasReflected) return { handled: false };

    // ── Invoke brain.reflect() ──
    runtimeLog("debug", `Reflection: brain.reflect() invoked for ${executionId.slice(0, 8)} step ${lastStep.id.slice(0, 8)} (brain: ${brainType})`, {
      component: "ReflectionPhase",
      brainType,
      stepId: lastStep.id,
      stepStatus: lastStep.status,
    });

    const reflectResult = await invoker.invokeReflect(executionId, brainType, stateView, lastStep);
    const reflection = reflectResult.reflection;

    // Increment reflection counter on the step
    await ctx.updateStep(executionId, lastStep.id, {
      reflections: (lastStep.reflections ?? 0) + 1,
    });

    ctx.journal(executionId, "brain.reflected", {
      stepId: lastStep.id,
      quality: reflection.quality,
      assessment: reflection.assessment,
      suggestedAction: reflection.action,
      issues: reflection.issues,
      brainTimeMs: reflectResult.durationMs,
    }, lastStep.id);

    // EXECUTION decides what to do based on reflection (NOT brain)
    switch (reflection.action) {
      case "continue": {
        runtimeLog("debug", `Reflection: continue (quality: ${reflection.quality})`, {
          component: "ReflectionPhase",
          stepId: lastStep.id,
        });
        // Continue → pipeline proceeds to next phase (handled: false)
        return { handled: false };
      }

      case "retry": {
        runtimeLog("info", `Reflection: retry step ${lastStep.id.slice(0, 8)} (quality: ${reflection.quality})`, {
          component: "ReflectionPhase",
          stepId: lastStep.id,
          quality: reflection.quality,
          suggestedFix: reflection.suggestedFix,
        });
        await ctx.updateStep(executionId, lastStep.id, {
          status: "ready",
          error: null,
          startedAt: null,
          completedAt: null,
        });
        cycle.record = ctx.store.get(executionId)!;
        return { handled: true, record: cycle.record, next: "stop" };
      }

      case "alternative": {
        runtimeLog("info", `Reflection: try alternative for step ${lastStep.id.slice(0, 8)}`, {
          component: "ReflectionPhase",
          stepId: lastStep.id,
        });
        await ctx.updateStep(executionId, lastStep.id, {
          status: "ready",
          error: null,
          startedAt: null,
          completedAt: null,
        });
        cycle.record = ctx.store.get(executionId)!;
        return { handled: true, record: cycle.record, next: "stop" };
      }

      case "revise_plan": {
        runtimeLog("info", `Reflection: revise plan (quality: ${reflection.quality}, issues: ${reflection.issues.join(", ")})`, {
          component: "ReflectionPhase",
          stepId: lastStep.id,
        });
        ctx.store.update(executionId, { brainPlan: null });
        cycle.record = ctx.store.get(executionId)!;
        cycle.plan = null; // Clear cached plan
        return { handled: true, record: cycle.record, next: "stop" };
      }

      case "abort": {
        runtimeLog("info", `Reflection: abort execution (quality: ${reflection.quality}, issues: ${reflection.issues.join(", ")})`, {
          component: "ReflectionPhase",
          stepId: lastStep.id,
        });
        await ctx.failExecution(
          executionId,
          `Aborted after reflection: quality ${reflection.quality}, issues: ${reflection.issues.join(", ")}`
        );
        cycle.record = ctx.store.get(executionId)!;
        return { handled: true, record: cycle.record, next: "stop" };
      }
    }
  }
}
