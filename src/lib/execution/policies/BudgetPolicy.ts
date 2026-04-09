// ============================================================
// Phoenix v10.2 — Budget Policy
//
// Enforces token and cost budgets.
// Checks: input tokens, output tokens, estimated cost.
// Uses only executionState — no engine, no pipeline.
//
// Priority: 20 (resource — after timeout, before retry)
//
// Cost model: conservative baseline pricing
//   - Input:  $0.003 / 1K tokens
//   - Output: $0.015 / 1K tokens
// ============================================================

import type { ExecutionPolicy, PolicyDecision } from "./ExecutionPolicy";
import type { PolicyContext } from "./PolicyContext";
import { DEFAULT_EXECUTION_POLICY } from "../policyEnforcer";

/**
 * BudgetPolicy — fails executions that exceed token/cost limits.
 *
 * Checks the execution's effective policy for:
 *   - maxInputTokens: total input tokens across all steps
 *   - maxOutputTokens: total output tokens across all steps
 *   - maxCostUsd: estimated cost based on token pricing
 *
 * First exceeded limit wins (denied with that reason).
 * Cost is estimated using conservative GPT-4-class pricing.
 */
export class BudgetPolicy implements ExecutionPolicy {
  readonly name = "budget";
  readonly priority = 20;

  evaluate(executionId: string, ctx: PolicyContext): PolicyDecision {
    const record = ctx.executionState.get(executionId);
    if (!record) return { allow: true };

    // Terminal states — always allow
    if (this.isTerminal(record.status)) return { allow: true };

    const policy = {
      ...DEFAULT_EXECUTION_POLICY,
      ...record.policy,
    };

    // Input tokens check
    if (record.tokensUsed.input > policy.maxInputTokens) {
      return {
        allow: false,
        reason: `input token budget exceeded: ${record.tokensUsed.input}/${policy.maxInputTokens}`,
        action: "fail",
      };
    }

    // Output tokens check
    if (record.tokensUsed.output > policy.maxOutputTokens) {
      return {
        allow: false,
        reason: `output token budget exceeded: ${record.tokensUsed.output}/${policy.maxOutputTokens}`,
        action: "fail",
      };
    }

    // Estimated cost check
    const estimatedCost = this.estimateCost(record.tokensUsed);
    if (estimatedCost > policy.maxCostUsd) {
      return {
        allow: false,
        reason: `estimated cost exceeded: $${estimatedCost.toFixed(4)}/$${policy.maxCostUsd.toFixed(2)}`,
        action: "fail",
      };
    }

    return { allow: true };
  }

  /**
   * Estimate cost in USD from token usage.
   *
   * Conservative baseline: $0.003/1K input, $0.015/1K output.
   */
  private estimateCost(tokensUsed: { input: number; output: number }): number {
    const inputCost = (tokensUsed.input / 1000) * 0.003;
    const outputCost = (tokensUsed.output / 1000) * 0.015;
    return Math.round((inputCost + outputCost) * 10000) / 10000;
  }

  private isTerminal(status: string): boolean {
    return status === "COMPLETED" || status === "FAILED" || status === "CANCELLED";
  }
}
