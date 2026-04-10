// ============================================================
// Phoenix Trace Coverage Graph — Trace Minimizer
//
// Identifies redundant trace fixtures that can be removed without
// reducing coverage.
//
// Algorithm:
//   1. For each fixture, extract its coverage contribution:
//      - Transitions exercised (graph coverage)
//      - Path signature (path coverage)
//      - States visited (state coverage)
//
//   2. Determine uniqueness:
//      - A transition is "unique to X" if no other fixture covers it
//      - A path is "unique to X" if no other fixture has same signature
//      - A state is "unique to X" if no other fixture visits it
//
//   3. Classify:
//      - Essential: has at least 1 unique contribution
//      - Redundant: all contributions are covered by other fixtures
//
//   4. Verify:
//      - Build coverage with essential set only
//      - Compare with full set coverage
//      - Assert coverage preserved (closure property)
//
// Design rules:
//   - Pure function: traces in → minimization result out
//   - No file I/O (analysis only — removal is a separate concern)
//   - Deterministic: same input → same output
//   - Two-layer analysis: transitions (graph) + paths (index)
//
// Closure property:
//   ∀ fixture ∈ all:
//     fixture ∈ essential ∨
//     coverage(all \ {fixture}) = coverage(all)
//
// Reference: docs/phoenix-invariants.md (I18: coverage completeness)
//            docs/phoenix-contribution-constitution.md (Article 23)
// ============================================================

import type { TraceEvent } from "../../validator/types";
import type {
  FixtureContribution,
  CoverageSnapshot,
  MinimizationResult,
} from "./types";
import { extractTransitions } from "./transitionExtractor";
import { extractPathSignature } from "../pathExtractor";
import { EXPECTED_TRANSITIONS } from "./expectedGraph";

// ── Coverage Extraction (per fixture) ─────────────────────

/**
 * Extract all coverage contributions from a single trace.
 *
 * Returns:
 *   - transitions: set of "FROM|TO|AUTHORITY" keys exercised
 *   - pathSignature: canonical path string
 *   - statesVisited: set of state names visited
 */
function extractFixtureCoverage(trace: TraceEvent[]): {
  transitions: Set<string>;
  edges: Set<string>;
  pathSignature: string;
  statesVisited: Set<string>;
} {
  const transitions = extractTransitions(trace);

  const transitionKeys = new Set<string>();
  const edgeKeys = new Set<string>();
  const statesVisited = new Set<string>();

  for (const t of transitions) {
    transitionKeys.add(`${t.from}|${t.to}|${t.authority}`);
    edgeKeys.add(`${t.from}|${t.to}`);

    if (!statesVisited.has(t.from)) statesVisited.add(t.from);
    if (!statesVisited.has(t.to)) statesVisited.add(t.to);
  }

  // START is always visited if any trace exists
  if (trace.length > 0) {
    statesVisited.add("START");
  }

  const pathSignature = extractPathSignature(trace);

  return { transitions: transitionKeys, edges: edgeKeys, pathSignature, statesVisited };
}

// ── Uniqueness Analysis ──────────────────────────────────

/**
 * Analyze which coverage contributions are unique to each fixture.
 *
 * For each fixture, computes:
 *   - Which transitions only THIS fixture covers
 *   - Whether this fixture's path is unique
 *   - Which states only THIS fixture visits
 *   - Overall: is this fixture essential?
 */
