// ============================================================
// Phoenix v8 Execution Engine — Execution Policies & Enforcement
//
// Defines resource limits (wall-clock time, steps, tokens,
// tool calls, cost) and enforces them at execution boundaries.
// This prevents "agent runaway" scenarios where an execution
// could consume unlimited resources.
//
// The enforcer reads current state from the ExecutionStore
// — no separate state tracking needed. Policy violations
// emit telemetry events via the existing emitEvent pattern.
//
// Architecture: ExecutionEngine → ExecutionPolicyEnforcer → ExecutionStore
// ============================================================

import type {
  ExecutionPolicy,
  ExecutionRecord,
} from "@/lib/platform/types";
import { ExecutionStore } from "./store";

// ── Default Policy ─────────────────────────────────────────

/**
 * Default execution policy — safe limits for most agent workloads.
 *
 * These defaults prevent runaway executions while allowing
 * reasonable exploration depth. Override per-execution via
 * `createExecution({ policy: { maxSteps: 100 } })`.
 */
export const DEFAULT_EXECUTION_POLICY: ExecutionPolicy = {
  /** Maximum wall-clock time: 5 minutes */
  maxRuntimeMs: 5 * 60 * 1000,
  /** Maximum number of execution steps */
  maxSteps: 50,
  /** Maximum input tokens across all steps */
  maxInputTokens: 100_000,
  /** Maximum output tokens across all steps */
  maxOutputTokens: 50_000,
  /** Maximum tool calls per individual step */
  maxToolCallsPerStep: 10,
  /** Maximum tool calls across the entire execution */
  maxToolCallsTotal: 100,
  /** Maximum retries per step before auto-fail */
  maxRetriesPerStep: 3,
  /** Maximum estimated cost per execution in USD */
  maxCostUsd: 1.00,
};

// ── Policy Violation ───────────────────────────────────────

/**
 * Represents a single policy violation — when an execution
 * exceeds a configured limit.
 *
 * Violations are created by the `ExecutionPolicyEnforcer` and
 * can be used for logging, telemetry, and error reporting.
 */
export class PolicyViolation {
  /** The policy field that was violated (e.g. "maxSteps", "maxInputTokens") */
  readonly policy: string;
  /** The configured limit for this policy */
  readonly limit: number;
  /** The actual value that exceeded the limit */
  readonly actual: number;
  /** The execution ID where the violation occurred */
  readonly executionId: string;
  /** Timestamp when the violation was detected (epoch ms) */
  readonly timestamp: number;

  /**
   * Create a new PolicyViolation.
   *
   * @param policy - The policy field name that was violated
   * @param limit - The configured limit value
   * @param actual - The actual value that exceeded the limit
   * @param executionId - The execution ID where the violation was detected
   */
  constructor(
    policy: string,
    limit: number,
    actual: number,
    executionId: string
  ) {
    this.policy = policy;
    this.limit = limit;
    this.actual = actual;
    this.executionId = executionId;
    this.timestamp = Date.now();
  }

  /** Human-readable string representation of this violation */
  toString(): string {
    return `POLICY_VIOLATION: ${this.policy} exceeded: ${this.actual}/${this.limit} (execution: ${this.executionId.slice(0, 8)})`;
  }
}

// ── Policy Enforcer ────────────────────────────────────────

/**
 * Enforces execution policies by checking current state against limits.
 *
 * The enforcer reads execution state from the `ExecutionStore` — no
 * separate state tracking is required. Each call to `check()` or
 * `checkAll()` fetches the latest execution record and compares
 * all policy fields against the effective policy (which may be
 * overridden per-execution).
 *
 * @example
 * ```ts
 * const enforcer = new ExecutionPolicyEnforcer(store);
 *
 * // Before starting a step
 * const violation = enforcer.check(executionId);
 * if (violation) {
 *   await engine.failExecution(executionId, violation.toString());
 * }
 *
 * // After completing a step (comprehensive check)
 * const violations = enforcer.checkAll(executionId);
 * ```
 */
export class ExecutionPolicyEnforcer {
  /** Reference to the execution record store */
  private store: ExecutionStore;

  /** Effective policy (defaults merged with overrides) */
  private effectivePolicy: ExecutionPolicy;

  /**
   * Create a new ExecutionPolicyEnforcer.
   *
   * @param store - The execution record store to read state from
   * @param policy - Optional policy overrides (merged with DEFAULT_EXECUTION_POLICY)
   */
  constructor(store: ExecutionStore, policy?: Partial<ExecutionPolicy>) {
    this.store = store;
    this.effectivePolicy = { ...DEFAULT_EXECUTION_POLICY, ...policy };
  }

