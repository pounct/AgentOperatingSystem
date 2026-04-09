// ============================================================
// Phoenix v8.5 — Execution Budget (Live Consumption Model)
//
// Tracks real-time resource consumption per execution.
// Unlike ExecutionPolicyEnforcer (which checks limits at boundaries),
// ExecutionBudget provides a live consumption model with consume()
// methods that deduct resources and return remaining budget.
//
// If remaining < 0, the execution MUST be stopped.
// This prevents agent runaway BETWEEN policy checks.
//
// Architecture: ExecutionEngine → ExecutionBudget → ExecutionStore
// ============================================================

import type { ExecutionPolicy, ExecutionRecord } from "@/lib/platform/types";
import { ExecutionStore } from "./store";
import { DEFAULT_EXECUTION_POLICY } from "./policyEnforcer";
import { runtimeLog } from "@/lib/runtime-supervisor";

// ── Budget State ────────────────────────────────────────────

/** Live budget state for a single execution */
export interface BudgetState {
  /** Execution ID this budget belongs to */
  executionId: string;
  /** Remaining steps (negative = exceeded) */
  remainingSteps: number;
  /** Remaining input tokens */
  remainingInputTokens: number;
  /** Remaining output tokens */
  remainingOutputTokens: number;
  /** Remaining total tool calls */
  remainingToolCalls: number;
  /** Remaining cost in USD */
  remainingCostUsd: number;
  /** Remaining runtime in ms */
  remainingRuntimeMs: number;
  /** Whether the budget has been exhausted (any field < 0) */
  exhausted: boolean;
  /** Which field exhausted the budget (null if not exhausted) */
  exhaustedBy: string | null;
  /** Last consume() timestamp */
  lastConsumeAt: number;
  /** Total consumed values (cumulative) */
  consumed: {
    steps: number;
    inputTokens: number;
    outputTokens: number;
    toolCalls: number;
    costUsd: number;
  };
}

/** Result of a consume() operation */
export interface ConsumeResult {
  /** Whether the consume operation succeeded (budget not exhausted) */
  success: boolean;
  /** Updated budget state after consumption */
  budget: BudgetState;
  /** If budget was exhausted by this consume, which field caused it */
  exhaustedBy: string | null;
}

// ── ExecutionBudget ─────────────────────────────────────────

/**
 * Live execution budget tracker.
 *
 * Maintains per-execution consumption state, providing consume()
 * methods that deduct resources and immediately check if the budget
 * has been exhausted. This fills the gap between policy boundary
 * checks — without it, an agent could run wild between step checks.
 *
 * The budget reads initial limits from ExecutionPolicy (defaults or
 * per-execution overrides) and computes remaining values by reading
 * current state from the ExecutionStore.
 *
 * @example
 * ```ts
 * const budget = new ExecutionBudget(store);
 * const result = budget.consumeTokens(executionId, 500, 200);
 * if (!result.success) {
 *   await engine.failExecution(executionId, `Budget exhausted: ${result.exhaustedBy}`);
 * }
 * ```
 */
export class ExecutionBudget {
  /** Reference to execution record store */
  private store: ExecutionStore;

  /** Default policy for new executions */
  private defaultPolicy: ExecutionPolicy;

  /** Global singleton key */
  private static readonly KEY = "__phoenixExecutionBudget";

  /**
   * Create a new ExecutionBudget.
   *
   * @param store - The execution record store to read state from
   * @param policy - Optional default policy (merged with DEFAULT_EXECUTION_POLICY)
   */
  constructor(store: ExecutionStore, policy?: Partial<ExecutionPolicy>) {
    this.store = store;
    this.defaultPolicy = { ...DEFAULT_EXECUTION_POLICY, ...policy };
  }

  // ══════════════════════════════════════════════════════════
  // CONSUME METHODS
  // ══════════════════════════════════════════════════════════

