// ============================================================
// Phoenix Trace Coverage — Coverage Index
//
// Measures execution model completeness:
//   Coverage = observed_paths / expected_paths
//
// The CoverageIndex is the central engine that:
//   1. Extracts path signatures from traces
//   2. Groups traces by their structural path
//   3. Computes coverage ratio against expected paths
//   4. Identifies gaps (expected paths never observed)
//
// Design rules:
//   - Pure function: traces in → report out
//   - No runtime coupling (uses TraceEvent[] only)
//   - Deterministic: same input → same output
//   - No side effects: no file I/O, no logging
//
// Pipeline: Traces → extractPathSignature() → group → compute metrics
//
// Reference: docs/phoenix-invariants.md (I18: coverage completeness)
// ============================================================

import type { TraceEvent } from "../validator/types";
import type {
  CoverageReport,
  CoveragePath,
  CoverageGap,
  CoverageQualityIndex,
  PathExtractionOptions,
  CoverageIndexConfig,
} from "./types";
import { SEVERITY_WEIGHTS } from "./types";
import { extractPathSignature } from "./pathExtractor";
import { EXPECTED_PATHS, EXPECTED_PATH_DESCRIPTIONS, EXPECTED_PATH_SEVERITY } from "./expectedPaths";

// ── Defaults ───────────────────────────────────────────────

const DEFAULT_CONFIG: Required<CoverageIndexConfig> = {
  expectedPaths: [...EXPECTED_PATHS],
  minCoverageRatio: 0.5,
};

// ── Gap Computation ───────────────────────────────────────

/**
 * Identify expected paths not present in observed paths.
 *
 * Each gap includes:
 *   - The expected path signature (as stable ID)
 *   - Human-readable description of what it tests
 *   - Severity based on architectural risk
 *
 * @param observedSignatures - Set of path signatures actually observed
 * @param expectedPaths - Set of path signatures that should be covered
 */
function computeGaps(
  observedSignatures: Set<string>,
  expectedPaths: readonly string[]
): CoverageGap[] {
  const gaps: CoverageGap[] = [];

  for (const expected of expectedPaths) {
    if (!observedSignatures.has(expected)) {
      gaps.push({
        id: expected,
        description:
          EXPECTED_PATH_DESCRIPTIONS[expected] ??
          "Expected execution path not observed in any trace",
        severity: EXPECTED_PATH_SEVERITY[expected] ?? "medium",
      });
    }
  }

  // Sort gaps by severity (high → medium → low), then by path length
  const severityOrder: Record<string, number> = { high: 0, medium: 1, low: 2 };
  gaps.sort((a, b) => {
    const severityDiff = severityOrder[a.severity] - severityOrder[b.severity];
    if (severityDiff !== 0) return severityDiff;
    return a.id.length - b.id.length;
  });

  return gaps;
}

// ── CQI Computation ───────────────────────────────────────

/**
 * Compute the Coverage Quality Index (CQI).
 *
 * CQI weights coverage by severity:
 *   CQI = (covered_HIGH × 3 + covered_MED × 2 + covered_LOW × 1)
 *       / (total_HIGH × 3 + total_MED × 2 + total_LOW × 1)
 *
 * This prevents false confidence: a system covering all LOW paths
 * but zero HIGH paths will have a low CQI despite decent raw coverage.
 *
 * @param gaps - Coverage gaps (missing expected paths)
 * @param expectedPaths - All expected path signatures
 */
function computeCQI(
  gaps: CoverageGap[],
  expectedPaths: readonly string[]
): CoverageQualityIndex | null {
  // Count expected paths by severity
  const expectedBySeverity: Record<string, number> = { high: 0, medium: 0, low: 0 };

  for (const path of expectedPaths) {
    const severity = EXPECTED_PATH_SEVERITY[path] ?? "medium";
    expectedBySeverity[severity]++;
  }

  // Count gaps by severity (uncovered paths)
  const gapsBySeverity: Record<string, number> = { high: 0, medium: 0, low: 0 };
  for (const gap of gaps) {
    gapsBySeverity[gap.severity]++;
  }

  // Covered = expected - gaps
  const covered = {
    high: expectedBySeverity.high - gapsBySeverity.high,
    medium: expectedBySeverity.medium - gapsBySeverity.medium,
    low: expectedBySeverity.low - gapsBySeverity.low,
  };

  const totalWeight =
    expectedBySeverity.high * SEVERITY_WEIGHTS.high +
    expectedBySeverity.medium * SEVERITY_WEIGHTS.medium +
    expectedBySeverity.low * SEVERITY_WEIGHTS.low;

  const coveredWeight =
    covered.high * SEVERITY_WEIGHTS.high +
    covered.medium * SEVERITY_WEIGHTS.medium +
    covered.low * SEVERITY_WEIGHTS.low;

  return {
    score: totalWeight > 0 ? coveredWeight / totalWeight : 0,
    high: covered.high,
    highTotal: expectedBySeverity.high,
    medium: covered.medium,
    mediumTotal: expectedBySeverity.medium,
    low: covered.low,
    lowTotal: expectedBySeverity.low,
  };
}

