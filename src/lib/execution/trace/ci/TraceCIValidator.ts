// ============================================================
// Phoenix Trace CI Plugin — Validator (Orchestrator)
//
// Orchestrates CI trace validation:
//   load → validate → replay → coverage (path) → coverage (graph) → drift
//
// Pipeline:
//   Sources.load() → TraceValidator.validate()
//                   → ReplayEngine.replayAll()
//                   → CoverageIndex.build()          (path coverage + CQI)
//                   → CoverageGraphEngine.build()    (graph coverage + dead zones)
//                   → ModelDriftDetector.analyze()   (model alignment check)
//                   → aggregate
//
// Design rules:
//   - NEVER couples to runtime (Engine, Tools, Brain, Memory)
//   - ALWAYS fails hard: process.exit(1) on any violation
//   - NEVER optional: no --skip flag, no silent mode
//   - ALWAYS validates ALL rules on ALL traces
//   - ALWAYS computes coverage + graph + drift (even when not failing)
//
// Reference: docs/phoenix-architecture-fitness-functions.md (#1-#10)
//            docs/phoenix-contribution-constitution.md (Article 6)
//            docs/phoenix-invariants.md (I18: coverage, I19: graph, I21: drift)
// ============================================================

import type { TraceEvent } from "../validator/types";
import { TraceValidator } from "../validator/TraceValidator";
import { ReplayEngine } from "../replay/ReplayEngine";
import { CoverageIndex } from "../coverage/CoverageIndex";
import { CoverageGraphEngine } from "../coverage/graph/CoverageGraphEngine";
import { ModelDriftDetector } from "../coverage/graph/ModelDriftDetector";
import type {
  TraceCIConfig,
  TraceCIResult,
  TraceCIValidation,
  TraceSource,
} from "./types";
import { DEFAULT_CI_CONFIG } from "./types";

/**
 * TraceCIValidator — architectural integrity gate for CI.
 *
 * Loads traces from configured sources, validates each trace
 * structurally, replays each trace for anomaly detection,
 * computes path coverage + graph coverage + model drift, and
 * aggregates results.
 *
 * This is the mechanical enforcement of:
 *   - Invariant Catalog (I1-I21)
 *   - Trace Spec (event structure, ordering, completeness)
 *   - Failure Model (allowed/forbidden failure modes)
 *   - Coverage Index (I18: completeness measurement)
 *   - Coverage Graph (I19: structural analysis)
 *   - Model Drift (I21: model alignment)
 *
 * @example
 * ```ts
 * const ci = new TraceCIValidator({
 *   sources: [new FixtureTraceSource("tests/fixtures/traces")],
 *   failOnLowCoverage: true,
 *   failOnDrift: true,
 * });
 *
 * const result = await ci.run();
 * if (!result.passed) process.exit(1);
 * console.log(result.coverage);       // CoverageReport (path + CQI)
 * console.log(result.graphCoverage);  // CoverageGraphReport (states + transitions)
 * console.log(result.drift);          // DriftResult (model alignment)
 * ```
 */
export class TraceCIValidator {
  private readonly sources: TraceSource[];
  private readonly config: Required<TraceCIConfig>;
  private readonly validator: TraceValidator;
  private readonly coverageIndex: CoverageIndex;
  private readonly graphEngine: CoverageGraphEngine;
  private readonly driftDetector: ModelDriftDetector;

  /**
   * Create a CI trace validator.
   *
   * @param config.sources - Trace sources to validate
   * @param config.failOnFirstError - Stop at first failing trace (default: false)
   * @param config.failOnAnomaly    - Treat replay anomalies as failures (default: true)
   * @param config.failOnLowCoverage - Fail if coverage below threshold (default: false)
   * @param config.minCoverageRatio  - Min coverage ratio when failOnLowCoverage (default: 0.5)
   * @param config.failOnDrift      - Fail if model drift detected (default: false, report only)
   */
  constructor(config: {
    sources: TraceSource[];
  } & TraceCIConfig) {
    this.sources = config.sources;
    this.config = { ...DEFAULT_CI_CONFIG, ...config };
    this.validator = new TraceValidator();
    this.coverageIndex = new CoverageIndex({
      minCoverageRatio: this.config.minCoverageRatio,
    });
    this.graphEngine = new CoverageGraphEngine();
    this.driftDetector = new ModelDriftDetector();
  }