  /**
   * Consume tokens from the execution budget.
   *
   * Deducts input/output tokens from remaining budget and checks
   * if the budget is now exhausted. This should be called after
   * every LLM call within an execution.
   *
   * @param executionId - The execution to consume from
   * @param inputTokens - Number of input tokens consumed
   * @param outputTokens - Number of output tokens consumed
   * @returns ConsumeResult with success flag and updated budget
   */
  consumeTokens(
    executionId: string,
    inputTokens: number,
    outputTokens: number
  ): ConsumeResult {
    const budget = this.getBudgetState(executionId);

    budget.remainingInputTokens -= inputTokens;
    budget.remainingOutputTokens -= outputTokens;
    budget.consumed.inputTokens += inputTokens;
    budget.consumed.outputTokens += outputTokens;
    budget.lastConsumeAt = Date.now();

    // Recalculate cost based on consumed tokens
    budget.consumed.costUsd = this.estimateCost(budget.consumed.inputTokens, budget.consumed.outputTokens);
    budget.remainingCostUsd = this.getEffectivePolicy(executionId).maxCostUsd - budget.consumed.costUsd;

    this.checkExhaustion(budget);
    return { success: !budget.exhausted, budget, exhaustedBy: budget.exhaustedBy };
  }

  /**
   * Consume steps from the execution budget.
   *
   * Deducts step count from remaining budget. Should be called
   * when a step completes (not when it starts — start checks
   * are done by the policy enforcer).
   *
   * @param executionId - The execution to consume from
   * @param count - Number of steps consumed (default: 1)
   * @returns ConsumeResult with success flag and updated budget
   */
  consumeSteps(executionId: string, count: number = 1): ConsumeResult {
    const budget = this.getBudgetState(executionId);

    budget.remainingSteps -= count;
    budget.consumed.steps += count;
    budget.lastConsumeAt = Date.now();

    this.checkExhaustion(budget);
    return { success: !budget.exhausted, budget, exhaustedBy: budget.exhaustedBy };
  }

  /**
   * Consume tool calls from the execution budget.
   *
   * Deducts tool call count from remaining budget. Should be called
   * after every tool invocation within an execution.
   *
   * @param executionId - The execution to consume from
   * @param count - Number of tool calls consumed (default: 1)
   * @returns ConsumeResult with success flag and updated budget
   */
  consumeToolCalls(executionId: string, count: number = 1): ConsumeResult {
    const budget = this.getBudgetState(executionId);

    budget.remainingToolCalls -= count;
    budget.consumed.toolCalls += count;
    budget.lastConsumeAt = Date.now();

    this.checkExhaustion(budget);
    return { success: !budget.exhausted, budget, exhaustedBy: budget.exhaustedBy };
  }

  // ══════════════════════════════════════════════════════════
  // QUERY METHODS
  // ══════════════════════════════════════════════════════════

  /**
   * Get the current budget state for an execution.
   *
   * Computes remaining values by reading current state from the
   * ExecutionStore and subtracting from policy limits.
   *
   * @param executionId - The execution to query
   * @returns BudgetState snapshot
   */
  getBudgetState(executionId: string): BudgetState {
    const record = this.store.get(executionId);
    const policy = this.getEffectivePolicy(executionId);

    if (!record) {
      return {
        executionId,
        remainingSteps: policy.maxSteps,
        remainingInputTokens: policy.maxInputTokens,
        remainingOutputTokens: policy.maxOutputTokens,
        remainingToolCalls: policy.maxToolCallsTotal,
        remainingCostUsd: policy.maxCostUsd,
        remainingRuntimeMs: policy.maxRuntimeMs,
        exhausted: false,
        exhaustedBy: null,
        lastConsumeAt: 0,
        consumed: { steps: 0, inputTokens: 0, outputTokens: 0, toolCalls: 0, costUsd: 0 },
      };
    }

    const runtimeMs = record.startedAt ? Date.now() - record.startedAt : 0;
    const cost = this.estimateCost(record.tokensUsed.input, record.tokensUsed.output);
    const totalToolCalls = record.steps.reduce((sum, s) => sum + s.toolCalls, 0);

    return {
      executionId,
      remainingSteps: policy.maxSteps - record.completedSteps,
      remainingInputTokens: policy.maxInputTokens - record.tokensUsed.input,
      remainingOutputTokens: policy.maxOutputTokens - record.tokensUsed.output,
      remainingToolCalls: policy.maxToolCallsTotal - totalToolCalls,
      remainingCostUsd: Math.round((policy.maxCostUsd - cost) * 10000) / 10000,
      remainingRuntimeMs: policy.maxRuntimeMs - runtimeMs,
      exhausted: false,
      exhaustedBy: null,
      lastConsumeAt: Date.now(),
      consumed: {
        steps: record.completedSteps,
        inputTokens: record.tokensUsed.input,
        outputTokens: record.tokensUsed.output,
        toolCalls: totalToolCalls,
        costUsd: cost,
      },
    };
  }

