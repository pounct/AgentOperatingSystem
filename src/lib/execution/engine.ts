// ============================================================
// Phoenix v9.5 — Execution Engine (Pipeline Runner)
//
// The ExecutionEngine is now a THIN PIPELINE RUNNER.
// All brain-driven logic is delegated to ExecutionPhases
// via the ExecutionPipeline.
//
// Architecture:
//   ExecutionEngine
//     └─ ExecutionPipeline (phase orchestrator)
//          ├─ PlanningPhase (PLAN)
//          ├─ ReflectionPhase (REFLECT)
//          └─ DecisionPhase (DECIDE)
//
// brainTick() = pipeline.run(cycle)
// That's it. Nothing else.
//
// Golden Rules preserved:
//   Engine → Pipeline → Phases → BrainInvoker → Brain
//   NEVER: Engine → brain.decide() directly
//
// v10 test: Can you add DelegationPhase without modifying
// this file? YES → architecture is mature.
// ============================================================

import type {
  ExecutionRecord,
  ExecutionStepRecord,
  ExecutionQuery,
  ExecutionStats,
  ExecutionContext,
  ExecutionPolicy,
} from "@/lib/platform/types";
import { ExecutionStore } from "./store";
import { ExecutionPolicyEnforcer } from "./policies";
import type { PolicyViolation } from "./policies";
import { createExecutionContext } from "./context";
import { runtimeLog } from "@/lib/runtime-supervisor";
import type { JournalEntryType } from "./executionJournal";

// v9.5 — Pipeline architecture
import { ExecutionPipeline } from "./pipeline";
import type { PhaseContext } from "./pipeline";
import { ExecutionCycle } from "./cycle";
import { PlanningPhase } from "./phases/planningPhase";
import { ReflectionPhase } from "./phases/reflectionPhase";
import { DecisionPhase } from "./phases/decisionPhase";

// v9.5 — Engine Bridge (shared infrastructure)
import {
  beat,
  stopBeat,
  journal,
  consumeBudgetTokens,
  consumeBudgetSteps,
  emitEvent,
} from "./engineBridge";

// Brain types
import type {
  BrainPlan,
  BrainReflection,
  ExecutionStateView,
} from "@/lib/contracts";
import type { BrainInvokerStats } from "./brainInvoker";

// ── Engine Configuration ────────────────────────────────────

type ExecutionStrategy = "sequential" | "parallel" | "dag" | "adaptive";

interface CreateExecutionParams {
  sessionId: string;
  goal: string;
  strategy?: ExecutionStrategy;
  totalSteps?: number;
  policy?: Partial<ExecutionPolicy>;
}

const ENGINE_KEY = "__phoenixExecutionEngine";

// ── Execution Engine ────────────────────────────────────────

/**
 * ExecutionEngine — thin pipeline runner.
 *
 * v9.5: The engine's brainTick() is now just:
 *   pipeline.run(cycle)
 *
 * All execution phase logic lives in phases/.
 * Adding new behavior = registering a new phase.
 * This file should NEVER grow beyond lifecycle + step management.
 */
export class ExecutionEngine {
  private store: ExecutionStore;
  private policyEnforcer: ExecutionPolicyEnforcer;
  private pipeline: ExecutionPipeline;

  constructor(store?: ExecutionStore) {
    this.store = store ?? new ExecutionStore();
    this.policyEnforcer = new ExecutionPolicyEnforcer(this.store);

    // Build the pipeline with default phases (order matters!)
    this.pipeline = new ExecutionPipeline()
      .register(new PlanningPhase())
      .register(new ReflectionPhase())
      .register(new DecisionPhase());
  }

  /**
   * Get the execution pipeline (for registering new phases).
   *
   * v10: engine.getPipeline().register(new DelegationPhase())
   * → No engine modification needed.
   */
  getPipeline(): ExecutionPipeline {
    return this.pipeline;
  }

  // ══════════════════════════════════════════════════════════
  // PHASE CONTEXT (dependency injection for phases)
  // ══════════════════════════════════════════════════════════

