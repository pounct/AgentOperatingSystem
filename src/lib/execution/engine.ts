// ============================================================
// Phoenix v9 Execution Engine — Brain-Aware Execution
//
// Orchestrates execution lifecycle with state transitions,
// step management, telemetry integration, and BRAIN-DRIVEN
// decision making.
//
// Key behaviors:
//  - Each state transition emits telemetry events (if available)
//  - Step management with status tracking, timing, and tokens
//  - Structured logging via runtimeLog
//  - Singleton via globalThis for application-wide access
//
// v8.5 Safety Layer integration:
//  - ExecutionBudget: consume() on every step/token operation
//  - ExecutionMonitor: heartbeat update on every transition
//  - ExecutionJournal: append() on every state change
//
// v9 Brain Layer integration:
//  - ExecutionEngine → BrainInvoker → BrainRegistry → AgentBrain
//  - NEVER: ExecutionEngine → brain.decide() (direct coupling)
//  - BrainInvoker provides: timeout, metrics, fallback, tracing
//  - brainTick() is the core brain-aware execution loop
//
// Telemetry integration is graceful: if the telemetry module
// is not yet initialized, events are silently skipped.
// ============================================================

import type {
  ExecutionRecord,
  ExecutionStepRecord,
  ExecutionQuery,
  ExecutionStats,
  ExecutionContext,
  ExecutionPolicy,
  PlatformEvent,
  PlatformEventType,
} from "@/lib/platform/types";
import { ExecutionStore } from "./store";
import { ExecutionPolicyEnforcer } from "./policies";
import type { PolicyViolation } from "./policies";
import { createExecutionContext } from "./context";
import { runtimeLog } from "@/lib/runtime-supervisor";
import type { JournalEntryType } from "./executionJournal";
import type {
  Goal,
  BrainPlan,
  BrainDecision,
  BrainReflection,
  ExecutionStateView,
} from "@/lib/contracts";
import type { BrainInvokerStats } from "./brainInvoker";

// ── Telemetry Bridge ────────────────────────────────────────
// Lazy-loaded, cached reference to the telemetry event bus.
// Uses dynamic import so the engine works even when telemetry
// has not been initialized yet.

type TelemetryEmitFn = (event: PlatformEvent) => void;

let _telemetryEmit: TelemetryEmitFn | null = null;
let _telemetryAttempted = false;

/**
 * Attempt to load the telemetry emit function (once).
 * Subsequent calls return the cached result immediately.
 */
async function loadTelemetry(): Promise<TelemetryEmitFn | null> {
  if (_telemetryAttempted) return _telemetryEmit;
  _telemetryAttempted = true;

  try {
    const mod = await import("@/lib/telemetry");
    if (mod && typeof mod.emitEvent === "function") {
      _telemetryEmit = mod.emitEvent as TelemetryEmitFn;
    }
  } catch {
    // Telemetry module not yet available — that's OK
    runtimeLog("debug", "Telemetry module not available — events will be skipped", {
      component: "ExecutionEngine",
    });
  }

  return _telemetryEmit;
}

/**
 * Emit a telemetry event if the telemetry bus is available.
 * Failures are silently caught to never disrupt execution flow.
 */
async function emitEvent(
  type: PlatformEventType,
  context: ExecutionContext,
  data?: Record<string, unknown>,
  durationMs?: number
): Promise<void> {
  const emit = await loadTelemetry();
  if (!emit) return;

  try {
    const event: PlatformEvent = {
      id: crypto.randomUUID(),
      type,
      timestamp: Date.now(),
      context,
      data,
      durationMs,
    };
    emit(event);
  } catch {
    // Ignore emission errors — telemetry is best-effort
  }
}

// ── v8.5 Safety Layer Bridge ─────────────────────────────────
// Lazy-loaded references to v8.5 modules.
// All calls are fire-and-forget — failures never disrupt execution.

let _budgetModule: typeof import("./executionBudget") | null = null;
let _monitorModule: typeof import("./executionMonitor") | null = null;
let _journalModule: typeof import("./executionJournal") | null = null;
let _safetyAttempted = false;

async function loadSafetyLayer(): Promise<void> {
  if (_safetyAttempted) return;
  _safetyAttempted = true;
  try {
    const [budget, monitor, journal] = await Promise.all([
      import("./executionBudget"),
      import("./executionMonitor"),
      import("./executionJournal"),
    ]);
    _budgetModule = budget;
    _monitorModule = monitor;
    _journalModule = journal;
  } catch {
    // Safety layer not yet available — that's OK
    runtimeLog("debug", "Safety layer not available — budget/monitor/journal disabled", {
      component: "ExecutionEngine",
    });
  }
}

