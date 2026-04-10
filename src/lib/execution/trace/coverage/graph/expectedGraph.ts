// ============================================================
// Phoenix Trace Coverage Graph — Expected Transitions
//
// The execution state machine: states + transitions that the
// model SHOULD be able to produce.
//
// States:
//   START → RUNNING → COMPLETED
//                → FAILED
//                → PAUSED → RUNNING
//
// v1: Manual definition based on known state machine.
// v2: Auto-derived from ExecutionStatus union type + lifecycle rules.
//
// Design rules:
//   - Each transition represents a DISTINCT state change
//   - Authority "*" = any authority is acceptable
//   - Transitions are directed (from → to)
//   - States are abstract (no business semantics)
//
// Reference: docs/phoenix-invariants.md (I19: graph completeness)
// ============================================================

import type { ExpectedTransition } from "./types";

// ── Expected States ───────────────────────────────────────

/**
 * All expected states in the execution state machine.
 *
 * START is the implicit initial state before execution begins.
 * Terminal states: COMPLETED, FAILED.
 */
export const EXPECTED_STATES: readonly string[] = [
  "START",
  "RUNNING",
  "PAUSED",
  "COMPLETED",
  "FAILED",
] as const;

// ── Expected Transitions ──────────────────────────────────

/**
 * All expected transitions in the execution state machine.
 *
 * Each transition defines:
 *   - from: source state
 *   - to: target state
 *   - authority: who can trigger this ("*" = any authority)
 *   - description: what this transition represents
 *   - severity: risk if never exercised
 *
 * Transitions are the atomic units of graph coverage.
 * Coverage ratio = exercised / expected.
 */
export const EXPECTED_TRANSITIONS: readonly ExpectedTransition[] = [
  // ── Initialization ─────────────────────────────────────
  {
    from: "START",
    to: "RUNNING",
    authority: "engine",
    description: "Execution starts: initial state → running",
    severity: "high",
  },

  // ── Normal completion ──────────────────────────────────
  {
    from: "RUNNING",
    to: "COMPLETED",
    authority: "engine",
    description: "Execution completes successfully (engine decides)",
    severity: "high",
  },
  {
    from: "RUNNING",
    to: "COMPLETED",
    authority: "phase",
    description: "Phase signals execution complete (all work done)",
    severity: "high",
  },

  // ── Failure paths ──────────────────────────────────────
  {
    from: "RUNNING",
    to: "FAILED",
    authority: "policy",
    description: "Policy denies execution (budget, timeout, rate limit)",
    severity: "high",
  },
  {
    from: "RUNNING",
    to: "FAILED",
    authority: "phase",
    description: "Phase reports failure (tool error, model error)",
    severity: "medium",
  },
  {
    from: "RUNNING",
    to: "FAILED",
    authority: "engine",
    description: "Engine fails execution (unrecoverable error)",
    severity: "medium",
  },

  // ── Pause/Resume (control plane) ───────────────────────
  {
    from: "RUNNING",
    to: "PAUSED",
    authority: "engine",
    description: "Operator pauses execution (control plane)",
    severity: "medium",
  },
  {
    from: "PAUSED",
    to: "RUNNING",
    authority: "engine",
    description: "Operator resumes paused execution",
    severity: "medium",
  },

  // ── Pause → Terminal ───────────────────────────────────
  {
    from: "PAUSED",
    to: "FAILED",
    authority: "*",
    description: "Paused execution fails (timeout, cancellation, operator decision)",
    severity: "low",
  },

  // ── Phase intermediate decisions ───────────────────────
  {
    from: "RUNNING",
    to: "RUNNING",
    authority: "phase",
    description: "Phase continues or retries (self-loop, work in progress)",
    severity: "medium",
  },
] as const;

// ── Transition Descriptions (lookup) ─────────────────────

/**
 * Human-readable descriptions for each expected transition.
 * Key format: "FROM|TO|AUTHORITY"
 */
export const TRANSITION_DESCRIPTIONS: Record<string, string> = {};
for (const t of EXPECTED_TRANSITIONS) {
  const key = `${t.from}|${t.to}|${t.authority}`;
  TRANSITION_DESCRIPTIONS[key] = t.description;
}

// ── Transition Severity (lookup) ─────────────────────────

/**
 * Default severity for transition gaps.
 * Key format: "FROM|TO|AUTHORITY"
 */
export const TRANSITION_SEVERITY: Record<string, "low" | "medium" | "high"> = {};
for (const t of EXPECTED_TRANSITIONS) {
  const key = `${t.from}|${t.to}|${t.authority}`;
  TRANSITION_SEVERITY[key] = t.severity;
}