  /**
   * Build PhaseContext — engine operations delegated to phases.
   * Phases never import the engine. They receive this.
   */
  private buildPhaseContext(): PhaseContext {
    return {
      store: this.store,
      addStep: (execId, step) => this.addStep(execId, step),
      updateStep: (execId, stepId, updates) => this.updateStep(execId, stepId, updates),
      startStep: (execId, stepId) => this.startStep(execId, stepId),
      completeExecution: (execId, result?) => this.completeExecution(execId, result),
      failExecution: (execId, error) => this.failExecution(execId, error),
      journal: (execId, type, data?, stepId?) =>
        journal(execId, type as JournalEntryType, data, stepId),
      emitEvent: (type, context, data?, durationMs?) =>
        emitEvent(type, context, data, durationMs),
      buildContext: (record, stepId?) => this.buildContext(record, stepId),
    };
  }

  // ══════════════════════════════════════════════════════════
  // LIFECYCLE
  // ══════════════════════════════════════════════════════════

  async createExecution(params: CreateExecutionParams): Promise<ExecutionRecord> {
    const now = Date.now();

    if (params.policy) {
      ExecutionPolicyEnforcer.validatePolicy(params.policy);
    }

    const record: ExecutionRecord = {
      id: crypto.randomUUID(),
      sessionId: params.sessionId,
      goal: params.goal,
      status: "CREATED",
      strategy: params.strategy ?? "adaptive",
      totalSteps: params.totalSteps ?? 0,
      currentStep: 0,
      completedSteps: 0,
      tokensUsed: { input: 0, output: 0 },
      durationMs: 0,
      error: null,
      createdAt: now,
      startedAt: null,
      completedAt: null,
      steps: [],
      policy: params.policy,
    };

    this.store.create(record);

    const ctx = this.buildContext(record);
    runtimeLog("info", `Execution created: ${record.id.slice(0, 8)} — "${params.goal.slice(0, 60)}"`, {
      component: "ExecutionEngine",
      sessionId: record.sessionId,
    });
    await emitEvent("execution.created", ctx, {
      strategy: record.strategy,
      totalSteps: record.totalSteps,
    });
    journal(record.id, "execution.created", { strategy: record.strategy, totalSteps: record.totalSteps });

    return record;
  }

  async startExecution(executionId: string): Promise<ExecutionRecord | null> {
    const record = this.store.get(executionId);
    if (!record) {
      runtimeLog("warn", `Cannot start execution ${executionId.slice(0, 8)} — not found`, {
        component: "ExecutionEngine",
      });
      return null;
    }

    if (record.status !== "CREATED" && record.status !== "PAUSED") {
      runtimeLog("warn", `Cannot start execution ${executionId.slice(0, 8)} — invalid status: ${record.status}`, {
        component: "ExecutionEngine",
        sessionId: record.sessionId,
      });
      return null;
    }

    const now = Date.now();
    const isResuming = record.status === "PAUSED";
    const updated = this.store.update(executionId, {
      status: "EXECUTING",
      startedAt: record.startedAt ?? now,
    });

    if (updated) {
      const ctx = this.buildContext(updated);
      runtimeLog("info", `Execution ${isResuming ? "resumed" : "started"}: ${executionId.slice(0, 8)}`, {
        component: "ExecutionEngine",
        sessionId: updated.sessionId,
      });
      await emitEvent(
        isResuming ? "execution.resumed" : "execution.started",
        ctx,
        { goal: updated.goal }
      );
      beat(executionId);
      journal(executionId, isResuming ? "execution.resumed" : "execution.started", { goal: updated.goal });
    }

    return updated;
  }

  async completeExecution(executionId: string, result?: string): Promise<ExecutionRecord | null> {
    const record = this.store.get(executionId);
    if (!record) return null;

    if (record.status !== "EXECUTING" && record.status !== "REFLECTING") {
      runtimeLog("warn", `Cannot complete execution ${executionId.slice(0, 8)} — invalid status: ${record.status}`, {
        component: "ExecutionEngine",
        sessionId: record.sessionId,
      });
      return null;
    }

    const now = Date.now();
    const durationMs = record.startedAt ? now - record.startedAt : 0;

    const updated = this.store.update(executionId, {
      status: "COMPLETED",
      completedAt: now,
      durationMs,
    });

    if (updated) {
      const ctx = this.buildContext(updated);
      runtimeLog("info", `Execution completed: ${executionId.slice(0, 8)} (${durationMs}ms, ${updated.completedSteps}/${updated.totalSteps} steps)`, {
        component: "ExecutionEngine",
        sessionId: updated.sessionId,
      });
      stopBeat(executionId);
      journal(executionId, "execution.completed", { result: result ?? "", durationMs, completedSteps: updated.completedSteps });
      await emitEvent("execution.completed", ctx, {
        result: result ?? "",
        durationMs,
        completedSteps: updated.completedSteps,
        totalSteps: updated.totalSteps,
        tokensUsed: updated.tokensUsed,
      }, durationMs);
    }

    return updated;
  }