  /**
   * Check if an execution violates any policy — returns the first
   * violation found, or null if all policies are within limits.
   *
   * Checks are ordered by severity: runtime → steps → tokens → cost → tool calls.
   *
   * @param executionId - The execution ID to check
   * @returns The first PolicyViolation found, or null if all policies pass
   */
  check(executionId: string): PolicyViolation | null {
    const record = this.store.get(executionId);
    if (!record) return null;

    // Skip checks for terminal states — no point enforcing on completed/failed executions
    if (this.isTerminal(record.status)) return null;

    const policy = this.getEffectivePolicyForRecord(record);

    // Runtime check — wall-clock from startedAt to now
    const runtimeMs = this.computeRuntimeMs(record);
    if (runtimeMs > policy.maxRuntimeMs) {
      return new PolicyViolation("maxRuntimeMs", policy.maxRuntimeMs, runtimeMs, executionId);
    }

    // Steps check — completed steps count
    if (record.completedSteps > policy.maxSteps) {
      return new PolicyViolation("maxSteps", policy.maxSteps, record.completedSteps, executionId);
    }

    // Input tokens check
    if (record.tokensUsed.input > policy.maxInputTokens) {
      return new PolicyViolation("maxInputTokens", policy.maxInputTokens, record.tokensUsed.input, executionId);
    }

    // Output tokens check
    if (record.tokensUsed.output > policy.maxOutputTokens) {
      return new PolicyViolation("maxOutputTokens", policy.maxOutputTokens, record.tokensUsed.output, executionId);
    }

    // Estimated cost check — rough model pricing estimate
    // Uses $0.003/1K input tokens, $0.015/1K output tokens as baseline
    const estimatedCost = this.estimateCost(record.tokensUsed);
    if (estimatedCost > policy.maxCostUsd) {
      return new PolicyViolation("maxCostUsd", policy.maxCostUsd, estimatedCost, executionId);
    }

    // Total tool calls check
    const totalToolCalls = this.computeTotalToolCalls(record);
    if (totalToolCalls > policy.maxToolCallsTotal) {
      return new PolicyViolation("maxToolCallsTotal", policy.maxToolCallsTotal, totalToolCalls, executionId);
    }

    // Per-step tool calls check (check all completed steps)
    for (const step of record.steps) {
      if (step.toolCalls > policy.maxToolCallsPerStep) {
        return new PolicyViolation("maxToolCallsPerStep", policy.maxToolCallsPerStep, step.toolCalls, executionId);
      }
    }

    // Per-step retries check (use reflections as retry proxy)
    for (const step of record.steps) {
      if (step.reflections > policy.maxRetriesPerStep) {
        return new PolicyViolation("maxRetriesPerStep", policy.maxRetriesPerStep, step.reflections, executionId);
      }
    }

    return null;
  }

  /**
   * Comprehensive check — returns ALL current policy violations
   * (not just the first one). Useful for reporting and diagnostics.
   *
   * @param executionId - The execution ID to check
   * @returns Array of all PolicyViolations found (empty if all pass)
   */
  checkAll(executionId: string): PolicyViolation[] {
    const record = this.store.get(executionId);
    if (!record) return [];

    // Skip terminal states
    if (this.isTerminal(record.status)) return [];

    const policy = this.getEffectivePolicyForRecord(record);
    const violations: PolicyViolation[] = [];

    const runtimeMs = this.computeRuntimeMs(record);
    if (runtimeMs > policy.maxRuntimeMs) {
      violations.push(new PolicyViolation("maxRuntimeMs", policy.maxRuntimeMs, runtimeMs, executionId));
    }

    if (record.completedSteps > policy.maxSteps) {
      violations.push(new PolicyViolation("maxSteps", policy.maxSteps, record.completedSteps, executionId));
    }

    if (record.tokensUsed.input > policy.maxInputTokens) {
      violations.push(new PolicyViolation("maxInputTokens", policy.maxInputTokens, record.tokensUsed.input, executionId));
    }

    if (record.tokensUsed.output > policy.maxOutputTokens) {
      violations.push(new PolicyViolation("maxOutputTokens", policy.maxOutputTokens, record.tokensUsed.output, executionId));
    }

    const estimatedCost = this.estimateCost(record.tokensUsed);
    if (estimatedCost > policy.maxCostUsd) {
      violations.push(new PolicyViolation("maxCostUsd", policy.maxCostUsd, estimatedCost, executionId));
    }

    const totalToolCalls = this.computeTotalToolCalls(record);
    if (totalToolCalls > policy.maxToolCallsTotal) {
      violations.push(new PolicyViolation("maxToolCallsTotal", policy.maxToolCallsTotal, totalToolCalls, executionId));
    }

    for (const step of record.steps) {
      if (step.toolCalls > policy.maxToolCallsPerStep) {
        violations.push(new PolicyViolation("maxToolCallsPerStep", policy.maxToolCallsPerStep, step.toolCalls, executionId));
      }
    }

    for (const step of record.steps) {
      if (step.reflections > policy.maxRetriesPerStep) {
        violations.push(new PolicyViolation("maxRetriesPerStep", policy.maxRetriesPerStep, step.reflections, executionId));
      }
    }

    return violations;
  }

