// ============================================================
// Phoenix v10.2 — Retry Policy
//
// Enforces per-step retry depth limits.
// Checks: reflections per step (retry proxy), total tool calls.
// Uses only executionState — no engine, no pipeline.
//
// Priority: 30 (quality — after timeout + budget)
//
// Deny action: "pause" (not "fail") — retry exhaustion
// signals a potential stuck state that may benefit from
// human review rather than immediate failure.
// ============================================================

import type { ExecutionPolicy, PolicyDecision } from "./ExecutionPolicy";
import type { PolicyContext } from "./PolicyContext";
import { DEFAULT_EXECUTION_POLICY } from "../policyEnforcer";

/**
 * RetryPolicy — pauses executions where a step has retried too many times.
 *
 * Checks the execution's effective policy for:
 *   - maxRetriesPerStep: reflections (retry proxy) per individual step
 *   - maxToolCallsTotal: total tool calls across all steps
 *   - maxToolCallsPerStep: tool calls per individual step
 *
 * Uses "pause" action instead of "fail" — retry exhaustion
 * often indicates a stuck pattern that human review can resolve.
 * This is more cautious than immediate failure.
 */
export class RetryPolicy implements ExecutionPolicy {
  readonly name = "retry";
  readonly priority = 30;

  evaluate(executionId: string, ctx: PolicyContext): PolicyDecision {
    const record = ctx.executionState.get(executionId);
    if (!record) return { allow: true };

    // Terminal states — always allow
    if (this.isTerminal(record.status)) return { allow: true };

    const policy = {
      ...DEFAULT_EXECUTION_POLICY,
      ...record.policy,
    };

    // Per-step reflections (retry proxy) check
    for (const step of record.steps) {
      if (step.reflections > policy.maxRetriesPerStep) {
        return {
          allow: false,
          reason: `step "${step.description.slice(0, 40)}" exhausted retries: ${step.reflections}/${policy.maxRetriesPerStep}`,
          action: "pause",
        };
      }
    }

    // Total tool calls check
    const totalToolCalls = record.steps.reduce((sum, s) => sum + s.toolCalls, 0);
    if (totalToolCalls > policy.maxToolCallsTotal) {
      return {
        allow: false,
        reason: `total tool calls exceeded: ${totalToolCalls}/${policy.maxToolCallsTotal}`,
        action: "fail",
      };
    }

    // Per-step tool calls check
    for (const step of record.steps) {
      if (step.toolCalls > policy.maxToolCallsPerStep) {
        return {
          allow: false,
          reason: `step "${step.description.slice(0, 40)}" tool calls exceeded: ${step.toolCalls}/${policy.maxToolCallsPerStep}`,
          action: "pause",
        };
      }
    }

    return { allow: true };
  }

  private isTerminal(status: string): boolean {
    return status === "COMPLETED" || status === "FAILED" || status === "CANCELLED";
  }
}
