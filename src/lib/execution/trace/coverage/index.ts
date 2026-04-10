// ============================================================
// Phoenix Trace Coverage — Barrel Exports
//
// Central access point for the coverage subsystem:
//   - Types:        CoverageReport, CoveragePath, CoverageGap
//   - PathExtractor: trace → canonical signature
//   - CoverageIndex: traces → coverage report + gaps
//   - ExpectedPaths: curated execution path set (v1)
//   - Reporter:      coverage report formatting
//
// Pipeline:
//   Traces → extractPathSignature() → CoverageIndex.build() → report
//
// Reference: docs/phoenix-invariants.md (I18: coverage completeness)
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