  /**
   * Get the remaining budget for an execution — how much of each
   * resource is left before hitting the policy limit.
   *
   * Negative values indicate the resource has already been exceeded.
   *
   * @param executionId - The execution ID to query
   * @returns Object with remaining budget for each tracked resource
   */
  getRemainingBudget(executionId: string): {
    runtimeMs: number;
    steps: number;
    inputTokens: number;
    outputTokens: number;
    toolCallsTotal: number;
    costUsd: number;
  } {
    const record = this.store.get(executionId);
    const policy = this.getEffectivePolicyForRecord(record);

    if (!record) {
      return {
        runtimeMs: policy.maxRuntimeMs,
        steps: policy.maxSteps,
        inputTokens: policy.maxInputTokens,
        outputTokens: policy.maxOutputTokens,
        toolCallsTotal: policy.maxToolCallsTotal,
        costUsd: policy.maxCostUsd,
      };
    }

    const runtimeMs = this.computeRuntimeMs(record);
    const totalToolCalls = this.computeTotalToolCalls(record);
    const estimatedCost = this.estimateCost(record.tokensUsed);

    return {
      runtimeMs: policy.maxRuntimeMs - runtimeMs,
      steps: policy.maxSteps - record.completedSteps,
      inputTokens: policy.maxInputTokens - record.tokensUsed.input,
      outputTokens: policy.maxOutputTokens - record.tokensUsed.output,
      toolCallsTotal: policy.maxToolCallsTotal - totalToolCalls,
      costUsd: Math.round((policy.maxCostUsd - estimatedCost) * 1000) / 1000,
    };
  }

  /**
   * Get the effective policy (defaults merged with any overrides).
   *
   * @returns The fully resolved ExecutionPolicy
   */
  getPolicy(): ExecutionPolicy {
    return { ...this.effectivePolicy };
  }

  /**
   * Validate a policy configuration — throws a descriptive Error
   * if any value is invalid (negative, zero, or non-number).
   *
   * @param policy - Partial policy to validate
   * @throws Error if any policy value is invalid
   */
  static validatePolicy(policy: Partial<ExecutionPolicy>): void {
    const numericFields: Array<keyof ExecutionPolicy> = [
      "maxRuntimeMs",
      "maxSteps",
      "maxInputTokens",
      "maxOutputTokens",
      "maxToolCallsPerStep",
      "maxToolCallsTotal",
      "maxRetriesPerStep",
      "maxCostUsd",
    ];

    for (const field of numericFields) {
      if (field in policy) {
        const value = policy[field];
        if (typeof value !== "number" || isNaN(value)) {
          throw new Error(`Invalid policy: ${field} must be a number, got ${typeof value}`);
        }
        if (value <= 0) {
          throw new Error(`Invalid policy: ${field} must be positive, got ${value}`);
        }
      }
    }
  }

  // ══════════════════════════════════════════════════════════
  // INTERNAL HELPERS
  // ══════════════════════════════════════════════════════════

  /**
   * Get the effective policy for a specific execution record.
   * If the record has per-execution policy overrides, merge
   * them with the enforcer's default policy.
   *
   * @param record - The execution record (may be undefined)
   * @returns The resolved ExecutionPolicy
   */
  private getEffectivePolicyForRecord(record: ExecutionRecord | undefined): ExecutionPolicy {
    if (record?.policy) {
      return { ...this.effectivePolicy, ...record.policy };
    }
    return this.effectivePolicy;
  }

  /**
   * Compute the current wall-clock runtime for an execution.
   *
   * @param record - The execution record
   * @returns Runtime in milliseconds (0 if not started)
   */
  private computeRuntimeMs(record: ExecutionRecord): number {
    if (!record.startedAt) return 0;
    return Date.now() - record.startedAt;
  }

  /**
   * Compute the total tool calls across all steps.
   *
   * @param record - The execution record
   * @returns Total tool call count
   */
  private computeTotalToolCalls(record: ExecutionRecord): number {
    let total = 0;
    for (const step of record.steps) {
      total += step.toolCalls;
    }
    return total;
  }

  /**
   * Estimate the cost in USD based on token usage.
   *
   * Uses conservative baseline pricing:
   *   - Input: $0.003 per 1,000 tokens
   *   - Output: $0.015 per 1,000 tokens
   *
   * These rates approximate GPT-4-class pricing and provide
   * a reasonable cost guard without requiring actual provider rates.
   *
   * @param tokensUsed - The token usage counts
   * @returns Estimated cost in USD
   */
  private estimateCost(tokensUsed: { input: number; output: number }): number {
    const inputCost = (tokensUsed.input / 1000) * 0.003;
    const outputCost = (tokensUsed.output / 1000) * 0.015;
    return Math.round((inputCost + outputCost) * 10000) / 10000;
  }

  /**
   * Check if an execution status is terminal (no further transitions allowed).
   *
   * @param status - The execution status
   * @returns True if the status is terminal
   */
  private isTerminal(status: string): boolean {
    return status === "COMPLETED" || status === "FAILED" || status === "CANCELLED";
  }
}