  async failExecution(executionId: string, error: string): Promise<ExecutionRecord | null> {
    const record = this.store.get(executionId);
    if (!record) return null;

    if (record.status === "COMPLETED" || record.status === "FAILED" || record.status === "CANCELLED") {
      return null;
    }

    const now = Date.now();
    const durationMs = record.startedAt ? now - record.startedAt : 0;

    const updated = this.store.update(executionId, {
      status: "FAILED",
      error,
      completedAt: now,
      durationMs,
    });

    if (updated) {
      const ctx = this.buildContext(updated);
      runtimeLog("error", `Execution failed: ${executionId.slice(0, 8)} — ${error.slice(0, 100)}`, {
        component: "ExecutionEngine",
        sessionId: updated.sessionId,
      });
      stopBeat(executionId);
      journal(executionId, "execution.failed", { error, durationMs });
      await emitEvent("execution.failed", ctx, {
        error,
        durationMs,
        completedSteps: updated.completedSteps,
      }, durationMs);
    }

    return updated;
  }

  async cancelExecution(executionId: string): Promise<ExecutionRecord | null> {
    const record = this.store.get(executionId);
    if (!record) return null;

    if (record.status === "COMPLETED" || record.status === "FAILED" || record.status === "CANCELLED") {
      return null;
    }

    const now = Date.now();
    const durationMs = record.startedAt ? now - record.startedAt : 0;

    const updated = this.store.update(executionId, {
      status: "CANCELLED",
      completedAt: now,
      durationMs,
    });

    if (updated) {
      const ctx = this.buildContext(updated);
      runtimeLog("info", `Execution cancelled: ${executionId.slice(0, 8)}`, {
        component: "ExecutionEngine",
        sessionId: updated.sessionId,
      });
      stopBeat(executionId);
      journal(executionId, "execution.cancelled", { durationMs });
      await emitEvent("execution.cancelled", ctx, { durationMs }, durationMs);
    }

    return updated;
  }

  async pauseExecution(executionId: string): Promise<ExecutionRecord | null> {
    const record = this.store.get(executionId);
    if (!record) return null;

    if (record.status !== "EXECUTING") {
      runtimeLog("warn", `Cannot pause execution ${executionId.slice(0, 8)} — invalid status: ${record.status}`, {
        component: "ExecutionEngine",
        sessionId: record.sessionId,
      });
      return null;
    }

    const updated = this.store.update(executionId, { status: "PAUSED" });

    if (updated) {
      const ctx = this.buildContext(updated);
      runtimeLog("info", `Execution paused: ${executionId.slice(0, 8)}`, {
        component: "ExecutionEngine",
        sessionId: updated.sessionId,
      });
      stopBeat(executionId);
      journal(executionId, "execution.paused", { completedSteps: updated.completedSteps });
      await emitEvent("execution.paused", ctx, {
        completedSteps: updated.completedSteps,
        totalSteps: updated.totalSteps,
      });
    }

    return updated;
  }

  // ══════════════════════════════════════════════════════════
  // STEP MANAGEMENT
  // ══════════════════════════════════════════════════════════

  async addStep(
    executionId: string,
    step: Omit<ExecutionStepRecord, "id">
  ): ExecutionStepRecord | null {
    const record = this.store.get(executionId);
    if (!record) return null;

    const now = Date.now();
    const stepRecord: ExecutionStepRecord = {
      ...step,
      id: crypto.randomUUID(),
      durationMs: 0,
      tokensUsed: { input: 0, output: 0 },
      toolCalls: step.toolCalls ?? 0,
      reflections: step.reflections ?? 0,
      startedAt: null,
      completedAt: null,
      error: null,
    };

    const updatedSteps = [...record.steps, stepRecord];
    this.store.update(executionId, {
      steps: updatedSteps,
      totalSteps: updatedSteps.length,
    });

    const ctx = this.buildContext(record, stepRecord.id);
    runtimeLog("debug", `Step added: ${stepRecord.id.slice(0, 8)} [${stepRecord.description.slice(0, 40)}]`, {
      component: "ExecutionEngine",
      sessionId: record.sessionId,
      stepId: stepRecord.id,
    });
    journal(executionId, "step.added", { stepIndex: stepRecord.index, description: stepRecord.description }, stepRecord.id);
    await emitEvent("state.changed", ctx, {
      action: "step_added",
      stepIndex: stepRecord.index,
    });

    return stepRecord;
  }

