// ============================================================
// Phoenix Trace Coverage Graph — Transition Extractor
//
// Extracts state transitions from trace events.
//
// A transition is: "state was X, then state became Y, authorized by Z"
//
// Source events:
//   - execution.started       → START (initial state)
//   - execution.state         → state changes (running, paused, ...)
//   - execution.completed     → COMPLETED
//   - execution.failed        → FAILED
//   - execution.outcome       → provides authority for next transition
//   - execution.paused        → PAUSED
//
// Design rules:
//   - Deterministic: same trace → same transitions
//   - Authority-aware: captures WHO triggered the transition
//   - Order-preserving: transitions are in trace order
//   - No business data: only states and authorities
//
// Reference: docs/phoenix-invariants.md (I19: graph completeness)
// ============================================================

import type { TraceEvent } from "../../validator/types";
import type { Transition } from "./types";

// ── State Resolution ──────────────────────────────────────

/**
 * Resolve a trace event to its corresponding state.
 *
 * Returns uppercase state name, or null if event doesn't
 * represent a state.
 */
function resolveState(event: TraceEvent): string | null {
  switch (event.type) {
    case "execution.started":
    case "execution.created":
      return "START";

    case "execution.completed":
      return "COMPLETED";

    case "execution.failed":
    case "execution.cancelled":
      return "FAILED";

    case "execution.paused":
      return "PAUSED";

    case "execution.state":
      return resolvePayloadState(event);

    default:
      return null;
  }
}

function resolvePayloadState(event: TraceEvent): string | null {
  const state = event.payload?.state;
  if (typeof state === "string") {
    return state.toUpperCase();
  }
  return null;
}

// ── Authority Resolution ─────────────────────────────────

/**
 * Resolve the authority for a state transition.
 *
 * Uses the most recent execution.outcome event to determine
 * who authorized the transition. Falls back to "engine" for
 * lifecycle events without an explicit outcome.
 */
function resolveAuthority(event: TraceEvent, lastOutcome: TraceEvent | null): string {
  // Initialization events are engine-authority
  if (event.type === "execution.started" || event.type === "execution.created") {
    return "engine";
  }

  // Pause is engine-authority (control plane decision)
  if (event.type === "execution.paused") {
    return "engine";
  }

  // execution.state events representing initialization (START → RUNNING)
  // are engine-authority (the engine starts the execution)
  if (event.type === "execution.state") {
    const state = event.payload?.state;
    if (typeof state === "string" && state.toLowerCase() === "running") {
      return "engine";
    }
  }

  // For all other events, use the most recent outcome's authority.
  // This correctly attributes:
  //   - RUNNING → FAILED (policy) when policy denies
  //   - RUNNING → FAILED (phase) when phase fails
  //   - RUNNING → FAILED (engine) when engine fails directly
  //   - RUNNING → COMPLETED (engine) when engine completes
  if (lastOutcome) {
    const authority = lastOutcome.payload?.authority;
    if (typeof authority === "string") {
      return authority;
    }
  }

  // completion/cancellation/failure without explicit outcome = engine
  if (
    event.type === "execution.completed" ||
    event.type === "execution.failed" ||
    event.type === "execution.cancelled"
  ) {
    return "engine";
  }

  // Default: system (implicit transition)
  return "system";
}

// ── Public API ─────────────────────────────────────────────

/**
 * Extract transitions from a single trace.
 *
 * Walks through events in order, resolving states and authorities.
 * Each state change produces a Transition{from, to, authority}.
 *
 * Special case: execution.started has no "from" state — it uses "START"
 * as both from and to (self-transition marking initialization).
 *
 * @param events - Ordered trace events (sorted by sequence)
 * @returns Array of transitions in execution order
 *
 * @example
 * ```ts
 * const transitions = extractTransitions(trace);
 * // [
 * //   { from: "START", to: "RUNNING", authority: "engine", count: 1 },
 * //   { from: "RUNNING", to: "PAUSED", authority: "engine", count: 1 },
 * //   ...
 * // ]
 * ```
 */
export function extractTransitions(events: TraceEvent[]): Transition[] {
  const transitions: Transition[] = [];
  let currentState: string | null = null;
  let lastOutcome: TraceEvent | null = null;

  for (const event of events) {
    // Track most recent outcome for authority resolution
    if (event.type === "execution.outcome") {
      lastOutcome = event;
    }

    const newState = resolveState(event);
    if (newState === null) continue;

    // First state ever seen: initialization transition
    if (currentState === null) {
      // execution.started → RUNNING (or execution.state: running)
      // We model this as START → RUNNING
      if (event.type === "execution.started" || event.type === "execution.created") {
        // The state event (running) will come next; for now just set state
        currentState = "START";
        continue;
      }

      // Direct state event (e.g. execution.state: running)
      currentState = newState;
      continue;
    }

    // State change detected: emit transition
    if (newState !== currentState) {
      const authority = resolveAuthority(event, lastOutcome);
      transitions.push({
        from: currentState,
        to: newState,
        authority,
        count: 1,
      });
      currentState = newState;
    }
  }

  return transitions;
}

/**
 * Extract transitions from multiple traces.
 *
 * Convenience function for batch processing.
 *
 * @param traces - Array of trace event arrays
 * @returns Flat array of all transitions across all traces
 */
export function extractTransitionsFromTraces(traces: TraceEvent[][]): Transition[] {
  const all: Transition[] = [];
  for (const trace of traces) {
    all.push(...extractTransitions(trace));
  }
  return all;
}

/**
 * Aggregate transitions by (from, to, authority) tuple.
 *
 * Combines duplicate transitions (same from/to/authority)
 * by summing their counts.
 *
 * @param transitions - Flat list of transitions (possibly with duplicates)
 * @returns Deduplicated transitions with aggregated counts
 */
export function aggregateTransitions(transitions: Transition[]): Transition[] {
  const map = new Map<string, Transition>();

  for (const t of transitions) {
    const key = `${t.from}|${t.to}|${t.authority}`;
    const existing = map.get(key);
    if (existing) {
      existing.count += t.count;
    } else {
      map.set(key, { ...t });
    }
  }

  return Array.from(map.values());
}
