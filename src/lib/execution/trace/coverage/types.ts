// ============================================================
// Phoenix Trace Coverage Index — Types
//
// Measures execution model completeness:
//   observed paths / expected paths = coverage ratio
//
// A "path" is a structural signature of an execution trace.
// It captures transitions, decisions, and authorities —
// never business logic, never concrete values.
//
// Design rules:
//   - Derived from TraceEvent[] only (no runtime coupling)
//   - Deterministic: same trace → same signature
//   - Lossless at structural level (canonical form)
//   - Expected paths are manually curated (v1)
//
// Reference: docs/phoenix-invariants.md (I18: coverage completeness)
// ============================================================

// ── Path Signature ─────────────────────────────────────────

/**
 * A canonical string representation of an execution path.
 *
 * Format: "START → RUNNING → STEP → FAIL(policy) → FAILED"
 *
 * Tokens are uppercase event categories separated by " → ".
 * Deterministic: same trace events always produce same signature.
 */
export type PathSignature = string;

// ── Coverage Path ──────────────────────────────────────────

/**
 * A unique execution path observed across one or more traces.
 *
 * @param signature - Canonical path signature
 * @param count - Number of traces that followed this exact path
 * @param executions - Execution IDs that followed this path
 */
export interface CoveragePath {
  signature: PathSignature;
  count: number;
  executions: string[];
}

// ── Coverage Gap ───────────────────────────────────────────

/**
 * An expected execution path that was NOT observed in any trace.
 *
 * Gaps represent untested or unreachable execution paths.
 * Severity indicates architectural risk:
 *   - high:   critical path never exercised (e.g. policy deny before pipeline)
 *   - medium: important path with no coverage
 *   - low:    edge case or rarely used path
 */
export interface CoverageGap {
  /** The expected path signature (used as stable ID) */
  id: string;
  /** Human-readable description of what this path represents */
  description: string;
  /** Risk severity if this path is untested */
  severity: "low" | "medium" | "high";
}

// ── Coverage Metrics ───────────────────────────────────────

/**
 * Quantitative coverage metrics.
 *
 * @param observedPaths  - Number of unique paths actually seen
 * @param expectedPaths  - Number of paths in the expected set (if defined)
 * @param ratio          - observedPaths / expectedPaths (if expected defined)
 */
export interface CoverageMetrics {
  observedPaths: number;
  expectedPaths?: number;
  ratio?: number;
}

// ── Coverage Quality Index ────────────────────────────────

/**
 * Weighted coverage quality score.
 *
 * Not all paths are equal. CQI weights coverage by severity:
 *   - HIGH gaps = 3× weight (critical control flow)
 *   - MED gaps  = 2× weight (important paths)
 *   - LOW gaps  = 1× weight (edge cases)
 *
 * CQI = covered_weight / total_weight
 *
 * A system with 100% raw coverage but all HIGH gaps uncovered
 * will have a low CQI. This prevents false confidence.
 *
 * @param score    - Weighted coverage ratio (0.0 to 1.0)
 * @param high     - Number of HIGH-severity paths covered
 * @param highTotal - Total HIGH-severity expected paths
 * @param medium   - Number of MEDIUM-severity paths covered
 * @param mediumTotal - Total MEDIUM-severity expected paths
 * @param low      - Number of LOW-severity paths covered
 * @param lowTotal  - Total LOW-severity expected paths
 */
export interface CoverageQualityIndex {
  score: number;
  high: number;
  highTotal: number;
  medium: number;
  mediumTotal: number;
  low: number;
  lowTotal: number;
}

// ── Severity Weights ──────────────────────────────────────

/**
 * Weights for severity levels in CQI calculation.
 *
 * HIGH = 3, MEDIUM = 2, LOW = 1.
 * A HIGH gap is 3× more damaging than a LOW gap.
 */
export const SEVERITY_WEIGHTS: Record<string, number> = {
  high: 3,
  medium: 2,
  low: 1,
};

// ── Coverage Report ────────────────────────────────────────

/**
 * Complete coverage analysis result.
 *
 * Produced by CoverageIndex.build().
 * Contains observed paths, metrics, and gaps (missing expected paths).
 *
 * @example
 * ```ts
 * const report = new CoverageIndex().build(allTraces);
 * console.log(`Coverage: ${report.coverage.ratio}%`);
 * for (const gap of report.gaps) {
 *   console.warn(`Missing: ${gap.id}`);
 * }
 * ```
 */
export interface CoverageReport {
  /** Total number of traces analyzed */
  totalTraces: number;
  /** Number of unique execution paths observed */
  uniquePaths: number;
  /** All observed paths with their occurrence data */
  paths: CoveragePath[];
  /** Quantitative coverage metrics */
  coverage: CoverageMetrics;
  /** Weighted coverage quality index (severity-aware) */
  cqi: CoverageQualityIndex | null;
  /** Expected paths that were NOT observed (coverage gaps) */
  gaps: CoverageGap[];
}

// ── Path Extraction Options ────────────────────────────────

/**
 * Options for path signature extraction.
 *
 * @param includeMutations     - Include execution.mutation events in path (default: false)
 * @param deduplicateConsecutive - Collapse consecutive identical tokens (default: true)
 */
export interface PathExtractionOptions {
  includeMutations?: boolean;
  deduplicateConsecutive?: boolean;
}

// ── Coverage Index Config ──────────────────────────────────

/**
 * Configuration for the CoverageIndex.
 *
 * @param expectedPaths  - Set of expected path signatures (default: EXPECTED_PATHS)
 * @param minCoverageRatio - Minimum acceptable coverage ratio (default: 0.5)
 */
export interface CoverageIndexConfig {
  expectedPaths?: string[];
  minCoverageRatio?: number;
}
