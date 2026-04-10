// ============================================================
// Phoenix Trace CI Plugin — Reporter
//
// Formats validation results for different output targets:
//   - Console (human-readable, colorful)
//   - JSON (machine-readable, CI artifacts)
//   - GitHub Actions annotations (PR inline comments)
//
// Design rule: Reporter NEVER changes validation result.
//              It only formats existing data.
// ============================================================

import type { TraceCIResult, TraceCIValidation } from "./types";
import { reportCoverageToConsole, reportCoverageSummary } from "../coverage/CoverageReporter";
import { reportGraphToConsole, reportGraphSummary } from "../coverage/graph/GraphReporter";
import { reportDriftToConsole, reportDriftSummary } from "../coverage/graph/DriftReporter";

// ── Console Reporter ──────────────────────────────────────

/**
 * Format CI results for console output.
 *
 * Produces human-readable output suitable for terminal
 * and CI log viewers. Includes both validation results
 * and coverage report.
 */
export function reportToConsole(result: TraceCIResult): string {
  const lines: string[] = [];

  // Validation header
  if (result.passed) {
    lines.push("✅ Trace Validation Passed");
  } else {
    lines.push("❌ Trace Validation Failed");
  }

  lines.push("");

  // Per-trace results
  for (const validation of result.results) {
    if (validation.valid) {
      lines.push(`  ✅ ${validation.traceId} (${validation.source})`);
    } else {
      lines.push(`  ❌ ${validation.traceId} (${validation.source})`);

      for (const error of validation.errors) {
        const loc = error.eventIndex !== undefined ? ` [event:${error.eventIndex}]` : "";
        lines.push(`     - ${error.code}: ${error.message}${loc}`);
      }

      for (const anomaly of validation.anomalies) {
        lines.push(`     - ANOMALY ${anomaly.code}: ${anomaly.message} [seq:${anomaly.sequence}]`);
      }
    }
  }

  // Validation summary
  lines.push("");
  lines.push("Validation Summary:");
  lines.push(`  ${result.totalTraces} trace(s)`);
  lines.push(`  ${result.passedTraces} passed`);
  lines.push(`  ${result.failedTraces} failed`);
  lines.push(`  ${result.totalErrors} error(s)`);
  lines.push(`  ${result.totalAnomalies} anomal(y/ies)`);
  lines.push(`  ${result.durationMs}ms`);

  // Coverage report
  if (result.coverage) {
    lines.push("");
    lines.push(reportCoverageToConsole(result.coverage));
  }

  // Graph coverage report
  if (result.graphCoverage) {
    lines.push("");
    lines.push(reportGraphToConsole(result.graphCoverage));
  }

  // Model drift report
  if (result.drift) {
    lines.push("");
    lines.push(reportDriftToConsole(result.drift));
  }

  return lines.join("\n");
}

// ── JSON Reporter ─────────────────────────────────────────

/**
 * Format CI results as JSON.
 *
 * Produces machine-readable output for CI artifacts,
 * programmatic consumption, and historical tracking.
 * Includes both validation results and coverage report.
 */
export function reportToJSON(result: TraceCIResult): string {
  return JSON.stringify(result, null, 2);
}

// ── GitHub Actions Reporter ───────────────────────────────

/**
 * Format validation errors as GitHub Actions annotations.
 *
 * These appear as inline comments on PRs when running in
 * GitHub Actions. Format: ::error file=... line=... title=...::
 *
 * @see https://docs.github.com/en/actions/using-workflows/workflow-commands-for-github-actions
 */
export function reportToGitHubAnnotations(result: TraceCIResult): string[] {
  const lines: string[] = [];

  for (const validation of result.results) {
    if (validation.valid) continue;

    for (const error of validation.errors) {
      const line = error.eventIndex !== undefined ? error.eventIndex + 1 : 1;
      lines.push(
        `::error file=trace,title=Trace Validation: ${error.code}::` +
        `${validation.traceId}: ${error.message} (line ${line})`
      );
    }

    for (const anomaly of validation.anomalies) {
      lines.push(
        `::error file=trace,title=Replay Anomaly: ${anomaly.code}::` +
        `${validation.traceId}: ${anomaly.message} (sequence ${anomaly.sequence})`
      );
    }
  }

  return lines;
}

// ── Fail message ──────────────────────────────────────────

/**
 * Get a concise failure message for CI exit.
 */
export function getFailureMessage(result: TraceCIResult): string {
  const failedIds = result.results
    .filter((r) => !r.valid)
    .map((r) => r.traceId);

  if (failedIds.length === 0) {
    // Failed due to model drift
    if (result.drift && !result.drift.aligned) {
      return `Model drift detected: ${result.drift.driftCount} drift(s) — ${reportDriftSummary(result.drift)}`;
    }
    // Failed due to coverage threshold
    if (result.coverage) {
      const ratio = result.coverage.coverage.ratio;
      if (ratio !== undefined) {
        return `Coverage below threshold: ${(ratio * 100).toFixed(0)}% (${reportCoverageSummary(result.coverage)})`;
      }
    }
    return "Unknown failure";
  }

  if (failedIds.length <= 3) {
    return `Trace validation failed: ${failedIds.join(", ")}`;
  }

  return `Trace validation failed: ${failedIds.length} traces (${failedIds.slice(0, 3).join(", ")}, ...)`;
}
