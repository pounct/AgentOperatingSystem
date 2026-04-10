// ============================================================
// Phoenix Trace Coverage Graph — Types
//
// State machine coverage model.
// Measures which states and transitions have been exercised.
//
// Unlike path-based coverage (v1), graph coverage decomposes
// execution into atomic transitions between states.
//
// This enables detection of:
//   - Dead states (reachable in theory, never reached in practice)
//   - Dead transitions (possible but never exercised)
//   - Hot transitions (frequently exercised — potential bottlenecks)
//
// Design rules:
//   - Derived from TraceEvent[] only (no runtime coupling)
//   - States are abstract (no business semantics)
//   - Transitions are directional (from → to)
//   - Authority is captured (who triggered the transition)
//
// Reference: docs/phoenix-invariants.md (I19: graph completeness)
// ============================================================

// ── Transition ────────────────────────────────────────────

/**
 * A directed transition between two execution states.
 *
 * Transitions are the atomic unit of graph coverage.
 * Each transition records:
 *   - Which state was left (from)
 *   - Which state was entered (to)
 *   - Who authorized it (authority)
 *   - How many times it was observed (count)
 *
 * @example
 * ```ts
 * { from: "RUNNING", to: "PAUSED", authority: "engine", count: 3 }
 * ```
 */
export interface Transition {
  /** Source state (uppercase) */
  from: string;
  /** Target state (uppercase) */
  to: string;
  /** Who authorized this transition (policy, phase, engine, or system) */
  authority: string;
  /** Number of times this transition was observed */
  count: number;
}

/**
 * A directed edge in the coverage graph (without authority).
 *
 * Used for transition coverage metrics that ignore who triggered it.
 */
export interface GraphEdge {
  from: string;
  to: string;
  count: number;
}

/**
 * A node in the coverage graph (state).
 */
export interface GraphNode {
  /** State name (uppercase) */
  state: string;
  /** Number of times this state was visited */
  visits: number;
  /** Whether this state was ever reached */
  reached: boolean;
}

// ── Expected Transition ───────────────────────────────────

/**
 * An expected transition in the execution state machine.
 *
 * Defined manually (v1), similar to EXPECTED_PATHS.
 * Coverage graph compares observed transitions against expected.
 *
 * @param from - Source state
 * @param to - Target state
 * @param authority - Expected authority (or "*" for any)
 * @param description - What this transition represents
 * @param severity - Risk if this transition is never exercised
 */
export interface ExpectedTransition {
  from: string;
  to: string;
  authority: string; // "*" = any authority
  description: string;
  severity: "low" | "medium" | "high";
}

// ── Dead Zone ─────────────────────────────────────────────

/**
 * A state or transition that exists in the model but was never observed.
 *
 * Dead zones indicate:
 *   - Untested control flow
 *   - Potentially unreachable code paths
 *   - Missing trace fixtures
 *
 * Two types:
 *   - "state": a state never visited
 *   - "transition": a transition never exercised
 */
export interface DeadZone {
  type: "state" | "transition";
  /** State name (for state type) or "FROM → TO" (for transition type) */
  id: string;
  description: string;
  severity: "low" | "medium" | "high";
}

// ── Coverage Graph Metrics ────────────────────────────────

/**
 * Graph-level coverage metrics.
 *
 * @param stateCoverage     - visited_states / total_expected_states
 * @param transitionCoverage - exercised_transitions / total_expected_transitions
 * @param visitedStates      - Number of states actually visited
 * @param totalStates        - Total expected states
 * @param visitedTransitions - Number of transitions actually exercised
 * @param totalTransitions   - Total expected transitions
 */
export interface GraphMetrics {
  stateCoverage: number;
  transitionCoverage: number;
  visitedStates: number;
  totalStates: number;
  visitedTransitions: number;
  totalTransitions: number;
}

// ── Coverage Graph ────────────────────────────────────────

