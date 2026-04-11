// ============================================================
// Phoenix Trace Coverage Graph — Model Drift Detector
//
// Detects when observed traces contain behavior NOT in the
// expected model. This is the REVERSE of coverage.
//
// Coverage (I18):  expected → observed  "Is everything modeled tested?"
// Drift    (I21):  observed → expected  "Is everything tested modeled?"
//
// A drift means the system is correct (passes validator)
// but the model is INCOMPLETE relative to reality.
//
// Three drift dimensions:
//   1. Path drift:    observed path not in EXPECTED_PATHS
//   2. Transition drift: observed transition not in EXPECTED_TRANSITIONS
//   3. State drift:   observed state not in EXPECTED_STATES
//
// Design rules:
//   - Pure function: traces in → drift result out
//   - No runtime coupling (uses TraceEvent[] only)
//   - Deterministic: same input → same output
//   - Orthogonal to coverage: drift ≠ gap
//
// Critical insight:
//   Coverage asks: "What don't we test?"
//   Drift asks:     "What don't we know we do?"
//
// A system with 100% coverage but 50% alignment is
// perfectly testing an incomplete model.
//
// Reference: docs/phoenix-invariants.md (I21: model alignment)
//            docs/phoenix-contribution-constitution.md (Article 24)
// ============================================================

import type { TraceEvent } from "../../validator/types";
import type {
  DriftDetection,
  DriftResult,
  DriftSeverity,
} from "./types";
import { extractTransitions } from "./transitionExtractor";
import { extractPathSignature } from "../pathExtractor";
import { EXPECTED_PATHS } from "../expectedPaths";
import {
  EXPECTED_STATES,
  EXPECTED_TRANSITIONS,
} from "./expectedGraph";

// ── Path Drift Detection ──────────────────────────────────

/**
 * Detect path drift: observed path not in EXPECTED_PATHS.
 *
 * A path drift means the system follows an execution scenario
 * that the model doesn't predict. This could be:
 *   - A new combination of existing transitions (unmodeled path)
 *   - A new event type appearing in traces
 *   - A change in event ordering
 *
 * Severity: high — unmodeled path = untested model dimension.
 */
function detectPathDrifts(
  traces: TraceEvent[][]
): DriftDetection[] {
  const expectedSet = new Set<string>(EXPECTED_PATHS);
  const drifts: DriftDetection[] = [];

  for (const trace of traces) {
    const signature = extractPathSignature(trace);
    const source = trace[0]?.executionId ?? "unknown";

    if (!expectedSet.has(signature) && signature !== "EMPTY") {
      drifts.push({
        type: "path",
        id: signature,
        source,
        severity: "high",
        description: `Observed path not in EXPECTED_PATHS: "${signature}"`,
      });
    }
  }

  return drifts;
}

// ── Transition Drift Detection ─────────────────────────────

/**
 * Detect transition drift: observed transition not in EXPECTED_TRANSITIONS.
 *
 * A transition drift means the system performs a state change
 * that the state machine model doesn't define. This could be:
 *   - An unmodeled state pair (from → to)
 *   - An unmodeled authority for a known state pair
 *   - A new type of state transition
 *
 * For wildcard transitions (authority: "*"), any authority matches.
 * So RUNNING → FAILED (policy) matches the expected RUNNING → FAILED (*).
 *
 * Severity depends on what drifted:
 *   - critical: new state pair not in model at all
 *   - high: known state pair, new authority
 *   - low: authority nuance within known edge
 */
function detectTransitionDrifts(
  traces: TraceEvent[][]
): DriftDetection[] {
  const drifts: DriftDetection[] = [];

  // Build lookup: for each (from, to), what authorities are expected?
  const expectedByEdge = new Map<string, Set<string>>();
  const allExpectedEdges = new Set<string>();

  for (const expected of EXPECTED_TRANSITIONS) {
    const edgeKey = `${expected.from}|${expected.to}`;
    allExpectedEdges.add(edgeKey);

    let authSet = expectedByEdge.get(edgeKey);
    if (!authSet) {
      authSet = new Set<string>();
      expectedByEdge.set(edgeKey, authSet);
    }

    if (expected.authority === "*") {
      // Wildcard: any authority is expected for this edge
      authSet.add("*");
    } else {
      authSet.add(expected.authority);
    }
  }

  // Check each observed transition
  for (const trace of traces) {
    const transitions = extractTransitions(trace);
    const source = trace[0]?.executionId ?? "unknown";

    for (const t of transitions) {
      const edgeKey = `${t.from}|${t.to}`;
      const expectedAuthorities = expectedByEdge.get(edgeKey);

      if (!expectedAuthorities) {
        // This edge (from → to) is not in the model at all
        drifts.push({
          type: "transition",
          id: `${t.from} → ${t.to} (${t.authority})`,
          source,
          severity: "critical",
          description: `Unmodeled transition: ${t.from} → ${t.to} (${t.authority}). ` +
            `State pair not defined in EXPECTED_TRANSITIONS.`,
        });
      } else if (!expectedAuthorities.has("*") && !expectedAuthorities.has(t.authority)) {
        // Edge exists but this authority is not expected
        drifts.push({
          type: "transition",
          id: `${t.from} → ${t.to} (${t.authority})`,
          source,
          severity: "high",
          description: `Unmodeled authority: ${t.from} → ${t.to} with authority "${t.authority}". ` +
            `Expected authorities: [${Array.from(expectedAuthorities).join(", ")}].`,
        });
      }
      // If authority is "*" or matches, no drift for this transition
    }
  }

  // Deduplicate drifts by id (same drift may appear in multiple traces)
  const seen = new Set<string>();
  return drifts.filter((d) => {
    if (seen.has(d.id)) return false;
    seen.add(d.id);
    return true;
  });
}