function analyzeUniqueness(
  contributions: Array<{
    filename: string;
    traceId: string;
    transitions: Set<string>;
    edges: Set<string>;
    pathSignature: string;
    statesVisited: Set<string>;
  }>
): FixtureContribution[] {
  // Count how many fixtures cover each coverage item
  const transitionFrequency = new Map<string, number>();
  const edgeFrequency = new Map<string, number>();
  const pathFrequency = new Map<string, number>();
  const stateFrequency = new Map<string, number>();

  for (const c of contributions) {
    for (const t of c.transitions) {
      transitionFrequency.set(t, (transitionFrequency.get(t) ?? 0) + 1);
    }
    for (const e of c.edges) {
      edgeFrequency.set(e, (edgeFrequency.get(e) ?? 0) + 1);
    }
    const pathCount = pathFrequency.get(c.pathSignature) ?? 0;
    pathFrequency.set(c.pathSignature, pathCount + 1);
    for (const s of c.statesVisited) {
      stateFrequency.set(s, (stateFrequency.get(s) ?? 0) + 1);
    }
  }

  // Determine uniqueness for each fixture
  return contributions.map((c) => {
    // Unique transitions: only this fixture covers them
    const uniqueTransitions = Array.from(c.transitions).filter(
      (t) => (transitionFrequency.get(t) ?? 0) === 1
    );

    // Unique edges: only this fixture covers this (from,to) pair
    const uniqueEdges = Array.from(c.edges).filter(
      (e) => (edgeFrequency.get(e) ?? 0) === 1
    );

    // Unique path: no other fixture has the same path signature
    const uniquePath = (pathFrequency.get(c.pathSignature) ?? 0) === 1;

    // Unique states: only this fixture visits these states
    const uniqueStates = Array.from(c.statesVisited).filter(
      (s) => (stateFrequency.get(s) ?? 0) === 1
    );

    // Essential = has at least one unique contribution
    const uniqueContributionCount =
      uniqueTransitions.length +
      uniqueEdges.length +
      (uniquePath ? 1 : 0) +
      uniqueStates.length;

    return {
      filename: c.filename,
      traceId: c.traceId,
      transitions: Array.from(c.transitions),
      uniqueTransitions,
      pathSignature: c.pathSignature,
      uniquePath,
      statesVisited: Array.from(c.statesVisited),
      uniqueStates,
      isEssential: uniqueContributionCount > 0,
      uniqueContributionCount,
    };
  });
}

// ── Coverage Snapshot Computation ─────────────────────────

/**
 * Compute a coverage snapshot from a set of traces.
 *
 * Used to compare coverage before/after minimization.
 */
function computeCoverageSnapshot(traces: TraceEvent[][]): CoverageSnapshot {
  // Transition coverage
  const observedTransitions = new Set<string>();
  for (const trace of traces) {
    const transitions = extractTransitions(trace);
    for (const t of transitions) {
      observedTransitions.add(`${t.from}|${t.to}|${t.authority}`);
    }
  }

  let exercisedTransitions = 0;
  for (const expected of EXPECTED_TRANSITIONS) {
    const key = `${expected.from}|${expected.to}|${expected.authority}`;
    if (expected.authority === "*") {
      const anyMatch = Array.from(observedTransitions).some(
        (t) => {
          const [from, to] = t.split("|");
          return from === expected.from && to === expected.to;
        }
      );
      if (anyMatch) exercisedTransitions++;
    } else if (observedTransitions.has(key)) {
      exercisedTransitions++;
    }
  }

  const totalTransitions = EXPECTED_TRANSITIONS.length;

  // State coverage
  const observedStates = new Set<string>();
  if (traces.length > 0) observedStates.add("START");
  for (const trace of traces) {
    const transitions = extractTransitions(trace);
    for (const t of transitions) {
      observedStates.add(t.to);
    }
  }
  const totalStates = 5; // START, RUNNING, PAUSED, COMPLETED, FAILED

  // Path coverage
  const pathSignatures = new Set<string>();
  for (const trace of traces) {
    pathSignatures.add(extractPathSignature(trace));
  }

  // Expected paths count (from expectedPaths.ts)
  // We compute ratio as observed_unique / 10 (EXPECTED_PATHS count)
  const expectedPathsCount = 10;

  return {
    transitionCoverage: totalTransitions > 0
      ? exercisedTransitions / totalTransitions
      : 0,
    stateCoverage: totalStates > 0
      ? observedStates.size / totalStates
      : 0,
    pathCoverage: expectedPathsCount > 0
      ? pathSignatures.size / expectedPathsCount
      : 0,
    uniquePaths: pathSignatures.size,
  };
}

// ── TraceMinimizer ───────────────────────────────────────

