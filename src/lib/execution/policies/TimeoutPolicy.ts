// ============================================================
// Phoenix v10.2 — Timeout Policy
//
// Enforces wall-clock execution timeout.
// Reads execution.startedAt + effective policy.maxRuntimeMs.
// Uses only executionState — no engine, no pipeline.
//
// Priority: 10 (safety — evaluated first)
//
// This is the architecture validation test:
// Can TimeoutPolicy be added without modifying Phase?
// YES → design is valid.
// ============================================================

import type { ExecutionPolicy, PolicyDecision } from "./ExecutionPolicy";
import type { PolicyContext } from "./PolicyContext";
import { DEFAULT_EXECUTION_POLICY } from "../policyEnforcer";

/**
 * TimeoutPolicy — fails executions that exceed wall-clock time.
 *
 * Checks the execution's effective policy (record.policy merged with
 * defaults) for maxRuntimeMs. If the elapsed time since startedAt
 * exceeds the limit, the execution is denied with action "fail".
 *
 * Terminal executions (COMPLETED, FAILED, CANCELLED) are always allowed
 * — no point blocking something that's already done.
 */
export class TimeoutPolicy implements ExecutionPolicy {
  readonly name = "timeout";
  readonly priority = 10;

  evaluate(executionId: string, ctx: PolicyContext): PolicyDecision {
    const record = ctx.executionState.get(executionId);
    if (!record) return { allow: true };

    // Terminal states — always allow (already done)
    if (this.isTerminal(record.status)) return { allow: true };

    // Not started yet — no runtime to measure
    if (!record.startedAt) return { allow: true };

    // Compute effective maxRuntimeMs (per-execution override or default)
    const maxRuntime = record.policy?.maxRuntimeMs ?? DEFAULT_EXECUTION_POLICY.maxRuntimeMs;
    const elapsed = Date.now() - record.startedAt;

    if (elapsed > maxRuntime) {
      return {
        allow: false,
        reason: `execution timeout: ${Math.round(elapsed / 1000)}s exceeded ${Math.round(maxRuntime / 1000)}s limit`,
        action: "fail",
      };
    }

    return { allow: true };
  }

  private isTerminal(status: string): boolean {
    return status === "COMPLETED" || status === "FAILED" || status === "CANCELLED";
  }
}