  /**
   * Quick check — is the budget exhausted for this execution?
   *
   * @param executionId - The execution to check
   * @returns True if any budget dimension has been exceeded
   */
  isExhausted(executionId: string): boolean {
    const state = this.getBudgetState(executionId);
    this.checkExhaustion(state);
    return state.exhausted;
  }

  /**
   * Get budget summary for all active executions.
   *
   * @returns Array of budget states for all non-terminal executions
   */
  getActiveBudgets(): BudgetState[] {
    const activeExecutions = this.store.query().filter(
      (r) => r.status === "EXECUTING" || r.status === "REFLECTING" || r.status === "RETRYING"
    );
    return activeExecutions.map((r) => {
      const state = this.getBudgetState(r.id);
      this.checkExhaustion(state);
      return state;
    });
  }

  // ══════════════════════════════════════════════════════════
  // INTERNAL HELPERS
  // ══════════════════════════════════════════════════════════

  /**
   * Get the effective policy for a specific execution.
   * Merges per-execution overrides with defaults.
   */
  private getEffectivePolicy(executionId: string): ExecutionPolicy {
    const record = this.store.get(executionId);
    if (record?.policy) {
      return { ...this.defaultPolicy, ...record.policy };
    }
    return this.defaultPolicy;
  }

  /**
   * Check if any budget dimension has been exhausted.
   * Sets exhausted=true and exhaustedBy field name if so.
   */
  private checkExhaustion(state: BudgetState): void {
    const fields: Array<{ name: string; remaining: number }> = [
      { name: "maxRuntimeMs", remaining: state.remainingRuntimeMs },
      { name: "maxSteps", remaining: state.remainingSteps },
      { name: "maxInputTokens", remaining: state.remainingInputTokens },
      { name: "maxOutputTokens", remaining: state.remainingOutputTokens },
      { name: "maxToolCallsTotal", remaining: state.remainingToolCalls },
      { name: "maxCostUsd", remaining: state.remainingCostUsd },
    ];

    for (const field of fields) {
      if (field.remaining < 0) {
        state.exhausted = true;
        state.exhaustedBy = field.name;
        return;
      }
    }

    state.exhausted = false;
    state.exhaustedBy = null;
  }

  /**
   * Estimate cost in USD from token counts.
   * Conservative baseline: $0.003/1K input, $0.015/1K output.
   */
  private estimateCost(inputTokens: number, outputTokens: number): number {
    const inputCost = (inputTokens / 1000) * 0.003;
    const outputCost = (outputTokens / 1000) * 0.015;
    return Math.round((inputCost + outputCost) * 10000) / 10000;
  }
}

// ── Singleton Management ───────────────────────────────────

const BUDGET_KEY = "__phoenixExecutionBudget";

/**
 * Initialize the execution budget singleton.
 *
 * @param store - The execution record store
 * @param policy - Optional default policy overrides
 * @returns The singleton ExecutionBudget instance
 */
export function initExecutionBudget(
  store: ExecutionStore,
  policy?: Partial<ExecutionPolicy>
): ExecutionBudget {
  const g = globalThis as unknown as Record<string, unknown>;
  if (!g[BUDGET_KEY]) {
    g[BUDGET_KEY] = new ExecutionBudget(store, policy);
    runtimeLog("info", "Phoenix Execution Budget initialized", {
      component: "ExecutionBudget",
    });
  }
  return g[BUDGET_KEY] as ExecutionBudget;
}

/**
 * Get the execution budget singleton.
 *
 * @returns The singleton ExecutionBudget instance, or undefined if not initialized
 */
export function getExecutionBudget(): ExecutionBudget | undefined {
  const g = globalThis as unknown as Record<string, unknown>;
  return g[BUDGET_KEY] as ExecutionBudget | undefined;
}
