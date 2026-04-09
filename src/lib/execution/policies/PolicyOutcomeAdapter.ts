// ============================================================
// Phoenix v10.3 — Policy Outcome Adapter
//
// Maps PolicyDecision → ExecutionOutcome.
//
// Policies remain unchanged. This adapter normalizes their
// output into the unified decision model.
//
// Authority rule:
//   Policy outcomes always have authority: "policy"
//   → Engine is the one who applies the lifecycle transition
// ============================================================

import type { PolicyDecision } from "./ExecutionPolicy";
import type { ExecutionOutcome } from "../ExecutionOutcome";

/**
 * Convert a PolicyDecision to an ExecutionOutcome.
 *
 * This adapter normalizes the governance layer's output into
 * the unified decision model. Policies remain unchanged —
 * they still return PolicyDecision. The engine translates
 * via this adapter before applying.
 *
 * @param decision - The policy evaluation result
 * @returns Normalized execution outcome with authority: "policy"
 *
 * @example
 * ```ts
 * // Policy allows
 * policyToOutcome({ allow: true })
 * // → { action: "continue", authority: "policy" }
 *
 * // Policy denies with fail
 * policyToOutcome({ allow: false, reason: "timeout", action: "fail" })
 * // → { action: "fail", authority: "policy", reason: "timeout" }
 * ```
 */
export function policyToOutcome(decision: PolicyDecision): ExecutionOutcome {
  if (decision.allow) {
    return {
      action: "continue",
      authority: "policy",
    };
  }

  return {
    action: decision.action ?? "fail",
    authority: "policy",
    reason: decision.reason,
  };
}