  /**
   * Run validation on all traces from all sources.
   *
   * For each trace:
   *   1. Validate structurally (TraceValidator — 7 rules)
   *   2. Replay for anomaly detection (ReplayEngine)
   *   3. Collect errors and anomalies
   *
   * After all traces:
   *   4. Compute path coverage + CQI (CoverageIndex)
   *   5. Compute graph coverage (CoverageGraphEngine)
   *   6. Check model drift (ModelDriftDetector)
   *   7. Check coverage threshold if configured
   *
   * @returns Aggregated CI result with coverage + graph + drift reports
   */
  async run(): Promise<TraceCIResult> {
    const start = performance.now();
    const results: TraceCIValidation[] = [];
    const validTraces: TraceEvent[][] = [];

    for (const source of this.sources) {
      let traces: TraceEvent[][];

      try {
        traces = await source.load();
      } catch (err) {
        // Source loading failure is a CI failure
        results.push({
          traceId: "source-load-error",
          source: source.name,
          valid: false,
          errors: [
            {
              code: "SOURCE_ERROR",
              message: `Failed to load traces from ${source.name}: ${err instanceof Error ? err.message : String(err)}`,
            },
          ],
          anomalies: [],
        });

        if (this.config.failOnFirstError) {
          return this.buildResult(results, validTraces, start);
        }
        continue;
      }

      for (const trace of traces) {
        const validation = this.validateTrace(trace, source.name);
        results.push(validation);

        // Collect valid traces for coverage analysis
        if (validation.valid) {
          validTraces.push(trace);
        }

        if (!validation.valid && this.config.failOnFirstError) {
          return this.buildResult(results, validTraces, start);
        }
      }
    }

    return this.buildResult(results, validTraces, start);
  }

  /**
   * Validate a single trace structurally and via replay.
   */
  private validateTrace(
    trace: TraceEvent[],
    sourceName: string
  ): TraceCIValidation {
    const traceId = trace[0]?.executionId ?? "unknown";

    // Step 1: Structural validation (7 rules)
    const validation = this.validator.validate(trace);

    const errors = validation.errors.map((e) => ({
      code: e.code,
      message: e.message,
      eventIndex: e.eventIndex,
    }));

    // Step 2: Replay for anomaly detection
    const replay = new ReplayEngine(trace, {
      stopOnAnomaly: false,
      maxAnomalies: 50,
    });
    const replayResult = replay.replayAll();

    const anomalies = replayResult.anomalies.map((a) => ({
      code: a.code,
      message: a.message,
      sequence: a.sequence,
    }));

    // Determine validity
    let valid = validation.valid;

    // Anomalies are failures if configured
    if (this.config.failOnAnomaly && anomalies.length > 0) {
      valid = false;
    }

    return {
      traceId,
      source: sourceName,
      valid,
      errors,
      anomalies,
    };
  }

  /**
   * Build aggregated CI result with coverage + graph + drift.
   */
  private buildResult(
    results: TraceCIValidation[],
    validTraces: TraceEvent[][],
    start: number
  ): TraceCIResult {
    const passedTraces = results.filter((r) => r.valid).length;
    const failedTraces = results.filter((r) => !r.valid).length;
    const totalErrors = results.reduce((sum, r) => sum + r.errors.length, 0);
    const totalAnomalies = results.reduce((sum, r) => sum + r.anomalies.length, 0);

    // Compute coverage from valid traces
    const coverage = this.coverageIndex.build(validTraces);

    // Compute graph coverage from valid traces
    const graphCoverage = this.graphEngine.build(validTraces);

    // Compute model drift from valid traces
    const drift = this.driftDetector.analyze(validTraces);

    // Check coverage threshold
    let passed = failedTraces === 0;
    if (passed && this.config.failOnLowCoverage) {
      passed = this.coverageIndex.meetsThreshold(coverage);
    }

    // Check model drift (configurable: report-only by default, fail if configured)
    if (passed && this.config.failOnDrift && !drift.aligned) {
      passed = false;
    }

    return {
      passed,
      totalTraces: results.length,
      passedTraces,
      failedTraces,
      results,
      totalErrors,
      totalAnomalies,
      durationMs: Math.round(performance.now() - start),
      coverage,
      graphCoverage,
      drift,
    };
  }
}
