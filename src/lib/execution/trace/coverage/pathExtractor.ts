// ============================================================
// Phoenix Trace Coverage — Path Extractor
//
// Converts a trace (TraceEvent[]) into a canonical path signature.
//
// The signature captures only structural transitions:
//   - Lifecycle events → START, PAUSED, RUNNING, FAILED, COMPLETED
//   - Step events      → STEP (collapsed: started + completed = 1 token)
//   - Outcome events   → ACTION(AUTHORITY) e.g. FAIL(policy)
//   - Mutation events  → MUTATION (optional, off by default)
//
// Design rules:
//   - Deterministic: same input → same output (always)
//   - Structural: no business data in signature
//   - Canonical: normalized form suitable for comparison
//   - Configurable: mutations can be toggled
//
// Reference: docs/phoenix-invariants.md (I18: coverage completeness)
// ============================================================

import type { TraceEvent } from "../validator/types";
import type { PathExtractionOptions } from "./types";

// ── Defaults ───────────────────────────────────────────────

const DEFAULT_OPTIONS: Required<PathExtractionOptions> = {
  includeMutations: false,
  deduplicateConsecutive: true,
};

// ── Lifecycle Event → State Token ─────────────────────────

/**
 * Maps lifecycle event types to state tokens.
 *
 * Only TERMINAL lifecycle events produce state tokens.
 * Intermediate events (execution.started → START) are handled separately.
 * State change events (execution.state) use their payload.state value.
 */
function lifecycleToken(eventType: string): string | null {
  switch (eventType) {
    case "execution.started":
    case "execution.created":
      return "START";
    case "execution.failed":
    case "execution.cancelled":
      return "FAILED";
    case "execution.completed":
      return "COMPLETED";
    case "execution.paused":
      return "PAUSED";
    case "execution.resumed":
      return null; // Handled via execution.state event
    default:
      return null;
  }
}

// ── Step Event Normalization ──────────────────────────────

/**
 * Normalizes step events into STEP tokens.
 *
 * step.started  → STEP
 * step.completed → STEP (will be deduplicated if consecutive)
 * step.failed    → STEP_FAILED
 * step.retrying  → null (retry is captured via outcome, not step)
 */
function stepToken(eventType: string): string | null {
  switch (eventType) {
    case "step.started":
    case "step.completed":
    case "step.created":
      return "STEP";
    case "step.failed":
      return "STEP_FAILED";
    default:
      return null;
  }
}

// ── Outcome Token ─────────────────────────────────────────

/**
 * Converts an execution.outcome event into a decision token.
 *
 * Format: ACTION(AUTHORITY)
 * Examples: FAIL(policy), CONTINUE(phase), RETRY(phase), PAUSE(engine)
 *
 * If payload is malformed, returns null (corruption, not path data).
 */
function outcomeToken(event: TraceEvent): string | null {
  if (event.type !== "execution.outcome") return null;

  const payload = event.payload;
  if (!payload) return null;

  const action = payload.action;
  const authority = payload.authority;

  if (typeof action !== "string" || typeof authority !== "string") return null;

  return `${String(action).toUpperCase()}(${String(authority)})`;
}

// ── Token Extraction ──────────────────────────────────────

/**
 * Extract raw tokens from a trace event.
 *
 * Returns an array of tokens (usually 0 or 1 per event).
 * Some events produce no token (e.g. model.*, memory.*, tool.* — informational).
 */
function extractTokens(event: TraceEvent, options: Required<PathExtractionOptions>): string[] {
  const tokens: string[] = [];

  // 1. Lifecycle terminal events
  const lifecycle = lifecycleToken(event.type);
  if (lifecycle) {
    tokens.push(lifecycle);
  }

  // 2. State change events (execution.state with payload.state)
  if (event.type === "execution.state") {
    const state = event.payload?.state;
    if (typeof state === "string") {
      tokens.push(state.toUpperCase());
    }
  }

  // 3. Step events (collapsed)
  const step = stepToken(event.type);
  if (step) {
    tokens.push(step);
  }

  // 4. Outcome events (decisions)
  const outcome = outcomeToken(event);
  if (outcome) {
    tokens.push(outcome);
  }

  // 5. Mutation events (optional)
  if (options.includeMutations && event.type === "execution.mutation") {
    tokens.push("MUTATION");
  }

  return tokens;
}

// ── Deduplication ─────────────────────────────────────────

/**
 * Collapse consecutive identical tokens.
 *
 * Example: ["STEP", "STEP", "FAIL(policy)"] → ["STEP", "FAIL(policy)"]
 *
 * This handles the common case where step.started and step.completed
 * appear consecutively. With deduplication, they collapse to a single STEP.
 */
function deduplicate(tokens: string[]): string[] {
  if (tokens.length === 0) return tokens;

  const result: string[] = [tokens[0]];
  for (let i = 1; i < tokens.length; i++) {
    if (tokens[i] !== tokens[i - 1]) {
      result.push(tokens[i]);
    }
  }
  return result;
}

// ── Public API ─────────────────────────────────────────────

/**
 * Extract a canonical path signature from a trace.
 *
 * The signature is a deterministic, structural representation
 * of the execution path. Same trace always produces same signature.
 *
 * Format: "START → RUNNING → STEP → FAIL(policy) → FAILED"
 *
 * @param events  - Ordered trace events (sorted by sequence)
 * @param options - Extraction options (mutations, deduplication)
 * @returns Canonical path signature, or "EMPTY" if no structural events
 *
 * @example
 * ```ts
 * const sig = extractPathSignature(trace);
 * // "START → RUNNING → STEP → FAIL(policy) → FAILED"
 *
 * const detailed = extractPathSignature(trace, { includeMutations: true });
 * // "START → RUNNING → MUTATION → STEP → MUTATION → FAIL(policy) → FAILED → MUTATION"
 * ```
 */
export function extractPathSignature(
  events: TraceEvent[],
  options?: PathExtractionOptions
): PathSignature {
  const opts = { ...DEFAULT_OPTIONS, ...options };
  const rawTokens: string[] = [];

  for (const event of events) {
    const tokens = extractTokens(event, opts);
    rawTokens.push(...tokens);
  }

  let tokens = rawTokens;

  if (opts.deduplicateConsecutive) {
    tokens = deduplicate(tokens);
  }

  return tokens.length > 0 ? tokens.join(" → ") : "EMPTY";
}

/**
 * Extract path signatures from multiple traces.
 *
 * Convenience function for batch processing.
 *
 * @param traces  - Array of trace event arrays
 * @param options - Extraction options (applied to all traces)
 * @returns Array of path signatures (one per trace)
 */
export function extractPathSignatures(
  traces: TraceEvent[][],
  options?: PathExtractionOptions
): PathSignature[] {
  return traces.map((trace) => extractPathSignature(trace, options));
}
