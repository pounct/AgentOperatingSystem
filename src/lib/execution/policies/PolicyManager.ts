// ============================================================
// Phoenix v10.2 — Policy Manager
//
// Orchestrates policy evaluation for the governance layer.
//
// Architecture:
//   Engine → PolicyManager.evaluateAll() → Pipeline.run()
//
// Design:
//   - Policies sorted by priority before each evaluation
//   - First deny wins (remaining policies skipped)
//   - Cache invalidation on register/remove
//   - Simple, predictable, stable
//
// Adding a new policy = register(policy). Zero interface changes.
// ============================================================

import type { ExecutionPolicy, PolicyDecision } from "./ExecutionPolicy";
import type { PolicyContext } from "./PolicyContext";

/**
 * PolicyManager — orchestrates policy evaluation.
 *
 * Evaluates all registered policies in priority order.
 * First deny wins — remaining policies are NOT evaluated.
 * This is by design: if timeout says "fail", budget
 * doesn't need to check.
 *
 * @example
 * ```ts
 * const manager = new PolicyManager()
 *   .register(new TimeoutPolicy())
 *   .register(new BudgetPolicy())
 *   .register(new RetryPolicy());
 *
 * const decision = await manager.evaluateAll(executionId, ctx);
 * if (!decision.allow) {
 *   // Handle denied execution
 * }
 * ```
 */
export class PolicyManager {
  private policies: ExecutionPolicy[] = [];
  private sortedCache: ExecutionPolicy[] | null = null;

  /**
   * Register a policy.
   *
   * @param policy - The policy to register
   * @returns this (for chaining)
   */
  register(policy: ExecutionPolicy): this {
    this.policies.push(policy);
    this.sortedCache = null; // invalidate sort cache
    return this;
  }

  /**
   * Remove all policies with the given name.
   *
   * @param name - Policy name to remove
   * @returns this (for chaining)
   */
  remove(name: string): this {
    this.policies = this.policies.filter((p) => p.name !== name);
    this.sortedCache = null; // invalidate sort cache
    return this;
  }

  /**
   * Check if a policy with the given name is registered.
   *
   * @param name - Policy name to check
   * @returns True if a policy with this name exists
   */
  has(name: string): boolean {
    return this.policies.some((p) => p.name === name);
  }

  /**
   * Get all registered policy names (sorted by priority).
   *
   * @returns Array of policy names in evaluation order
   */
  listPolicies(): string[] {
    return this.getSortedPolicies().map((p) => p.name);
  }

  /**
   * Get the number of registered policies.
   */
  get count(): number {
    return this.policies.length;
  }

  /**
   * Evaluate all policies for an execution.
   *
   * Policies are evaluated in priority order (lowest first).
   * First deny wins — remaining policies are skipped.
   * If all policies allow, returns { allow: true }.
   *
   * Policies that throw are treated as { allow: true } —
   * a broken policy must never block the runtime.
   * Errors are logged but do not affect the decision.
   *
   * @param executionId - The execution to evaluate
   * @param ctx - Policy context (PhaseServices facades)
   * @returns The first deny decision, or { allow: true }
   */
  async evaluateAll(
    executionId: string,
    ctx: PolicyContext
  ): Promise<PolicyDecision> {
    const policies = this.getSortedPolicies();

    for (const policy of policies) {
      try {
        const decision = await policy.evaluate(executionId, ctx);
        if (!decision.allow) {
          return decision;
        }
      } catch (err) {
        // A broken policy MUST NEVER block the runtime.
        // Log and continue to next policy.
        const { runtimeLog } = await import("@/lib/runtime-supervisor");
        runtimeLog("error", `Policy "${policy.name}" threw during evaluation: ${err instanceof Error ? err.message : String(err)}`, {
          component: "PolicyManager",
          policy: policy.name,
          executionId,
        });
      }
    }

    return { allow: true };
  }

  // ── Internal: sorted policies ──

  private getSortedPolicies(): ExecutionPolicy[] {
    if (!this.sortedCache) {
      this.sortedCache = [...this.policies].sort(
        (a, b) => a.priority - b.priority
      );
    }
    return this.sortedCache;
  }
}
