// ============================================================
// Phoenix Trace Coverage Graph — Engine
//
// Builds a coverage graph from validated traces:
//   1. Extract transitions from traces
//   2. Build graph nodes (states) and edges (transitions)
//   3. Compare against expected state machine
//   4. Compute metrics (state coverage, transition coverage)
//   5. Detect dead zones (unvisited states, unexercised transitions)
//
// Design rules:
//   - Pure function: traces in → graph report out
//   - No runtime coupling (uses TraceEvent[] only)
//   - Deterministic: same input → same output
//   - Authority-aware: distinguishes policy vs phase vs engine transitions
//
// Pipeline: Traces → extractTransitions() → build graph → detect gaps
//
// Reference: docs/phoenix-invariants.md (I19: graph completeness)
// ============================================================

import type { TraceEvent } from "../../validator/types";
import type {
  Transition,
  GraphEdge,
  GraphNode,
  DeadZone,
  GraphMetrics,
  CoverageGraph,
  CoverageGraphReport,
} from "./types";
import {
  extractTransitions,
  aggregateTransitions,
} from "./transitionExtractor";
import {
  EXPECTED_STATES,
  EXPECTED_TRANSITIONS,
  TRANSITION_DESCRIPTIONS,
  TRANSITION_SEVERITY,
} from "./expectedGraph";

// ── Node Building ─────────────────────────────────────────

/**
 * Build graph nodes from expected states and observed transitions.
 *
 * Each expected state becomes a node. Nodes track visit counts
 * based on how many times the state was observed in transitions.
 */
function buildNodes(observedTransitions: Transition[]): GraphNode[] {
  const visitCounts = new Map<string, number>();

  // Count how many times each state appears as a target (entered)
  for (const t of observedTransitions) {
    visitCounts.set(t.to, (visitCounts.get(t.to) ?? 0) + t.count);
  }

  // START is always visited if any transition exists
  // (it's the implicit initial state)
  const hasAnyTransition = observedTransitions.length > 0;

  return EXPECTED_STATES.map((state) => {
    const visits = state === "START"
      ? (hasAnyTransition ? 1 : 0)
      : (visitCounts.get(state) ?? 0);

    return {
      state,
      visits,
      reached: visits > 0 || (state === "START" && hasAnyTransition),
    };
  });
}

// ── Edge Building ─────────────────────────────────────────

/**
 * Build authority-agnostic edges from observed transitions.
 *
 * Multiple transitions with same (from, to) but different
 * authorities are merged into a single edge.
 */
function buildEdges(transitions: Transition[]): GraphEdge[] {
  const edgeMap = new Map<string, GraphEdge>();

  for (const t of transitions) {
    const key = `${t.from}|${t.to}`;
    const existing = edgeMap.get(key);
    if (existing) {
      existing.count += t.count;
    } else {
      edgeMap.set(key, { from: t.from, to: t.to, count: t.count });
    }
  }

  return Array.from(edgeMap.values());
}

// ── Metrics Computation ───────────────────────────────────

/**
 * Compute graph coverage metrics.
 *
 * State coverage:     visited_states / total_expected_states
 * Transition coverage: exercised_transitions / total_expected_transitions
 *
 * A transition is "exercised" if at least one observed transition
 * matches its (from, to, authority). Authority "*" matches any authority.
 */
function computeMetrics(
  nodes: GraphNode[],
  observedTransitions: Transition[],
  expectedTransitions: readonly ExpectedTransition[]
): GraphMetrics {
  const visitedStates = nodes.filter((n) => n.reached).length;
  const totalStates = nodes.length;

  // Check which expected transitions are exercised
  const exercisedSet = new Set<string>();
  for (const t of observedTransitions) {
    exercisedSet.add(`${t.from}|${t.to}|${t.authority}`);
  }

  let visitedTransitions = 0;
  for (const expected of expectedTransitions) {
    const key = `${expected.from}|${expected.to}|${expected.authority}`;

    if (expected.authority === "*") {
      // Wildcard: any authority matches
      const anyMatch = observedTransitions.some(
        (t) => t.from === expected.from && t.to === expected.to
      );
      if (anyMatch) visitedTransitions++;
    } else if (exercisedSet.has(key)) {
      visitedTransitions++;
    }
  }

  const totalTransitions = expectedTransitions.length;

  return {
    stateCoverage: totalStates > 0 ? visitedStates / totalStates : 0,
    transitionCoverage: totalTransitions > 0 ? visitedTransitions / totalTransitions : 0,
    visitedStates,
    totalStates,
    visitedTransitions,
    totalTransitions,
  };
}

// ── Dead Zone Detection ──────────────────────────────────