/** Fire-and-forget: update heartbeat for an execution */
function beat(executionId: string): void {
  void loadSafetyLayer().then(() => {
    _monitorModule?.getExecutionMonitor()?.updateHeartbeat(executionId);
  });
}

/** Fire-and-forget: remove heartbeat for a terminal execution */
function stopBeat(executionId: string): void {
  void loadSafetyLayer().then(() => {
    _monitorModule?.getExecutionMonitor()?.removeHeartbeat(executionId);
  });
}

/** Fire-and-forget: append a journal entry */
function journal(executionId: string, type: JournalEntryType, data?: Record<string, unknown>, stepId?: string): void {
  void loadSafetyLayer().then(() => {
    _journalModule?.getExecutionJournal()?.append(executionId, type, data, stepId);
  });
}

/** Fire-and-forget: consume tokens from budget, returns false if exhausted */
async function consumeBudgetTokens(executionId: string, input: number, output: number): Promise<boolean> {
  await loadSafetyLayer();
  const budget = _budgetModule?.getExecutionBudget();
  if (!budget) return true;
  const result = budget.consumeTokens(executionId, input, output);
  if (!result.success) {
    runtimeLog("error", `Budget exhausted: ${result.exhaustedBy} (execution: ${executionId.slice(0, 8)})`, {
      component: "ExecutionEngine",
    });
    journal(executionId, "budget.exhausted", { exhaustedBy: result.exhaustedBy, budget: result.budget });
  }
  return result.success;
}

/** Fire-and-forget: consume steps from budget */
async function consumeBudgetSteps(executionId: string, count: number = 1): Promise<boolean> {
  await loadSafetyLayer();
  const budget = _budgetModule?.getExecutionBudget();
  if (!budget) return true;
  const result = budget.consumeSteps(executionId, count);
  return result.success;
}

// ── Execution Engine ────────────────────────────────────────

/** Strategy types for execution planning */
type ExecutionStrategy = "sequential" | "parallel" | "dag" | "adaptive";

/** Parameters for creating a new execution */
interface CreateExecutionParams {
  sessionId: string;
  goal: string;
  strategy?: ExecutionStrategy;
  totalSteps?: number;
  /** Optional per-execution policy overrides (merged with defaults) */
  policy?: Partial<ExecutionPolicy>;
}

/** Global singleton key */
const ENGINE_KEY = "__phoenixExecutionEngine";

/**
 * The main ExecutionEngine — orchestrates execution lifecycle
 * with state transitions, step management, and telemetry.
 *
 * This is the central coordination point for all execution
 * operations. Every state transition emits a telemetry event,
 * every step lifecycle change is tracked, and all operations
 * are logged via the structured runtime logger.
 *
 * Access via singleton: `getExecutionEngine()`.
 */
export class ExecutionEngine {
  /** Internal execution record store */
  private store: ExecutionStore;

  /** Policy enforcer — checks execution limits at step boundaries */
  private policyEnforcer: ExecutionPolicyEnforcer;

  constructor(store?: ExecutionStore) {
    this.store = store ?? new ExecutionStore();
    this.policyEnforcer = new ExecutionPolicyEnforcer(this.store);
  }

  // ══════════════════════════════════════════════════════════
  // LIFECYCLE
  // ══════════════════════════════════════════════════════════