/**
 * The full coverage graph: states + transitions + dead zones.
 *
 * @param nodes - All expected states with visit data
 * @param transitions - All observed transitions with counts
 * @param edges - Aggregated transitions (authority-agnostic)
 * @param metrics - Coverage percentages
 * @param deadZones - States/transitions never observed
 */
export interface CoverageGraph {
  nodes: GraphNode[];
  transitions: Transition[];
  edges: GraphEdge[];
  metrics: GraphMetrics;
  deadZones: DeadZone[];
}

// ── Generated Fixture ───────────────────────────────────

/**
 * A trace fixture generated to cover a specific dead zone.
 *
 * The generator produces minimal, valid traces that exercise
 * previously unobserved states or transitions.
 *
 * Some dead zones are "conceptual" — they represent operations
 * that don't produce state changes in the trace format.
 * These are marked as non-exerciseable with an explanation.
 *
 * @param targetDeadZone    - The dead zone this fixture covers
 * @param trace             - Generated trace events (if exerciseable)
 * @param exerciseable      - Whether this dead zone can be exercised
 * @param reason            - If not exerciseable, explains why
 * @param suggestedFilename - Filename for saving the fixture
 * @param expectedPath      - Path signature this fixture should produce
 */
export interface GeneratedFixture {
  targetDeadZone: DeadZone;
  trace: GeneratedTraceEvent[];
  exerciseable: boolean;
  reason?: string;
  suggestedFilename: string;
  expectedPath: string | null;
}

/**
 * A trace event produced by the fixture generator.
 *
 * Subset of TraceEvent — uses string IDs and auto-incrementing sequences.
 * Converted to full TraceEvent format when saving.
 */
export interface GeneratedTraceEvent {
  id: string;
  executionId: string;
  type: string;
  timestamp: number;
  sequence: number;
  payload?: Record<string, unknown>;
}

/**
 * Result of generating fixtures for all dead zones.
 *
 * @param fixtures    - Generated fixtures (exerciseable + conceptual)
 * @param exerciseable - Count of exerciseable fixtures (can be saved)
 * @param conceptual  - Count of non-exerciseable fixtures (informational)
 */
export interface FixtureGenerationResult {
  fixtures: GeneratedFixture[];
  exerciseable: number;
  conceptual: number;
}

// ── Coverage Graph Report ─────────────────────────────────

/**
 * Complete graph coverage report.
 *
 * Produced by CoverageGraphEngine.build().
 * Contains both path-based and graph-based coverage data.
 *
 * @param graph - The coverage graph with states, transitions, metrics
 * @param totalTraces - Number of traces analyzed
 */
export interface CoverageGraphReport {
  totalTraces: number;
  graph: CoverageGraph;
}

// ── Trace Minimizer Types ─────────────────────────────────

/**
 * Coverage contribution of a single fixture.
 *
 * Describes which coverage dimensions a fixture contributes to,
 * and which of those contributions are UNIQUE (not covered by any
 * other fixture).
 *
 * @param filename            - Fixture file name
 * @param traceId             - Execution ID from the trace
 * @param transitions         - All transitions exercised by this fixture
 * @param uniqueTransitions   - Transitions ONLY this fixture covers
 * @param pathSignature       - Path signature produced by this fixture
 * @param uniquePath          - Whether this path is unique to this fixture
 * @param statesVisited       - States visited by this fixture
 * @param uniqueStates        - States ONLY this fixture visits
 * @param isEssential         - Removing this fixture would lose coverage
 * @param uniqueContributionCount - Total unique items (transitions + path + states)
 */
export interface FixtureContribution {
  filename: string;
  traceId: string;
  transitions: string[];
  uniqueTransitions: string[];
  pathSignature: string | null;
  uniquePath: boolean;
  statesVisited: string[];
  uniqueStates: string[];
  isEssential: boolean;
  uniqueContributionCount: number;
}