// ── CoverageIndex ─────────────────────────────────────────

/**
 * CoverageIndex — measures execution model completeness.
 *
 * Takes validated trace events and computes how many of the
 * expected execution paths have been exercised.
 *
 * The index is orthogonal to validation:
 *   - Validator checks: "is this trace structurally correct?"
 *   - Coverage checks:  "which execution paths are untested?"
 *
 * A path with 100% validation but 0% coverage means all
 * observed traces are correct, but the model is unexplored.
 *
 * @example
 * ```ts
 * const index = new CoverageIndex();
 *
 * const report = index.build(allTraces);
 * console.log(`Coverage: ${(report.coverage.ratio ?? 0) * 100}%`);
 *
 * for (const gap of report.gaps) {
 *   console.warn(`[${gap.severity}] ${gap.description}`);
 * }
 * ```
 */
export class CoverageIndex {
  private readonly config: Required<CoverageIndexConfig>;

  constructor(config?: CoverageIndexConfig) {
    this.config = { ...DEFAULT_CONFIG, ...config };
  }

  /**
   * Build a coverage report from validated traces.
   *
   * For each trace:
   *   1. Extract path signature via extractPathSignature()
   *   2. Group by signature (multiple traces may share same path)
   *   3. Track execution IDs for traceability
   *
   * Then:
   *   4. Compute observed/expected ratio
   *   5. Identify gaps (expected paths not observed)
   *   6. Return full report
   *
   * @param traces - Array of validated TraceEvent arrays (one per execution)
   * @param options - Path extraction options (passed to extractPathSignature)
   * @returns Complete coverage report with paths, metrics, and gaps
   */
  build(
    traces: TraceEvent[][],
    options?: PathExtractionOptions
  ): CoverageReport {
    const pathMap = new Map<string, CoveragePath>();

    // Phase 1: Extract and group path signatures
    for (const trace of traces) {
      const signature = extractPathSignature(trace, options);
      const executionId = trace[0]?.executionId ?? "unknown";

      const existing = pathMap.get(signature);
      if (existing) {
        existing.count++;
        existing.executions.push(executionId);
      } else {
        pathMap.set(signature, {
          signature,
          count: 1,
          executions: [executionId],
        });
      }
    }

    const paths = Array.from(pathMap.values());

    // Phase 2: Compute coverage metrics
    const observedSignatures = new Set(pathMap.keys());
    const expected = this.config.expectedPaths;
    const expectedCount = expected.length;

    const observedCount = paths.length;
    const ratio = expectedCount > 0 ? observedCount / expectedCount : undefined;

    // Phase 3: Detect gaps
    const gaps = computeGaps(observedSignatures, expected);

    // Phase 4: Compute CQI (severity-weighted coverage quality)
    const cqi = expectedCount > 0 ? computeCQI(gaps, expected) : null;

    return {
      totalTraces: traces.length,
      uniquePaths: observedCount,
      paths,
      coverage: {
        observedPaths: observedCount,
        expectedPaths: expectedCount,
        ratio,
      },
      cqi,
      gaps,
    };
  }

  /**
   * Check if coverage meets the minimum threshold.
   *
   * Returns true if:
   *   - No expected paths defined (coverage not enforced)
   *   - Coverage ratio >= configured minimum
   *
   * @param report - Coverage report to check
   * @returns Whether coverage meets threshold
   */
  meetsThreshold(report: CoverageReport): boolean {
    const { ratio } = report.coverage;

    // No expected paths defined → coverage not enforced
    if (ratio === undefined) return true;

    return ratio >= this.config.minCoverageRatio;
  }

  /**
   * Get the configured minimum coverage ratio.
   */
  getMinCoverageRatio(): number {
    return this.config.minCoverageRatio;
  }

  /**
   * Get the configured expected paths.
   */
  getExpectedPaths(): string[] {
    return [...this.config.expectedPaths];
  }
}