  /**
   * Create a new execution record in CREATED status.
   *
   * @param params - Execution creation parameters
   * @returns The newly created execution record
   */
  async createExecution(params: CreateExecutionParams): Promise<ExecutionRecord> {
    const now = Date.now();

    // Validate policy overrides if provided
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

  /**
   * Transition an execution from CREATED to EXECUTING.
   *
   * @param executionId - The execution ID to start
   * @returns The updated record, or null if not found
   */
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

  /**
   * Transition an execution to COMPLETED status.
   * Sets completedAt and computes final durationMs.
   *
   * @param executionId - The execution ID to complete
   * @param result - Optional result summary string
   * @returns The updated record, or null if not found
   */
  async completeExecution(
    executionId: string,
    result?: string
  ): Promise<ExecutionRecord | null> {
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

  /**
   * Transition an execution to FAILED status.
   *
   * @param executionId - The execution ID to fail
   * @param error - Error description string
   * @returns The updated record, or null if not found
   */
  async failExecution(
    executionId: string,
    error: string
  ): Promise<ExecutionRecord | null> {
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

  /**
   * Transition an execution to CANCELLED status.
   *
   * @param executionId - The execution ID to cancel
   * @returns The updated record, or null if not found
   */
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

  /**
   * Transition an execution to PAUSED status.
   *
   * @param executionId - The execution ID to pause
   * @returns The updated record, or null if not found
   */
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

  /**
   * Add a new step to an execution.
   * Auto-generates an ID if the step does not already have one.
   *
   * @param executionId - The parent execution ID
   * @param step - The step record (without the id field)
   * @returns The created step record, or null if execution not found
   */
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

  /**
   * Update fields on an existing step.
   *
   * @param executionId - The parent execution ID
   * @param stepId - The step ID to update
   * @param updates - Partial updates to merge into the step
   * @returns The updated step record, or null if not found
   */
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

  /**
   * Start a step — sets status to "running" and increments currentStep.
   *
   * @param executionId - The parent execution ID
   * @param stepId - The step ID to start
   * @returns The updated execution record, or null if not found
   */
  async startStep(
    executionId: string,
    stepId: string
  ): Promise<ExecutionRecord | null> {
    const record = this.store.get(executionId);
    if (!record) return null;

    if (record.status !== "EXECUTING") return null;

    // ── Policy check BEFORE allowing step to start ──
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

  /**
   * Complete a step — updates status, computes duration, increments counters.
   *
   * @param executionId - The parent execution ID
   * @param stepId - The step ID to complete
   * @param output - The step output string
   * @param tokensUsed - Optional token usage for this step
   * @returns The updated execution record, or null if not found
   */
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
      // v8.5: Consume from budget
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

      // ── Policy check AFTER updating tokens/steps ──
      const violation = this.policyEnforcer.check(executionId);
      if (violation) {
        await this.handlePolicyViolation(executionId, violation, updated);
        return this.store.get(executionId);
      }
    }

    return updated;
  }

  /**
   * Fail a step — sets status to "failed" with error message.
   *
   * @param executionId - The parent execution ID
   * @param stepId - The step ID to fail
   * @param error - Error description string
   * @returns The updated execution record, or null if not found
   */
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

  /**
   * Retrieve an execution record by ID.
   *
   * @param id - The execution ID
   * @returns The execution record, or undefined if not found
   */
  getExecution(id: string): ExecutionRecord | undefined {
    return this.store.get(id);
  }

  /**
   * Query execution records with optional filters.
   *
   * @param filters - Optional query filters
   * @returns Array of matching execution records
   */
  queryExecutions(filters?: ExecutionQuery): ExecutionRecord[] {
    return this.store.query(filters);
  }

  /**
   * Get aggregate execution statistics from the store.
   *
   * @returns Current execution statistics
   */
  getStats(): ExecutionStats {
    return this.store.getStats();
  }

  /**
   * Get the underlying execution record store.
   * Used by subsystems like ExecutionGC that need direct store access.
   *
   * @returns The ExecutionStore instance
   */
  getStore(): ExecutionStore {
    return this.store;
  }

  /**
   * Get the current engine status including running count and store size.
   *
   * @returns Engine status snapshot
   */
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
  // v9 BRAIN-AWARE EXECUTION
  // ══════════════════════════════════════════════════════════
  //
  // Architecture (Golden Rules):
  //   ExecutionEngine → BrainInvoker → BrainRegistry → AgentBrain
  //   NEVER: ExecutionEngine → brain.decide() directly
  //
  // brainTick() flow:
  //   1. Build readonly state view from ExecutionRecord
  //   2. If no plan → invoke brain.plan() → store plan + create steps
  //   3. If plan exists → invoke brain.decide() → apply decision
  //   4. On step complete/fail → invoke brain.reflect()
  //   5. Execution applies the brain's decisions (NOT the brain)
  //
  // ══════════════════════════════════════════════════════════

  /**
   * Create a brain-aware execution record.
   *
   * Like createExecution() but includes brainType and brainPlan fields.
   * The brain type determines which brain handles this execution.
   *
   * @param params - Execution creation parameters with brain type
   * @returns The newly created execution record
   */
  async createBrainExecution(params: CreateExecutionParams & {
    brainType: string;
  }): Promise<ExecutionRecord> {
    const record = await this.createExecution(params);
    // Store brain type on the execution record
    this.store.update(record.id, {
      brainType: params.brainType,
      strategy: "adaptive", // Brain-aware executions always use adaptive strategy
    });
    return this.store.get(record.id)!;
  }

  /**
   * Brain Tick — one cycle of the brain-aware execution loop.
   *
   * This is the CORE method for brain-driven execution.
  * It:
  *   1. Gets the execution record
  *   2. Builds a read-only state view (Golden Rule #2)
  *   3. Invokes the brain via BrainInvoker (Golden Rule #1)
  *   4. Applies the brain's decision to execution state
  *
  * The brain NEVER executes anything — it only produces decisions.
  * The ExecutionEngine acts on those decisions (Golden Rule #3).
  *
   * @param executionId - The execution to tick
   * @returns The updated execution record, or null if not found/terminal
   */
  async brainTick(executionId: string): Promise<ExecutionRecord | null> {
    const record = this.store.get(executionId);
    if (!record) return null;

    // Terminal states — nothing to do
    if (record.status === "COMPLETED" || record.status === "FAILED" || record.status === "CANCELLED") {
      return record;
    }

    // Lazy-load BrainInvoker
    const { getBrainInvoker } = await import("./brainInvoker");
    const invoker = getBrainInvoker();
    const brainType = record.brainType ?? "default";

    // 1. Build read-only state view (Golden Rule #2)
    const plan = (record.brainPlan as BrainPlan | null) ?? null;
    const reflections = this.getExecutionReflections(executionId);
    const stateView = invoker.buildStateView(record, brainType, plan, reflections);

    // 2. Phase determination
    if (!plan || plan.steps.length === 0) {
      // No plan yet → invoke brain.plan()
      return await this.brainPlan(executionId, record, brainType, stateView, invoker);
    }

    // 3. Check if there's a running step — wait for it
    const runningStep = record.steps.find((s) => s.status === "running");
    if (runningStep) {
      // Step is still running — nothing to decide
      // The caller (scheduler/API) is responsible for executing the step
      return record;
    }

    // 4. Check if the last completed/failed step needs reflection
    const lastStep = record.steps[record.steps.length - 1];
    if (lastStep && (lastStep.status === "completed" || lastStep.status === "failed")) {
      const wasReflected = (lastStep.reflections ?? 0) > 0;
      if (!wasReflected) {
        // Reflect on the last step before deciding next
        return await this.brainReflect(executionId, record, brainType, stateView, lastStep, invoker);
      }
    }

    // 5. Invoke brain.decide() to get the next action
    return await this.brainDecide(executionId, record, brainType, stateView, invoker);
  }

  /**
   * Get the current step that needs to be executed.
   *
   * After brainTick() returns a decision with type="execute_step",
   * call this to get the step ready for external execution.
   *
   * The step is already in the execution record but marked as "ready".
   * The caller is responsible for actually executing it (LLM call, tool call).
   *
   * @param executionId - The execution ID
   * @returns The step to execute, or null if no step is ready
   */
  getReadyStep(executionId: string): ExecutionStepRecord | null {
    const record = this.store.get(executionId);
    if (!record) return null;
    return record.steps.find((s) => s.status === "ready") ?? null;
  }

  /**
   * Complete a brain-aware step and trigger reflection.
   *
   * After external execution completes, call this to:
   *   1. Mark the step as completed (with output/tokens)
   *   2. Increment the reflection counter
   *   3. The next brainTick() will invoke brain.reflect()
   *
   * @param executionId - The execution ID
   * @param stepId - The step that completed
   * @param output - The step output
   * @param tokensUsed - Token usage for this step
   * @returns Updated execution record, or null
   */
  async brainCompleteStep(
    executionId: string,
    stepId: string,
    output: string,
    tokensUsed?: { input: number; output: number }
  ): Promise<ExecutionRecord | null> {
    const record = await this.completeStep(executionId, stepId, output, tokensUsed);
    return record;
  }

  /**
   * Fail a brain-aware step and trigger reflection.
   *
   * @param executionId - The execution ID
   * @param stepId - The step that failed
   * @param error - The error message
   * @returns Updated execution record, or null
   */
  async brainFailStep(
    executionId: string,
    stepId: string,
    error: string
  ): Promise<ExecutionRecord | null> {
    const record = await this.failStep(executionId, stepId, error);
    return record;
  }

  /**
   * Get the BrainInvoker statistics.
   */
  getBrainInvokerStats(): BrainInvokerStats | null {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { getBrainInvoker } = require("./brainInvoker");
      return getBrainInvoker().getStats();
    } catch {
      return null;
    }
  }

  // ══════════════════════════════════════════════════════════
  // POLICY ENFORCEMENT
  // ══════════════════════════════════════════════════════════

  /**
   * Get the policy enforcer instance.
   * Allows callers to check budgets and policies for specific executions.
   *
   * @returns The ExecutionPolicyEnforcer instance
   */
  getPolicyEnforcer(): ExecutionPolicyEnforcer {
    return this.policyEnforcer;
  }

  // ══════════════════════════════════════════════════════════
  // v9 BRAIN-INTERNAL HELPERS
  // ══════════════════════════════════════════════════════════

  /**
   * Invoke brain.plan() and create steps from the resulting plan.
   *
   * Golden Rule #1: Brain produces plan, Engine creates steps.
   * Golden Rule #3: Brain defines strategy, Engine defines mechanics.
   */
  private async brainPlan(
    executionId: string,
    record: ExecutionRecord,
    brainType: string,
    stateView: ExecutionStateView,
    invoker: import("./brainInvoker").BrainInvoker
  ): Promise<ExecutionRecord | null> {
    const goal: Goal = {
      description: record.goal,
      constraints: [],
      priority: 5,
      createdAt: record.createdAt,
    };

    runtimeLog("info", `Brain plan invoked for ${executionId.slice(0, 8)} (brain: ${brainType})`, {
      component: "ExecutionEngine",
      brainType,
    });

    const planResult = await invoker.invokePlan(executionId, brainType, goal, stateView);

    // Store the plan on the execution record
    this.store.update(executionId, {
      brainPlan: planResult.plan,
      totalSteps: planResult.plan.steps.length,
    });

    // Create execution steps from the brain plan
    for (const planStep of planResult.plan.steps) {
      await this.addStep(executionId, {
        index: planStep.index,
        description: planStep.description,
        status: "pending",
        action: planStep.action.type,
        output: "",
        toolCalls: 0,
        reflections: 0,
      });
    }

    journal(executionId, "brain.planned", {
      planId: planResult.plan.id,
      stepCount: planResult.plan.steps.length,
      strategy: planResult.plan.strategy,
      brainTimeMs: planResult.durationMs,
    });

    await emitEvent("state.changed", this.buildContext(record), {
      action: "brain_planned",
      planId: planResult.plan.id,
      stepCount: planResult.plan.steps.length,
      brainTimeMs: planResult.durationMs,
    });

    // Mark first pending steps as ready
    const updatedRecord = this.store.get(executionId);
    if (updatedRecord) {
      const readySteps = this.findReadySteps(updatedRecord, planResult.plan);
      for (const step of readySteps) {
        await this.updateStep(executionId, step.id, { status: "ready" });
      }
    }

    return this.store.get(executionId);
  }

  /**
   * Invoke brain.decide() and apply the decision.
   *
   * Golden Rule #1: Brain produces decision, Engine acts on it.
   * The brain says WHAT to do. The engine does HOW.
   */
  private async brainDecide(
    executionId: string,
    record: ExecutionRecord,
    brainType: string,
    stateView: ExecutionStateView,
    invoker: import("./brainInvoker").BrainInvoker
  ): Promise<ExecutionRecord | null> {
    runtimeLog("debug", `Brain decide invoked for ${executionId.slice(0, 8)} (brain: ${brainType})`, {
      component: "ExecutionEngine",
      brainType,
    });

    const decisionResult = await invoker.invokeDecide(executionId, brainType, stateView);
    const decision = decisionResult.decision;

    journal(executionId, "brain.decided", {
      decisionType: decision.type,
      reason: "reason" in decision ? decision.reason : undefined,
      brainTimeMs: decisionResult.durationMs,
    });

    switch (decision.type) {
      case "execute_step": {
        // Find the matching step in the execution record and mark it ready
        const matchStep = record.steps.find(
          (s) => s.description === decision.step.description && s.status === "pending"
        );
        if (matchStep) {
          await this.startStep(executionId, matchStep.id);
          // Mark as ready for external execution
          await this.updateStep(executionId, matchStep.id, { status: "ready" });
          runtimeLog("info", `Brain decided: execute step "${decision.step.description.slice(0, 40)}"`, {
            component: "ExecutionEngine",
            brainType,
            stepId: matchStep.id,
          });
        } else {
          runtimeLog("warn", `Brain decided execute_step but step not found: "${decision.step.description.slice(0, 40)}"`, {
            component: "ExecutionEngine",
            brainType,
          });
        }
        break;
      }

      case "complete": {
        await this.completeExecution(executionId, decision.result);
        runtimeLog("info", `Brain decided: complete (quality: ${decision.quality})`, {
          component: "ExecutionEngine",
          brainType,
          quality: decision.quality,
        });
        break;
      }

      case "fail": {
        await this.failExecution(executionId, decision.reason);
        runtimeLog("info", `Brain decided: fail — ${decision.reason.slice(0, 80)}`, {
          component: "ExecutionEngine",
          brainType,
          recovery: decision.recovery,
        });
        break;
      }

      case "wait": {
        runtimeLog("debug", `Brain decided: wait — ${decision.reason}`, {
          component: "ExecutionEngine",
          brainType,
          maxWaitMs: decision.maxWaitMs,
        });
        break;
      }

      case "delegate": {
        runtimeLog("info", `Brain decided: delegate to "${decision.brainType}" — ${decision.reason}`, {
          component: "ExecutionEngine",
          fromBrain: brainType,
          toBrain: decision.brainType,
        });
        this.store.update(executionId, {
          brainType: decision.brainType,
          brainPlan: null,
        });
        journal(executionId, "brain.delegated", {
          fromBrain: brainType,
          toBrain: decision.brainType,
          reason: decision.reason,
        });
        break;
      }

      case "revise_plan": {
        runtimeLog("info", `Brain decided: revise plan — ${decision.reason.slice(0, 80)}`, {
          component: "ExecutionEngine",
          brainType,
        });
        this.store.update(executionId, {
          brainPlan: decision.revisedPlan,
        });
        journal(executionId, "brain.plan_revised", {
          reason: decision.reason,
          newStepCount: decision.revisedPlan.steps.length,
        });
        break;
      }
    }

    return this.store.get(executionId);
  }

  /**
   * Invoke brain.reflect() on a completed/failed step.
   *
   * Golden Rule #3: Brain produces reflection, Engine decides action.
   * Brain says quality/issues/action. Engine does retry/replan/abort.
   *
   * IMPORTANT: Brain's reflect() only ASSESSES — it never retries.
   * The execution engine decides what to do based on the reflection.
   */
  private async brainReflect(
    executionId: string,
    record: ExecutionRecord,
    brainType: string,
    stateView: ExecutionStateView,
    step: ExecutionStepRecord,
    invoker: import("./brainInvoker").BrainInvoker
  ): Promise<ExecutionRecord | null> {
    runtimeLog("debug", `Brain reflect invoked for ${executionId.slice(0, 8)} step ${step.id.slice(0, 8)} (brain: ${brainType})`, {
      component: "ExecutionEngine",
      brainType,
      stepId: step.id,
      stepStatus: step.status,
    });

    const reflectResult = await invoker.invokeReflect(executionId, brainType, stateView, step);
    const reflection = reflectResult.reflection;

    // Increment reflection counter on the step
    await this.updateStep(executionId, step.id, {
      reflections: (step.reflections ?? 0) + 1,
    });

    journal(executionId, "brain.reflected", {
      stepId: step.id,
      quality: reflection.quality,
      assessment: reflection.assessment,
      suggestedAction: reflection.action,
      issues: reflection.issues,
      brainTimeMs: reflectResult.durationMs,
    }, step.id);

    // EXECUTION decides what to do based on reflection (NOT brain)
    // This is Golden Rule #3 in action
    switch (reflection.action) {
      case "continue": {
        runtimeLog("debug", `Reflection: continue (quality: ${reflection.quality})`, {
          component: "ExecutionEngine",
          stepId: step.id,
        });
        break;
      }

      case "retry": {
        runtimeLog("info", `Reflection: retry step ${step.id.slice(0, 8)} (quality: ${reflection.quality})`, {
          component: "ExecutionEngine",
          stepId: step.id,
          quality: reflection.quality,
          suggestedFix: reflection.suggestedFix,
        });
        await this.updateStep(executionId, step.id, {
          status: "ready",
          error: null,
          startedAt: null,
          completedAt: null,
        });
        break;
      }

      case "alternative": {
        runtimeLog("info", `Reflection: try alternative for step ${step.id.slice(0, 8)}`, {
          component: "ExecutionEngine",
          stepId: step.id,
        });
        await this.updateStep(executionId, step.id, {
          status: "ready",
          error: null,
          startedAt: null,
          completedAt: null,
        });
        break;
      }

      case "revise_plan": {
        runtimeLog("info", `Reflection: revise plan (quality: ${reflection.quality}, issues: ${reflection.issues.join(", ")})`, {
          component: "ExecutionEngine",
          stepId: step.id,
        });
        this.store.update(executionId, { brainPlan: null });
        break;
      }

      case "abort": {
        runtimeLog("info", `Reflection: abort execution (quality: ${reflection.quality}, issues: ${reflection.issues.join(", ")})`, {
          component: "ExecutionEngine",
          stepId: step.id,
        });
        await this.failExecution(
          executionId,
          `Aborted after reflection: quality ${reflection.quality}, issues: ${reflection.issues.join(", ")}`
        );
        break;
      }
    }

    return this.store.get(executionId);
  }

  /**
   * Find steps whose dependencies are all completed.
   */
  private findReadySteps(record: ExecutionRecord, plan: BrainPlan): ExecutionStepRecord[] {
    const completedDescriptions = new Set(
      record.steps.filter((s) => s.status === "completed").map((s) => s.description)
    );

    return record.steps.filter((step) => {
      if (step.status !== "pending") return false;
      const planStep = plan.steps.find((ps) => ps.description === step.description);
      if (!planStep) return false;
      return planStep.dependsOn.every((depId) => {
        const depStep = plan.steps.find((ps) => ps.id === depId);
        if (!depStep) return true;
        return completedDescriptions.has(depStep.description);
      });
    });
  }

  /**
   * Extract reflections from step records.
   */
  private getExecutionReflections(_executionId: string): BrainReflection[] {
    // Reflections are accumulated during the brainTick loop
    // Return empty for now — full implementation will track reflections
    // in a separate map keyed by executionId
    return [];
  }

  // ══════════════════════════════════════════════════════════
  // INTERNAL HELPERS
  // ══════════════════════════════════════════════════════════

  /**
   * Build an ExecutionContext from an execution record.
   *
   * @param record - The execution record
   * @param stepId - Optional current step ID
   * @returns A scoped execution context
   */
  private buildContext(record: ExecutionRecord, stepId?: string): ExecutionContext {
    return createExecutionContext({
      executionId: record.id,
      sessionId: record.sessionId,
      stepId,
    });
  }

  /**
   * Handle a policy violation by auto-failing the execution
   * with a descriptive error message and storing the violation
   * details on the record.
   *
   * Emits telemetry events for observability.
   *
   * @param executionId - The execution ID that violated policy
   * @param violation - The policy violation details
   * @param record - The current execution record (for context building)
   */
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

    // Store violation details on the execution record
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

    // v8.5: Journal and heartbeat for policy violation
    stopBeat(executionId);
    journal(executionId, "policy.violation", {
      policy: violation.policy,
      limit: violation.limit,
      actual: violation.actual,
    });

    // Emit telemetry event for the policy violation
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

    // Also emit a state.changed event for the policy enforcement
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

/**
 * Initialize the execution engine singleton.
 * Safe to call multiple times — returns the existing instance
 * if already initialized.
 *
 * @returns The singleton ExecutionEngine instance
 */
export function initExecutionEngine(): ExecutionEngine {
  const g = globalThis as unknown as Record<string, unknown>;
  if (!g[ENGINE_KEY]) {
    g[ENGINE_KEY] = new ExecutionEngine();
    runtimeLog("info", "Phoenix Execution Engine initialized", {
      component: "ExecutionEngine",
    });
  }
  return g[ENGINE_KEY] as ExecutionEngine;
}

/**
 * Get the execution engine singleton.
 * Initializes lazily if not yet created.
 *
 * @returns The singleton ExecutionEngine instance
 */
export function getExecutionEngine(): ExecutionEngine {
  const g = globalThis as unknown as Record<string, unknown>;
  if (!g[ENGINE_KEY]) {
    return initExecutionEngine();
  }
  return g[ENGINE_KEY] as ExecutionEngine;
}
