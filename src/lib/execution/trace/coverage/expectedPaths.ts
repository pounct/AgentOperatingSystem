// ============================================================
// Phoenix Trace Coverage — Expected Paths (v1)
//
// Manually curated set of execution paths that the execution
// model SHOULD be able to produce.
//
// v1: Manual definition based on known execution model behavior.
// v2: Auto-derived from policies + phases + state machine.
//
// Path format matches extractPathSignature() output:
//   "START → RUNNING → STEP → FAIL(policy) → FAILED"
//
// Design rules:
//   - Each path represents a DISTINCT execution scenario
//   - Paths are structural signatures (no business data)
//   - Paths exercise DIFFERENT decisions / transitions
//   - Gaps against this set indicate untested model behavior
//
// Reference: docs/phoenix-invariants.md (I18: coverage completeness)
// ============================================================

// ── Expected Execution Paths ───────────────────────────────

/**
 * The complete set of expected execution paths for v1.
 *
 * Each path exercises a distinct combination of:
 *   - Lifecycle transitions (start, pause, resume, fail, complete)
 *   - Decision authorities (policy, phase, engine)
 *   - Execution actions (continue, pause, fail, retry)
 *
 * Coverage ratio = observed_paths / EXPECTED_PATHS.length
 *
 * Gaps = EXPECTED_PATHS entries not found in any trace.
 */
export const EXPECTED_PATHS: readonly string[] = [
  // ── P1: Direct policy deny (no steps executed) ──────────
  // Policy rejects execution before any phase runs.
  // Critical: validates first-deny-wins gate behavior.
  "START → RUNNING → FAIL(policy) → FAILED",

  // ── P2: Step execution → policy failure ─────────────────
  // Normal execution with one or more steps, terminated by policy.
  // Most common failure path (budget, timeout, rate limit).
  "START → RUNNING → STEP → FAIL(policy) → FAILED",

  // ── P3: Step execution → phase failure ──────────────────
  // A phase itself reports failure (tool error, model error).
  // Validates phase-to-outcome propagation.
  "START → RUNNING → STEP → FAIL(phase) → FAILED",

  // ── P4: Multi-step → phase continue → completion ────────
  // Happy path with explicit phase continue decisions.
  // Validates full execution lifecycle.
  "START → RUNNING → STEP → CONTINUE(phase) → STEP → COMPLETED",

  // ── P5: Engine pause → resume → completion ──────────────
  // Operator-initiated pause and resume.
  // Validates control plane integration.
  "START → RUNNING → PAUSE(engine) → PAUSED → RUNNING → STEP → COMPLETED",

  // ── P6: Engine pause → resume → phase failure ───────────
  // Execution paused by operator, resumed, then fails in phase.
  "START → RUNNING → PAUSE(engine) → PAUSED → RUNNING → STEP → FAIL(phase) → FAILED",

  // ── P7: Phase retry → failure ───────────────────────────
  // A phase requests retry, eventually fails.
  // Validates retry loop behavior.
  "START → RUNNING → STEP → RETRY(phase) → STEP → FAIL(phase) → FAILED",

  // ── P8: Phase retry → success ───────────────────────────
  // A phase requests retry and succeeds on second attempt.
  "START → RUNNING → STEP → RETRY(phase) → STEP → CONTINUE(phase) → STEP → COMPLETED",

  // ── P9: Engine failure during step ───────────────────────
  // Engine itself decides to fail (unrecoverable internal error).
  // Not policy, not phase — engine-authority failure.
  // Validates engine's ability to self-report fatal errors.
  "START → RUNNING → STEP → FAIL(engine) → FAILED",

  // ── P10: Pause → fail (no resume) ────────────────────────
  // Operator pauses execution, then it fails without resuming.
  // Could be timeout, cancellation, or external failure.
  // Validates paused state can transition to terminal.
  "START → RUNNING → PAUSE(engine) → PAUSED → FAILED",
] as const;

// ── Path Descriptions ──────────────────────────────────────

/**
 * Human-readable descriptions for each expected path.
 *
 * Used in coverage reports to explain WHAT each gap represents.
 */
export const EXPECTED_PATH_DESCRIPTIONS: Record<string, string> = {
  [EXPECTED_PATHS[0]]: "Policy denies execution before any phase runs (first-deny-wins gate)",
  [EXPECTED_PATHS[1]]: "One or more steps executed, terminated by policy (budget/timeout/rate)",
  [EXPECTED_PATHS[2]]: "Phase itself reports failure (tool error, model error, unhandled exception)",
  [EXPECTED_PATHS[3]]: "Happy path: multi-step execution with phase continue decisions",
  [EXPECTED_PATHS[4]]: "Operator-initiated pause and resume, then completion",
  [EXPECTED_PATHS[5]]: "Operator-initiated pause, resume, then phase failure",
  [EXPECTED_PATHS[6]]: "Phase requests retry, eventually fails after retry",
  [EXPECTED_PATHS[7]]: "Phase requests retry and succeeds on second attempt",
  [EXPECTED_PATHS[8]]: "Engine itself decides to fail during step (unrecoverable internal error)",
  [EXPECTED_PATHS[9]]: "Operator pauses execution, then it fails without resuming (timeout/cancellation)",
};

// ── Gap Severity Mapping ──────────────────────────────────

/**
 * Default severity for each expected path gap.
 *
 * high:   Missing this path means a critical control flow is untested
 * medium: Important path with architectural significance
 * low:    Edge case or nice-to-have coverage
 */
export const EXPECTED_PATH_SEVERITY: Record<string, "low" | "medium" | "high"> = {
  [EXPECTED_PATHS[0]]: "high",   // P1: first-deny-wins is a core invariant
  [EXPECTED_PATHS[1]]: "high",   // P2: most common failure path
  [EXPECTED_PATHS[2]]: "medium", // P3: phase failure propagation
  [EXPECTED_PATHS[3]]: "high",   // P4: happy path is fundamental
  [EXPECTED_PATHS[4]]: "medium", // P5: control plane integration
  [EXPECTED_PATHS[5]]: "medium", // P6: pause + failure edge case
  [EXPECTED_PATHS[6]]: "medium", // P7: retry loop
  [EXPECTED_PATHS[7]]: "low",    // P8: retry success (nice to have)
  [EXPECTED_PATHS[8]]: "medium", // P9: engine self-failure (important but rare)
  [EXPECTED_PATHS[9]]: "medium", // P10: pause → fail (edge case)
};
