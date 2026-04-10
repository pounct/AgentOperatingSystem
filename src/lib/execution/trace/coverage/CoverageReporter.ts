// ============================================================
// Phoenix Trace Coverage — Reporter
//
// Formats coverage reports for different output targets:
//   - Console (human-readable, structured)
//   - JSON (machine-readable, CI artifacts)
//
// Design rule: Reporter NEVER changes coverage data.
//              It only formats existing CoverageReport.
// ============================================================

import type { CoverageReport, CoverageGap } from "./types";

// ── Console Reporter ──────────────────────────────────────

/**
 * Format coverage report for console output.
 *
 * Produces human-readable output showing:
 *   - Coverage ratio and counts
 *   - Observed paths (with occurrence counts)
 *   - Missing paths (gaps) grouped by severity
 *
 * @example
 * ```
 * Coverage Report
 * ---------------
 * Traces: 12 | Unique paths: 4
 * Coverage: 4 / 8 (50%)
 *
 * Observed Paths:
 *   ✔ [3x] START → RUNNING → STEP → FAIL(policy) → FAILED
 *   ✔ [1x] START → RUNNING → FAIL(policy) → FAILED
 *
 * Missing Paths (4 gaps):
 *   ✘ [HIGH] Policy denies execution before any phase runs
 *   ✘ [MED]  Phase itself reports failure
 * ```
 */
export function reportCoverageToConsole(report: CoverageReport): string {
  const lines: string[] = [];

  // Header
  lines.push("Coverage Report");
  lines.push("─".repeat(40));

  // Metrics
  const ratio = report.coverage.ratio;
  const ratioStr = ratio !== undefined
    ? `${(ratio * 100).toFixed(0)}%`
    : "N/A (no expected paths)";

  lines.push(
    `Traces: ${report.totalTraces} | Unique paths: ${report.uniquePaths}`
  );

  if (ratio !== undefined) {
    lines.push(
      `Coverage: ${report.coverage.observedPaths} / ${report.coverage.expectedPaths} (${ratioStr})`
    );
  } else {
    lines.push(
      `Observed paths: ${report.coverage.observedPaths} (no expected paths defined)`
    );
  }

  lines.push("");

  // CQI (Coverage Quality Index)
  if (report.cqi) {
    const cqi = report.cqi;
    const cqiPercent = (cqi.score * 100).toFixed(0);
    lines.push(
      `CQI: ${cqiPercent}% ` +
      `(HIGH: ${cqi.high}/${cqi.highTotal} ` +
      `MED: ${cqi.medium}/${cqi.mediumTotal} ` +
      `LOW: ${cqi.low}/${cqi.lowTotal})`
    );
    lines.push("");
  }

  // Observed paths
  if (report.paths.length > 0) {
    lines.push("Observed Paths:");
    for (const path of report.paths) {
      const countStr = path.count > 1 ? ` [${path.count}x]` : "";
      lines.push(`  ✔${countStr} ${path.signature}`);
    }
    lines.push("");
  } else {
    lines.push("No observed paths.");
    lines.push("");
  }

  // Gaps
  if (report.gaps.length > 0) {
    lines.push(`Missing Paths (${report.gaps.length} gaps):`);
    for (const gap of report.gaps) {
      const severityLabel = formatSeverityLabel(gap.severity);
      lines.push(`  ✘ ${severityLabel} ${gap.description}`);
    }
    lines.push("");
  }

  // Summary assessment
  if (ratio !== undefined) {
    if (ratio >= 1.0) {
      lines.push("✅ Full coverage — all expected paths observed.");
    } else if (ratio >= 0.6) {
      lines.push(`⚠️  Partial coverage — ${report.gaps.length} path(s) missing.`);
    } else {
      lines.push(`❌ Low coverage — ${report.gaps.length} of ${report.coverage.expectedPaths} paths missing.`);
    }
  }

  return lines.join("\n");
}

// ── JSON Reporter ─────────────────────────────────────────

/**
 * Format coverage report as JSON.
 *
 * Produces machine-readable output for CI artifacts,
 * programmatic consumption, and historical tracking.
 */
export function reportCoverageToJSON(report: CoverageReport): string {
  return JSON.stringify(report, null, 2);
}

// ── Compact Summary ───────────────────────────────────────

/**
 * Format a single-line coverage summary.
 *
 * Useful for log lines, status badges, and CI summaries.
 *
 * @example
 * "Coverage: 4/8 (50%) — 4 gaps [HIGH:1 MED:2 LOW:1]"
 */
export function reportCoverageSummary(report: CoverageReport): string {
  const ratio = report.coverage.ratio;
  const ratioStr = ratio !== undefined
    ? `${(ratio * 100).toFixed(0)}%`
    : "N/A";

  const countStr = ratio !== undefined
    ? `${report.coverage.observedPaths}/${report.coverage.expectedPaths}`
    : `${report.coverage.observedPaths}`;

  // Include CQI in summary if available
  const cqiStr = report.cqi ? ` CQI: ${(report.cqi.score * 100).toFixed(0)}%` : "";

  if (report.gaps.length === 0) {
    return `Coverage: ${countStr} (${ratioStr})${cqiStr} — full coverage ✔`;
  }

  const highGaps = report.gaps.filter((g) => g.severity === "high").length;
  const medGaps = report.gaps.filter((g) => g.severity === "medium").length;
  const lowGaps = report.gaps.filter((g) => g.severity === "low").length;

  const parts: string[] = [];
  if (highGaps > 0) parts.push(`HIGH:${highGaps}`);
  if (medGaps > 0) parts.push(`MED:${medGaps}`);
  if (lowGaps > 0) parts.push(`LOW:${lowGaps}`);

  return `Coverage: ${countStr} (${ratioStr})${cqiStr} — ${report.gaps.length} gaps [${parts.join(" ")}]`;
}

// ── Severity Helpers ──────────────────────────────────────

function formatSeverityLabel(severity: CoverageGap["severity"]): string {
  switch (severity) {
    case "high":
      return "[HIGH]";
    case "medium":
      return "[MED] ";
    case "low":
      return "[LOW] ";
  }
}
