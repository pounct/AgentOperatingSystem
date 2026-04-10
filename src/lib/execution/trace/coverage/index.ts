// ============================================================
// Phoenix Trace Coverage — Barrel Exports
//
// Central access point for the coverage subsystem:
//   - Types:        CoverageReport, CoveragePath, CoverageGap, CoverageQualityIndex
//   - PathExtractor: trace → canonical signature
//   - CoverageIndex: traces → coverage report + gaps + CQI
//   - GraphEngine:  traces → coverage graph (states + transitions)
//   - ExpectedPaths: curated execution path set (v1)
//   - ExpectedGraph: curated state machine (v1)
//   - Reporters:     coverage report + graph report formatting
//
// Pipeline:
//   Traces → extractPathSignature() → CoverageIndex.build() → report
//   Traces → extractTransitions()   → GraphEngine.build()  → graph
//
// Reference: docs/phoenix-invariants.md (I18: coverage completeness, I19: graph completeness)
// ============================================================

export type {
  PathSignature,
  CoveragePath,
  CoverageGap,
  CoverageReport,
  CoverageMetrics,
  CoverageQualityIndex,
  PathExtractionOptions,
  CoverageIndexConfig,
} from "./types";

export { SEVERITY_WEIGHTS } from "./types";

export {
  extractPathSignature,
  extractPathSignatures,
} from "./pathExtractor";

export {
  EXPECTED_PATHS,
  EXPECTED_PATH_DESCRIPTIONS,
  EXPECTED_PATH_SEVERITY,
} from "./expectedPaths";

export { CoverageIndex } from "./CoverageIndex";

export {
  reportCoverageToConsole,
  reportCoverageToJSON,
  reportCoverageSummary,
} from "./CoverageReporter";

// ── Graph Coverage (v2) ──────────────────────────────────

export * from "./graph";