  async updateStep(
    executionId: string,
    stepId: string,
    updates: Partial<ExecutionStepRecord>
  ): ExecutionStepRecord | null {
    const record = this.store.get(executionId);
    if (!record) return null;

    const stepIndex = record.steps.findIndex((s) => s.id === stepId);
    if (stepIndex === -1) return null;

    const updatedStep: ExecutionStepRecord = {
      ...record.steps[stepIndex],
      ...updates,
      id: record.steps[stepIndex].id,
    };

    const updatedSteps = [...record.steps];
    updatedSteps[stepIndex] = updatedStep;
    this.store.update(executionId, { steps: updatedSteps });

    return updatedStep;
  }

  async startStep(
    executionId: string,
    stepId: string
  ): Promise<ExecutionRecord | null> {
    const record = this.store.get(executionId);
    if (!record) return null;

    if (record.status !== "EXECUTING") return null;

    const violation = this.policyEnforcer.check(executionId);
    if (violation) {
      await this.handlePolicyViolation(executionId, violation, record);
      return this.store.get(executionId);
    }

    const stepIndex = record.steps.findIndex((s) => s.id === stepId);
    if (stepIndex === -1) return null;

    const now = Date.now();
    const updatedStep: ExecutionStepRecord = {
      ...record.steps[stepIndex],
      status: "running",
      startedAt: now,
    };

    const updatedSteps = [...record.steps];
    updatedSteps[stepIndex] = updatedStep;

    const updated = this.store.update(executionId, {
      steps: updatedSteps,
      currentStep: stepIndex + 1,
    });

    if (updated) {
      const ctx = this.buildContext(updated, stepId);
      runtimeLog("debug", `Step started: ${stepId.slice(0, 8)} (${stepIndex + 1}/${updated.totalSteps})`, {
        component: "ExecutionEngine",
        sessionId: updated.sessionId,
        stepId,
      });
      beat(executionId);
      journal(executionId, "step.started", { stepIndex, description: updatedStep.description }, stepId);
      await emitEvent("step.started", ctx, {
        stepIndex,
        stepDescription: updatedStep.description,
      });
    }

    return updated;
  }

  async completeStep(
    executionId: string,
    stepId: string,
    output: string,
    tokensUsed?: { input: number; output: number }
  ): Promise<ExecutionRecord | null> {
    const record = this.store.get(executionId);
    if (!record) return null;

    const stepIndex = record.steps.findIndex((s) => s.id === stepId);
    if (stepIndex === -1) return null;

    const step = record.steps[stepIndex];
    const now = Date.now();
    const stepDuration = step.startedAt ? now - step.startedAt : 0;

    const updatedStep: ExecutionStepRecord = {
      ...step,
      status: "completed",
      output,
      durationMs: stepDuration,
      tokensUsed: tokensUsed ?? { input: 0, output: 0 },
      completedAt: now,
    };

    const updatedSteps = [...record.steps];
    updatedSteps[stepIndex] = updatedStep;

    const newCompletedSteps = record.completedSteps + 1;
    const newTokens = {
      input: record.tokensUsed.input + (tokensUsed?.input ?? 0),
      output: record.tokensUsed.output + (tokensUsed?.output ?? 0),
    };

    const updated = this.store.update(executionId, {
      steps: updatedSteps,
      completedSteps: newCompletedSteps,
      tokensUsed: newTokens,
    });

    if (updated) {
      const ctx = this.buildContext(updated, stepId);
      runtimeLog("debug", `Step completed: ${stepId.slice(0, 8)} (${stepDuration}ms, ${newCompletedSteps}/${updated.totalSteps})`, {
        component: "ExecutionEngine",
        sessionId: updated.sessionId,
        stepId,
      });
      beat(executionId);
      journal(executionId, "step.completed", { stepIndex, stepDuration, outputLength: output.length }, stepId);
      if (tokensUsed) {
        await consumeBudgetTokens(executionId, tokensUsed.input, tokensUsed.output);
      }
      await consumeBudgetSteps(executionId);
      await emitEvent("step.completed", ctx, {
        stepIndex,
        stepDuration,
        outputLength: output.length,
        tokensUsed: tokensUsed ?? { input: 0, output: 0 },
      }, stepDuration);

      const violation = this.policyEnforcer.check(executionId);
      if (violation) {
        await this.handlePolicyViolation(executionId, violation, updated);
        return this.store.get(executionId);
      }
    }

    return updated;
  }

