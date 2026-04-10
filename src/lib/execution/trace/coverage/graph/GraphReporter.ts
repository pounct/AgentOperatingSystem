// ============================================================
// Phoenix Trace Coverage Graph — Reporter
//
// Formats graph coverage reports for console and JSON output.
//
// Design rule: Reporter NEVER changes coverage data.
//              It only formats existing CoverageGraphReport.
// ============================================================

import type { CoverageGraphReport, DeadZone } from "./types";

// ── Console Reporter ──────────────────────────────────────

/**
 * Format graph coverage report for console output.
 *
 * Shows:
 *   - State coverage (visited / total)
 *   - Transition coverage (exercised / total)
 *   - Visited states with counts
 *   - Observed transitions with authority and counts
 *   - Dead zones (states and transitions never observed)
 */
export function reportGraphToConsole(report: CoverageGraphReport): string {
  const lines: string[] = [];
  const { graph } = report;

  // Header
  lines.push("Graph Coverage Report");
  lines.push("─".repeat(40));

  // Metrics
  const statePct = (graph.metrics.stateCoverage * 100).toFixed(0);
  const transPct = (graph.metrics.transitionCoverage * 100).toFixed(0);

  lines.push(
    `States: ${graph.metrics.visitedStates}/${graph.metrics.totalStates} (${statePct}%) ` +
    `| Transitions: ${graph.metrics.visitedTransitions}/${graph.metrics.totalTransitions} (${transPct}%)`
  );
  lines.push(`Traces analyzed: ${report.totalTraces}`);
  lines.push("");

  // Visited states
  lines.push("States:");
  for (const node of graph.nodes) {
    const icon = node.reached ? "✔" : "✘";
    const visits = node.reached ? ` [${node.visits}x]` : "";
    lines.push(`  ${icon} ${node.state}${visits}`);
  }
  lines.push("");

  // Observed transitions
  if (graph.transitions.length > 0) {
    lines.push("Transitions (observed):");
    for (const t of graph.transitions) {
      lines.push(`  ${t.from} → ${t.to} (${t.authority}) [${t.count}x]`);
    }
    lines.push("");
  }

  // Dead zones
  if (graph.deadZones.length > 0) {
    lines.push(`Dead Zones (${graph.deadZones.length}):`);
    for (const zone of graph.deadZones) {
      const label = formatDeadZoneLabel(zone);
      lines.push(`  ✘ [${label}] ${zone.description}`);
    }
    lines.push("");
  }

  // Summary
  if (graph.deadZones.length === 0) {
    lines.push("✅ Full graph coverage — all states and transitions observed.");
  } else if (graph.metrics.transitionCoverage >= 0.7) {
    lines.push(`⚠️  Partial graph coverage — ${graph.deadZones.length} dead zone(s).`);
  } else {
    lines.push(`❌ Low graph coverage — ${graph.deadZones.length} dead zone(s) detected.`);
  }

  return lines.join("\n");
}

// ── JSON Reporter ─────────────────────────────────────────

/**
 * Format graph coverage report as JSON.
 */
export function reportGraphToJSON(report: CoverageGraphReport): string {
  return JSON.stringify(report, null, 2);
}

// ── Compact Summary ───────────────────────────────────────

/**
 * Format a single-line graph coverage summary.
 *
 * @example
 * "Graph: 5/5 states (100%) | 7/10 transitions (70%) — 3 dead zones"
 */
export function reportGraphSummary(report: CoverageGraphReport): string {
  const { metrics, deadZones } = report.graph;
  const statePct = (metrics.stateCoverage * 100).toFixed(0);
  const transPct = (metrics.transitionCoverage * 100).toFixed(0);

  const stateStr = `${metrics.visitedStates}/${metrics.totalStates}`;
  const transStr = `${metrics.visitedTransitions}/${metrics.totalTransitions}`;

  if (deadZones.length === 0) {
    return `Graph: ${stateStr} states (${statePct}) | ${transStr} transitions (${transPct}) — full coverage ✔`;
  }

  const highDead = deadZones.filter((z) => z.severity === "high").length;
  const medDead = deadZones.filter((z) => z.severity === "medium").length;
  const lowDead = deadZones.filter((z) => z.severity === "low").length;

  const parts: string[] = [];
  if (highDead > 0) parts.push(`HIGH:${highDead}`);
  if (medDead > 0) parts.push(`MED:${medDead}`);
  if (lowDead > 0) parts.push(`LOW:${lowDead}`);

  return `Graph: ${stateStr} states (${statePct}) | ${transStr} transitions (${transPct}) — ${deadZones.length} dead zones [${parts.join(" ")}]`;
}

// ── Helpers ───────────────────────────────────────────────

function formatDeadZoneLabel(zone: DeadZone): string {
  switch (zone.severity) {
    case "high": return "HIGH";
    case "medium": return "MED";
    case "low": return "LOW";
  }
}