// ── State Drift Detection ──────────────────────────────────

/**
 * Detect state drift: observed state not in EXPECTED_STATES.
 *
 * A state drift means the system enters a state that the
 * state machine model doesn't define. This is the most
 * severe type of drift — it means the model is fundamentally
 * incomplete.
 *
 * Severity: critical — new state = new dimension of behavior.
 */
function detectStateDrifts(
  traces: TraceEvent[][]
): DriftDetection[] {
  const expectedSet = new Set<string>(EXPECTED_STATES);
  const drifts: DriftDetection[] = [];
  const observedStates = new Set<string>();

  for (const trace of traces) {
    if (trace.length > 0) observedStates.add("START");

    const transitions = extractTransitions(trace);
    for (const t of transitions) {
      observedStates.add(t.from);
      observedStates.add(t.to);
    }
  }

  for (const state of observedStates) {
    if (!expectedSet.has(state)) {
      drifts.push({
        type: "state",
        id: state,
        source: "multiple traces",
        severity: "critical",
        description: `Unmodeled state: "${state}". State not in EXPECTED_STATES.`,
      });
    }
  }

  return drifts;
}

// ── ModelDriftDetector ────────────────────────────────────

/**
 * ModelDriftDetector — detects when reality diverges from the model.
 *
 * Compares observed traces against the expected model (paths, transitions,
 * states). Any observation not in the expected set is a "drift".
 *
 * Drift is the REVERSE of coverage:
 *   - Coverage (I18): expected → observed  (what don't we test?)
 *   - Drift (I21):     observed → expected  (what don't we know we do?)
 *
 * A system with 100% coverage but model drift is "perfectly testing
 * an incomplete model." This detector catches that exact scenario.
 *
 * @example
 * ```ts
 * const detector = new ModelDriftDetector();
 * const result = detector.analyze(productionTraces);
 *
 * if (!result.aligned) {
 *   console.error("MODEL DRIFT DETECTED");
 *   for (const d of result.drifts) {
 *     console.error(`  [${d.severity}] ${d.description}`);
 *   }
 *   process.exit(1);
 * }
 * ```
 */
export class ModelDriftDetector {
  /**
   * Analyze traces for model drift.
   *
   * Pipeline:
   *   1. Extract path signatures → check against EXPECTED_PATHS
   *   2. Extract transitions    → check against EXPECTED_TRANSITIONS
   *   3. Extract states         → check against EXPECTED_STATES
   *   4. Aggregate drifts, classify by type
   *   5. Determine alignment (driftCount === 0)
   *
   * @param traces - Array of validated TraceEvent arrays
   * @returns Drift analysis result
   */
  analyze(traces: TraceEvent[][]): DriftResult {
    // Phase 1: Detect drifts on each dimension
    const pathDrifts = detectPathDrifts(traces);
    const transitionDrifts = detectTransitionDrifts(traces);
    const stateDrifts = detectStateDrifts(traces);

    // Phase 2: Aggregate
    const allDrifts: DriftDetection[] = [
      ...stateDrifts,       // Most severe first
      ...transitionDrifts,
      ...pathDrifts,
    ];

    // Sort by severity (critical → high → low)
    const severityOrder: Record<DriftSeverity, number> = {
      critical: 0,
      high: 1,
      low: 2,
    };
    allDrifts.sort((a, b) => severityOrder[a.severity] - severityOrder[b.severity]);

    return {
      drifts: allDrifts,
      driftCount: allDrifts.length,
      pathDrifts,
      transitionDrifts,
      stateDrifts,
      aligned: allDrifts.length === 0,
      totalTraces: traces.length,
      modelPaths: EXPECTED_PATHS.length,
      modelTransitions: EXPECTED_TRANSITIONS.length,
      modelStates: EXPECTED_STATES.length,
    };
  }
}