  async failStep(
    executionId: string,
    stepId: string,
    error: string
  ): Promise<ExecutionRecord | null> {
    const record = this.store.get(executionId);
    if (!record) return null;

    const stepIndex = record.steps.findIndex((s) => s.id === stepId);
    if (stepIndex === -1) return null;

    const step = record.steps[stepIndex];
    const now = Date.now();
    const stepDuration = step.startedAt ? now - step.startedAt : 0;

    const updatedStep: ExecutionStepRecord = {
      ...step,
      status: "failed",
      error,
      durationMs: stepDuration,
      completedAt: now,
    };

    const updatedSteps = [...record.steps];
    updatedSteps[stepIndex] = updatedStep;

    const updated = this.store.update(executionId, {
      steps: updatedSteps,
      completedSteps: record.completedSteps,
    });

    if (updated) {
      const ctx = this.buildContext(updated, stepId);
      runtimeLog("warn", `Step failed: ${stepId.slice(0, 8)} — ${error.slice(0, 80)}`, {
        component: "ExecutionEngine",
        sessionId: updated.sessionId,
        stepId,
      });
      beat(executionId);
      journal(executionId, "step.failed", { stepIndex, stepDuration, error }, stepId);
      await emitEvent("step.failed", ctx, {
        stepIndex,
        stepDuration,
        error,
      }, stepDuration);
    }

    return updated;
  }

  // ══════════════════════════════════════════════════════════
  // QUERIES
  // ══════════════════════════════════════════════════════════

  getExecution(id: string): ExecutionRecord | undefined {
    return this.store.get(id);
  }

  queryExecutions(filters?: ExecutionQuery): ExecutionRecord[] {
    return this.store.query(filters);
  }

  getStats(): ExecutionStats {
    return this.store.getStats();
  }

  getStore(): ExecutionStore {
    return this.store;
  }

  getStatus(): {
    runningCount: number;
    storeSize: number;
    stats: ExecutionStats;
  } {
    return {
      runningCount: this.store.countByStatus("EXECUTING"),
      storeSize: this.store.count(),
      stats: this.store.getStats(),
    };
  }

  // ══════════════════════════════════════════════════════════
  // BRAIN-AWARE EXECUTION (PIPELINE RUNNER)
  // ══════════════════════════════════════════════════════════
  //
  // brainTick() = pipeline.run(cycle)
  //
  // That's it. Nothing else.
  // All phase logic lives in phases/.
  // New features = new phases.
  // NEVER modify this method for new behavior.
  // ══════════════════════════════════════════════════════════

  async createBrainExecution(params: CreateExecutionParams & {
    brainType: string;
  }): Promise<ExecutionRecord> {
    const record = await this.createExecution(params);
    this.store.update(record.id, {
      brainType: params.brainType,
      strategy: "adaptive",
    });
    return this.store.get(record.id)!;
  }

  /**
   * Brain Tick — create cycle and run pipeline.
   *
   * v9.5: This is the thinnest it can be.
   *   1. Get execution record
   *   2. Create ExecutionCycle
   *   3. Build stateView + invoker
   *   4. pipeline.run(cycle)
   *
   * @param executionId - The execution to tick
   * @returns The updated execution record, or null
   */
  async brainTick(executionId: string): Promise<ExecutionRecord | null> {
    const record = this.store.get(executionId);
    if (!record) return null;

    // Terminal states — skip pipeline
    if (record.status === "COMPLETED" || record.status === "FAILED" || record.status === "CANCELLED") {
      return record;
    }

    // Lazy-load BrainInvoker
    const { getBrainInvoker } = await import("./brainInvoker");
    const invoker = getBrainInvoker();
    const brainType = record.brainType ?? "default";

    // Create the cycle
    const plan = (record.brainPlan as BrainPlan | null) ?? null;
    const reflections = this.getExecutionReflections(executionId);
    const stateView = invoker.buildStateView(record, brainType, plan, reflections);

    const cycle = new ExecutionCycle(executionId, record, brainType, reflections);
    cycle.invoker = invoker;
    cycle.stateView = stateView;
    cycle.plan = plan;

    // Run the pipeline
    const ctx = this.buildPhaseContext();
    return await this.pipeline.run(cycle, ctx);
  }

