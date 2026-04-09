// ============================================================
// Phoenix v10.2 — Execution Policy Contract
//
// The governance layer between Engine and Pipeline.
// Policies don't control the pipeline — they govern execution.
//
// Architecture:
//   Engine → PolicyManager.evaluateAll() → Pipeline.run()
//   Policies read state, decide, Engine enforces.
//
// Design rules:
//   - Policies NEVER throw — always return PolicyDecision
//   - Policies NEVER mutate state directly (except via lifecycle)
//   - Policies use ONLY PhaseServices seams (zero new deps)
//   - Priority determines evaluation order (lower = earlier)
//
// This interface is stable. New policies = register(policy).
// ============================================================

// ── Policy Decision ─────────────────────────────────────────

/**
 * Action to take when a policy denies execution.
 *
 * - `"fail"`   → engine fails the execution immediately
 * - `"pause"`  → engine pauses the execution (human review)
 * - `"retry"`  → engine may retry (future: retry with backoff)
 */
export type PolicyDenyAction = "fail" | "pause" | "retry";

/**
 * Result of a policy evaluation.
 *
 * Policies ALWAYS return a decision object — never throw.
 * This keeps the runtime predictable even when policies fail.
 *
 * @example
 * ```ts
 * // Allow — execution can proceed
 * { allow: true }
 *
 * // Deny — execution must stop
 * { allow: false, reason: "timeout exceeded", action: "fail" }
 * ```
 */
export type PolicyDecision =
  | { readonly allow: true }
  | {
      readonly allow: false;
      readonly reason: string;
      readonly action?: PolicyDenyAction;
    };

// ── Execution Policy Interface ──────────────────────────────

/**
 * ExecutionPolicy — a pluggable governance rule.
 *
 * Each policy evaluates whether an execution is allowed to continue.
 * Policies are stateless evaluators — they read state, decide,
 * and the Engine enforces the decision.
 *
 * The priority field determines evaluation order within
 * PolicyManager. Lower values are evaluated first.
 * Typical priority ranges:
 *   0–49:   Safety policies (timeout, circuit breaker)
 *   50–99:  Resource policies (budget, steps)
 *   100–149: Quality policies (retry depth, reflection limit)
 *
 * Implementation rules:
 *   - MUST NOT throw — always return PolicyDecision
 *   - MUST NOT mutate state directly
 *   - MUST use only PolicyContext facades (never Engine)
 *   - SHOULD be fast (evaluated on every tick)
 *
 * @example
 * ```ts
 * class TimeoutPolicy implements ExecutionPolicy {
 *   readonly name = "timeout";
 *   readonly priority = 10;
 *   evaluate(executionId: string, ctx: PolicyContext): PolicyDecision {
 *     const record = ctx.executionState.get(executionId);
 *     if (!record?.startedAt) return { allow: true };
 *     const elapsed = Date.now() - record.startedAt;
 *     if (elapsed > maxRuntime) {
 *       return { allow: false, reason: "execution timeout", action: "fail" };
 *     }
 *     return { allow: true };
 *   }
 * }
 * ```
 */
export interface ExecutionPolicy {
  /** Unique policy name (for observability, deduplication, removal) */
  readonly name: string;

  /**
   * Evaluation priority (lower = evaluated first).
   *
   * Used by PolicyManager to sort policies before evaluation.
   * First deny wins — remaining policies are skipped.
   */
  readonly priority: number;

  /**
   * Evaluate whether an execution is allowed to continue.
   *
   * MUST NOT throw. MUST NOT mutate state.
   * Uses only PolicyContext facades.
   *
   * @param executionId - The execution to evaluate
   * @param ctx - Policy context (PhaseServices facades)
   * @returns Policy decision (allow or deny with reason + action)
   */
  evaluate(
    executionId: string,
    ctx: import("./PolicyContext").PolicyContext
  ): PolicyDecision | Promise<PolicyDecision>;
}
