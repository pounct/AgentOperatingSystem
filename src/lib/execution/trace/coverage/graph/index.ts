// ============================================================
// Phoenix Trace Coverage Graph — Barrel Exports
//
// Central access point for graph-based coverage:
//   - Types:      CoverageGraph, Transition, GraphNode, GraphEdge
//   - Extractor:  trace → transitions
//   - Expected:   state machine definition
//   - Engine:     traces → coverage graph report
//   - Generator:  dead zones → fixture traces
//   - Minimizer:  fixtures → essential/redundant classification
//   - Drift:      traces → model alignment check
//
// Pipeline:
//   Traces → extractTransitions() → CoverageGraphEngine.build() → graph
//   DeadZones → DeadZoneFixtureGenerator.generateAll() → fixtures
//   Fixtures → TraceMinimizer.analyze() → minimal set
//   Traces   → ModelDriftDetector.analyze() → drift report
//
// Reference: docs/phoenix-invariants.md (I19: graph, I21: alignment)
//            docs/phoenix-contribution-constitution.md (Article 23, 24)
// ============================================================

export type {
  Transition,
  GraphEdge,
  GraphNode,
  ExpectedTransition,
  DeadZone,
  GraphMetrics,
  CoverageGraph,
  CoverageGraphReport,
  GeneratedFixture,
  GeneratedTraceEvent,
  FixtureGenerationResult,
  FixtureContribution,
  CoverageSnapshot,
  MinimizationResult,
  DriftSeverity,
  DriftDetection,
  DriftResult,
} from "./types";

export {
  extractTransitions,
  extractTransitionsFromTraces,
  aggregateTransitions,
} from "./transitionExtractor";

export {
  EXPECTED_STATES,
  EXPECTED_TRANSITIONS,
  TRANSITION_DESCRIPTIONS,
  TRANSITION_SEVERITY,
} from "./expectedGraph";

export { CoverageGraphEngine } from "./CoverageGraphEngine";

export {
  reportGraphToConsole,
  reportGraphToJSON,
  reportGraphSummary,
} from "./GraphReporter";

export { DeadZoneFixtureGenerator } from "./DeadZoneFixtureGenerator";

export { TraceMinimizer } from "./TraceMinimizer";

export {
  reportMinimizationToConsole,
  reportMinimizationToJSON,
  reportMinimizationSummary,
} from "./MinimizerReporter";

export { ModelDriftDetector } from "./ModelDriftDetector";

export {
  reportDriftToConsole,
  reportDriftToJSON,
  reportDriftSummary,
} from "./DriftReporter";