  getReadyStep(executionId: string): ExecutionStepRecord | null {
    const record = this.store.get(executionId);
    if (!record) return null;
    return record.steps.find((s) => s.status === "ready") ?? null;
  }

  async brainCompleteStep(
    executionId: string,
    stepId: string,
    output: string,
    tokensUsed?: { input: number; output: number }
  ): Promise<ExecutionRecord | null> {
    return await this.completeStep(executionId, stepId, output, tokensUsed);
  }

  async brainFailStep(
    executionId: string,
    stepId: string,
    error: string
  ): Promise<ExecutionRecord | null> {
    return await this.failStep(executionId, stepId, error);
  }

  getBrainInvokerStats(): BrainInvokerStats | null {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { getBrainInvoker } = require("./brainInvoker") as { getBrainInvoker: () => { getStats: () => BrainInvokerStats } };
      return getBrainInvoker().getStats();
    } catch {
      return null;
    }
  }

  // ══════════════════════════════════════════════════════════
  // POLICY ENFORCEMENT
  // ══════════════════════════════════════════════════════════

  getPolicyEnforcer(): ExecutionPolicyEnforcer {
    return this.policyEnforcer;
  }

  // ══════════════════════════════════════════════════════════
  // INTERNAL HELPERS
  // ══════════════════════════════════════════════════════════

  private buildContext(record: ExecutionRecord, stepId?: string): ExecutionContext {
    return createExecutionContext({
      executionId: record.id,
      sessionId: record.sessionId,
      stepId,
    });
  }

  private getExecutionReflections(_executionId: string): BrainReflection[] {
    return [];
  }

  private async handlePolicyViolation(
    executionId: string,
    violation: PolicyViolation,
    record: ExecutionRecord
  ): Promise<void> {
    const errorMessage = violation.toString();
    const now = Date.now();
    const durationMs = record.startedAt ? now - record.startedAt : 0;

    runtimeLog("error", `Policy violation detected: ${errorMessage}`, {
      component: "ExecutionEngine",
      sessionId: record.sessionId,
    });

    this.store.update(executionId, {
      status: "FAILED",
      error: errorMessage,
      completedAt: now,
      durationMs,
      policyViolation: {
        policy: violation.policy,
        limit: violation.limit,
        actual: violation.actual,
        timestamp: violation.timestamp,
      },
    });

    stopBeat(executionId);
    journal(executionId, "policy.violation", {
      policy: violation.policy,
      limit: violation.limit,
      actual: violation.actual,
    });

    const ctx = this.buildContext(record);
    await emitEvent("execution.failed", ctx, {
      error: errorMessage,
      reason: "POLICY_VIOLATION",
      policy: violation.policy,
      limit: violation.limit,
      actual: violation.actual,
      durationMs,
      completedSteps: record.completedSteps,
    }, durationMs);

    await emitEvent("state.changed", ctx, {
      action: "policy_violation",
      violation: {
        policy: violation.policy,
        limit: violation.limit,
        actual: violation.actual,
      },
    });
  }
}

// ── Singleton Management ───────────────────────────────────

export function initExecutionEngine(): ExecutionEngine {
  const g = globalThis as unknown as Record<string, unknown>;
  if (!g[ENGINE_KEY]) {
    g[ENGINE_KEY] = new ExecutionEngine();
    runtimeLog("info", "Phoenix Execution Engine initialized (v9.5 pipeline)", {
      component: "ExecutionEngine",
    });
  }
  return g[ENGINE_KEY] as ExecutionEngine;
}

export function getExecutionEngine(): ExecutionEngine {
  const g = globalThis as unknown as Record<string, unknown>;
  if (!g[ENGINE_KEY]) {
    return initExecutionEngine();
  }
  return g[ENGINE_KEY] as ExecutionEngine;
}