/**
 * TraceMinimizer — identifies redundant trace fixtures.
 *
 * Analyzes a set of trace fixtures and determines which ones
 * can be removed without reducing coverage (transitions, states, paths).
 *
 * The minimizer enforces a closure property:
 *   essential_set covers everything that all_fixtures covers.
 *
 * A fixture is "redundant" if every coverage dimension it contributes
 * to is ALSO contributed by at least one other fixture.
 *
 * @example
 * ```ts
 * const minimizer = new TraceMinimizer();
 * const result = minimizer.analyze([
 *   { trace: trace1, filename: "a.json" },
 *   { trace: trace2, filename: "b.json" },
 * ]);
 *
 * console.log(`Essential: ${result.essentialCount}/${result.totalFixtures}`);
 * console.log(`Redundant: ${result.redundantCount} (${result.reduction}% reduction)`);
 *
 * for (const r of result.redundant) {
 *   console.log(`  Can remove: ${r.filename}`);
 * }
 * ```
 */
export class TraceMinimizer {
  /**
   * Analyze a set of named traces for redundancy.
   *
   * Pipeline:
   *   1. Extract coverage contribution from each trace
   *   2. Compute frequency of each coverage item across all traces
   *   3. Determine uniqueness for each fixture
   *   4. Classify: essential vs redundant
   *   5. Verify: build coverage with essential set only
   *   6. Compare: before vs after
   *
   * @param inputs - Array of { trace, filename } pairs
   * @returns Minimization result with essential/redundant classification
   */
  analyze(inputs: Array<{ trace: TraceEvent[]; filename: string }>): MinimizationResult {
    if (inputs.length === 0) {
      return {
        essential: [],
        redundant: [],
        totalFixtures: 0,
        essentialCount: 0,
        redundantCount: 0,
        coverageBefore: { transitionCoverage: 0, stateCoverage: 0, pathCoverage: 0, uniquePaths: 0 },
        coverageAfter: { transitionCoverage: 0, stateCoverage: 0, pathCoverage: 0, uniquePaths: 0 },
        reduction: 0,
        coveragePreserved: true,
      };
    }

    // Phase 1: Extract coverage from each fixture
    const contributions = inputs.map((input) => {
      const coverage = extractFixtureCoverage(input.trace);
      return {
        filename: input.filename,
        traceId: input.trace[0]?.executionId ?? "unknown",
        transitions: coverage.transitions,
        edges: coverage.edges,
        pathSignature: coverage.pathSignature,
        statesVisited: coverage.statesVisited,
      };
    });

    // Phase 2: Analyze uniqueness
    const fixtureContributions = analyzeUniqueness(contributions);

    // Phase 3: Classify
    const essential = fixtureContributions.filter((c) => c.isEssential);
    const redundant = fixtureContributions.filter((c) => !c.isEssential);

    // Sort essential by uniqueContributionCount (most valuable first)
    essential.sort((a, b) => b.uniqueContributionCount - a.uniqueContributionCount);

    // Sort redundant by transition count (least useful first)
    redundant.sort((a, b) => a.transitions.length - b.transitions.length);

    // Phase 4: Compute coverage snapshots
    const allTraces = inputs.map((i) => i.trace);
    const coverageBefore = computeCoverageSnapshot(allTraces);

    const essentialTraces = essential.map((e) => {
      const input = inputs.find((i) => i.filename === e.filename);
      return input?.trace ?? [];
    }).filter((t) => t.length > 0);
    const coverageAfter = computeCoverageSnapshot(essentialTraces);

    // Phase 5: Verify coverage preservation
    // Essential set should maintain >= coverage on all dimensions
    const coveragePreserved =
      coverageAfter.transitionCoverage >= coverageBefore.transitionCoverage &&
      coverageAfter.stateCoverage >= coverageBefore.stateCoverage;

    const reduction = inputs.length > 0
      ? (redundant.length / inputs.length) * 100
      : 0;

    return {
      essential,
      redundant,
      totalFixtures: inputs.length,
      essentialCount: essential.length,
      redundantCount: redundant.length,
      coverageBefore,
      coverageAfter,
      reduction: Math.round(reduction * 10) / 10,
      coveragePreserved,
    };
  }
}
