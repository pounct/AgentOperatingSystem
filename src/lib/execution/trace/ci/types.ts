// ============================================================
// Phoenix Trace CI Plugin — Types
//
// Configuration and result types for CI trace validation.
// The CI plugin enforces architectural integrity at build time.
//
// Design rules:
//   - NEVER couples to runtime (Engine, Tools, Brain)
//   - ALWAYS fails hard on violations (no silent warnings)
//   - NEVER optional — must run on every PR
//   - ALWAYS validates ALL rules on ALL traces
//
// Reference: docs/phoenix-architecture-fitness-functions.md
//            docs/phoenix-contribution-constitution.md (Article 6)
// ============================================================

import type { TraceEvent } from "../validator/types";
import type { CoverageReport } from "../coverage/types";
import type { CoverageGraphReport, DriftResult } from "../coverage/graph/types";

// ── CI Configuration ──────────────────────────────────────

/**
 * Configuration for the CI trace validator.
 *
 * @param failOnFirstError - Stop at first trace with errors (default: false)
 * @param failOnAnomaly    - Treat replay anomalies as failures (default: true)
 * @param failOnLowCoverage - Fail if coverage below threshold (default: false)
 * @param minCoverageRatio  - Minimum coverage ratio to pass (default: 0.5)
 * @param failOnDrift      - Fail if model drift detected (default: false, report only)
 */
export interface TraceCIConfig {
  failOnFirstError?: boolean;
  failOnAnomaly?: boolean;
  failOnLowCoverage?: boolean;
  minCoverageRatio?: number;
  failOnDrift?: boolean;
}

/** Defaults for CI configuration */
export const DEFAULT_CI_CONFIG: Required<TraceCIConfig> = {
  failOnFirstError: false,
  failOnAnomaly: true,
  failOnLowCoverage: false,
  minCoverageRatio: 0.5,
  failOnDrift: false,
};

// ── Trace Source Interface ────────────────────────────────

/**
 * A source of trace events for CI validation.
 *
 * Sources are pluggable: fixtures, runtime exports, generated traces.
 * The CI validator iterates over sources and validates all traces.
 */
export interface TraceSource {
  /** Human-readable name for this source (used in reports) */
  readonly name: string;

  /**
   * Load traces from this source.
   *
   * @returns Array of traces (each trace is an array of TraceEvent)
   */
  load(): Promise<TraceEvent[][]>;
}

// ── CI Result Types ───────────────────────────────────────

/** Result for a single trace validation */
export interface TraceCIValidation {
  /** Trace identifier (executionId or fixture name) */
  traceId: string;
  /** Source that provided this trace */
  source: string;
  /** Whether validation passed (zero errors + zero anomalies if configured) */
  valid: boolean;
  /** Structural validation errors */
  errors: Array<{
    code: string;
    message: string;
    eventIndex?: number;
  }>;
  /** Replay anomalies (if replay was run) */
  anomalies: Array<{
    code: string;
    message: string;
    sequence: number;
  }>;
}

/** Aggregated CI result */
export interface TraceCIResult {
  /** Whether ALL traces passed validation */
  passed: boolean;
  /** Total traces validated */
  totalTraces: number;
  /** Traces that passed */
  passedTraces: number;
  /** Traces that failed */
  failedTraces: number;
  /** Per-trace validation results */
  results: TraceCIValidation[];
  /** Total errors across all traces */
  totalErrors: number;
  /** Total anomalies across all traces */
  totalAnomalies: number;
  /** Duration of validation run (ms) */
  durationMs: number;
  /** Coverage analysis report (always computed, not part of pass/fail by default) */
  coverage: CoverageReport | null;
  /** Graph coverage report (always computed, structural analysis) */
  graphCoverage: CoverageGraphReport | null;
  /** Model drift report (always computed, informational by default) */
  drift: DriftResult | null;
}