/**
 * Coverage snapshot for comparison (before/after).
 *
 * @param transitionCoverage - Exercised / expected transitions
 * @param stateCoverage      - Visited / expected states
 * @param pathCoverage       - Observed / expected paths
 * @param uniquePaths        - Number of distinct path signatures
 */
export interface CoverageSnapshot {
  transitionCoverage: number;
  stateCoverage: number;
  pathCoverage: number;
  uniquePaths: number;
}

/**
 * Result of trace minimization analysis.
 *
 * Produced by TraceMinimizer.analyze().
 * Contains the essential set, redundant set, and coverage comparison.
 *
 * @param essential       - Fixtures that contribute unique coverage
 * @param redundant       - Fixtures whose coverage is fully duplicated
 * @param totalFixtures   - Total fixtures analyzed
 * @param essentialCount  - Number of essential fixtures
 * @param redundantCount  - Number of redundant fixtures
 * @param coverageBefore  - Coverage with ALL fixtures
 * @param coverageAfter   - Coverage with ONLY essential fixtures
 * @param reduction       - Percentage of fixtures that can be removed
 * @param coveragePreserved - Whether essential set preserves all coverage
 */
export interface MinimizationResult {
  essential: FixtureContribution[];
  redundant: FixtureContribution[];
  totalFixtures: number;
  essentialCount: number;
  redundantCount: number;
  coverageBefore: CoverageSnapshot;
  coverageAfter: CoverageSnapshot;
  reduction: number;
  coveragePreserved: boolean;
}

// ── Model Drift Types ──────────────────────────────────────

/**
 * Severity of a model drift detection.
 *
 * Drift severity indicates risk level:
 *   - critical: The model fundamentally misrepresents behavior.
 *     New state or core transition not modeled.
 *   - high: Significant path or transition not in expected set.
 *     The system follows a control flow the model doesn't predict.
 *   - low: Minor variation within modeled states (e.g. same edge,
 *     different authority nuance).
 */
export type DriftSeverity = "critical" | "high" | "low";

/**
 * A single model drift detection.
 *
 * A drift occurs when an observed trace contains behavior NOT
 * in the expected model. The system is correct (passes validator),
 * but the model is incomplete.
 *
 * Three types:
 *   - "path": observed path signature not in EXPECTED_PATHS
 *   - "transition": observed transition not in EXPECTED_TRANSITIONS
 *   - "state": observed state not in EXPECTED_STATES
 *
 * @param type      - What drifted (path, transition, or state)
 * @param id        - The drifted item's identifier
 * @param source    - Which trace produced this drift (executionId)
 * @param severity  - Risk level of this drift
 * @param description - Human-readable explanation
 */
export interface DriftDetection {
  type: "path" | "transition" | "state";
  id: string;
  source: string;
  severity: DriftSeverity;
  description: string;
}

/**
 * Result of model drift analysis.
 *
 * Produced by ModelDriftDetector.analyze().
 * Compares observed traces against the expected model.
 *
 * Drift = observed but not expected.
 * Coverage = expected but not observed.
 * These are orthogonal directions.
 *
 * @param drifts          - All drift detections
 * @param driftCount      - Total number of drift detections
 * @param pathDrifts      - Observed paths not in expected set
 * @param transitionDrifts - Observed transitions not in expected set
 * @param stateDrifts     - Observed states not in expected set
 * @param aligned         - Whether all observations match the model
 * @param totalTraces     - Number of traces analyzed
 * @param modelPaths      - Number of expected paths
 * @param modelTransitions - Number of expected transitions
 * @param modelStates     - Number of expected states
 */
export interface DriftResult {
  drifts: DriftDetection[];
  driftCount: number;
  pathDrifts: DriftDetection[];
  transitionDrifts: DriftDetection[];
  stateDrifts: DriftDetection[];
  aligned: boolean;
  totalTraces: number;
  modelPaths: number;
  modelTransitions: number;
  modelStates: number;
}
