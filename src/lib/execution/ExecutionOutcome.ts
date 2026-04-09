// ============================================================
// Phoenix v10.3 — Execution Outcome (Unified Decision Model)
//
// The single decision type for all execution authority sources.
// Policies, phases, and the engine all produce ExecutionOutcome.
// The engine is the sole consumer — it applies outcomes to
// lifecycle transitions.
//
// Architecture:
//   PolicyDecision → ExecutionOutcome
//   PhaseResult    → ExecutionOutcome
//   Engine actions → ExecutionOutcome
//   Engine.applyOutcome() → lifecycle transition
//
// This introduces a unified decision vocabulary WITHOUT
// modifying any existing contracts (Phase, Pipeline, Policy).
//
// Design rule: Single Execution Authority.
//   - Policies PROPOSE constraints
//   - Phases PROPOSE actions
//   - Engine DECIDES (applies outcome)
//
// v10.3: Outcome is observational for phases (they still mutate
// via facades). In v11+, phases return outcomes instead of
// mutating, and applyOutcome becomes sole enforcement point.
//
// This prevents Split Authority Problem: multiple components
// independently deciding execution state without arbitration.
// ============================================================

// ── Execution Authority ──────────────────────────────────────

/**
 * Which component produced this execution outcome.
 *
 * Used for:
 *   - Observability (who decided what)
 *   - Priority arbitration (future v10.4)
 *   - Debugging execution decisions
 *   - Explainability ("why did this execution pause?")
 */
export type ExecutionAuthority =
  | "policy"
  | "phase"
  | "engine";

// ── Execution Action ────────────────────────────────────────

/**
 * The action to apply to an execution.
 *
 * - `"continue"` → execution proceeds (no lifecycle change)
 * - `"pause"`    → execution transitions to PAUSED (recoverable)
 * - `"fail"`     → execution transitions to FAILED (terminal)
 * - `"retry"`    → execution schedules a retry (future: backoff)
 */
export type ExecutionAction =
  | "continue"
  | "pause"
  | "fail"
  | "retry";

// ── Execution Outcome ───────────────────────────────────────

/**
 * ExecutionOutcome — the unified decision model for Phoenix.
 *
 * All execution authority sources (policies, phases, engine)
 * produce this type. The engine's `applyOutcome()` method is
 * the SOLE consumer — it translates outcomes into lifecycle
 * transitions.
 *
 * This introduces Single Execution Authority:
 *   - Multiple sources can propose actions
 *   - Only the engine applies them
 *   - One decision model, one truth
 *
 * @example
 * ```ts
 * // Policy denies execution
 * { action: "fail", authority: "policy", reason: "budget exceeded" }
 *
 * // Phase completes execution
 * { action: "continue", authority: "phase", reason: "plan completed" }
 *
 * // Phase requests pause for human review
 * { action: "pause", authority: "phase", reason: "retry depth exhausted" }
 *
 * // Engine decides to continue
 * { action: "continue", authority: "engine" }
 * ```
 */
export interface ExecutionOutcome {
  /** The action to apply to the execution */
  readonly action: ExecutionAction;

  /** Which component produced this decision */
  readonly authority: ExecutionAuthority;

  /** Human-readable reason for observability and debugging */
  readonly reason?: string;

  /** Structured metadata for richer context (policy name, tokens, etc.) */
  readonly metadata?: Record<string, unknown>;
}
