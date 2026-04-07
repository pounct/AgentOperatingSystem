// ============================================================
// Phoenix v8.5 Execution Engine — Execution Engine
//
// Orchestrates execution lifecycle with state transitions,
// step management, and telemetry integration. The engine is
// the central coordination point for all execution operations.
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