/**
 * Detect dead zones: states and transitions never observed.
 *
 * Dead states: expected states that were never reached.
 * Dead transitions: expected transitions that were never exercised.
 *
 * Sorted by severity (high → medium → low).
 */
function detectDeadZones(
  nodes: GraphNode[],
  observedTransitions: Transition[],
  expectedTransitions: readonly ExpectedTransition[]
): DeadZone[] {
  const zones: DeadZone[] = [];

  // Dead states
  for (const node of nodes) {
    if (!node.reached) {
      const severity = node.state === "START" || node.state === "RUNNING"
        ? "high"
        : node.state === "COMPLETED"
          ? "medium"
          : "low";

      zones.push({
        type: "state",
        id: node.state,
        description: `State ${node.state} was never reached`,
        severity,
      });
    }
  }

  // Dead transitions
  const exercisedSet = new Set<string>();
  for (const t of observedTransitions) {
    exercisedSet.add(`${t.from}|${t.to}|${t.authority}`);
  }

  for (const expected of expectedTransitions) {
    const key = `${expected.from}|${expected.to}|${expected.authority}`;
    let exercised = false;

    if (expected.authority === "*") {
      exercised = observedTransitions.some(
        (t) => t.from === expected.from && t.to === expected.to
      );
    } else {
      exercised = exercisedSet.has(key);
    }

    if (!exercised) {
      zones.push({
        type: "transition",
        id: `${expected.from} → ${expected.to} (${expected.authority})`,
        description:
          TRANSITION_DESCRIPTIONS[key] ??
          `Transition ${expected.from} → ${expected.to} never exercised`,
        severity: expected.severity,
      });
    }
  }

  // Sort by severity
  const severityOrder: Record<string, number> = { high: 0, medium: 1, low: 2 };
  zones.sort((a, b) => severityOrder[a.severity] - severityOrder[b.severity]);

  return zones;
}

// ── CoverageGraphEngine ───────────────────────────────────

/**
 * CoverageGraphEngine — builds a coverage graph from traces.
 *
 * The graph decomposes execution into states and transitions,
 * then measures which parts of the state machine have been
 * exercised by validated traces.
 *
 * Unlike path-based coverage (v1), graph coverage detects:
 *   - Dead states (reachable in theory, never reached in practice)
 *   - Dead transitions (possible but never exercised)
 *   - Hot transitions (frequently exercised)
 *
 * @example
 * ```ts
 * const engine = new CoverageGraphEngine();
 * const report = engine.build(validTraces);
 *
 * console.log(`State coverage: ${(report.graph.metrics.stateCoverage * 100).toFixed(0)}%`);
 * console.log(`Transition coverage: ${(report.graph.metrics.transitionCoverage * 100).toFixed(0)}%`);
 *
 * for (const zone of report.graph.deadZones) {
 *   console.warn(`[${zone.type}] ${zone.description}`);
 * }
 * ```
 */
export class CoverageGraphEngine {
  /**
   * Build a coverage graph from validated traces.
   *
   * Pipeline:
   *   1. Extract transitions from each trace
   *   2. Aggregate duplicate transitions
   *   3. Build graph nodes (states) and edges (transitions)
   *   4. Compare against expected state machine
   *   5. Compute metrics and detect dead zones
   *
   * @param traces - Array of validated TraceEvent arrays
   * @returns Complete graph coverage report
   */
  build(traces: TraceEvent[][]): CoverageGraphReport {
    // Phase 1: Extract and aggregate transitions
    const rawTransitions = extractTransitionsFromTraces(traces);
    const transitions = aggregateTransitions(rawTransitions);

    // Phase 2: Build graph structure
    const nodes = buildNodes(transitions);
    const edges = buildEdges(transitions);

    // Phase 3: Compute metrics
    const metrics = computeMetrics(nodes, transitions, EXPECTED_TRANSITIONS);

    // Phase 4: Detect dead zones
    const deadZones = detectDeadZones(nodes, transitions, EXPECTED_TRANSITIONS);

    const graph: CoverageGraph = {
      nodes,
      transitions,
      edges,
      metrics,
      deadZones,
    };

    return {
      totalTraces: traces.length,
      graph,
    };
  }
}

// ── Batch Extraction ──────────────────────────────────────

/**
 * Extract transitions from multiple traces.
 *
 * @param traces - Array of trace event arrays
 * @returns Flat array of all transitions
 */
function extractTransitionsFromTraces(traces: TraceEvent[][]): Transition[] {
  const all: Transition[] = [];
  for (const trace of traces) {
    all.push(...extractTransitions(trace));
  }
  return all;
}
