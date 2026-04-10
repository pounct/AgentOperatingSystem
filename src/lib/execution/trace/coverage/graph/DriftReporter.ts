// ============================================================
// Phoenix Trace Coverage Graph — Drift Reporter
//
// Formats model drift results for console and JSON output.
//
// Design rule: Reporter NEVER changes drift data.
//              It only formats existing DriftResult.
//
// Reference: docs/phoenix-invariants.md (I21: model alignment)
// ============================================================

import type { DriftResult, DriftDetection } from "./types";

// ── Console Reporter ──────────────────────────────────────

/**
 * Format drift result for console output.
 *
 * Shows:
 *   - Alignment status (aligned / drift detected)
 *   - Summary counts by drift type
 *   - Each drift with severity and description
 *   - Remediation suggestion
 */
export function reportDriftToConsole(result: DriftResult): string {
  const lines: string[] = [];

  // Header
  lines.push("Model Drift Detection");
  lines.push("═".repeat(40));

  // Alignment status
  if (result.aligned) {
    lines.push("");
    lines.push("✅ Model aligned — all observations match expected model.");
    lines.push("");
    lines.push(`  ${result.totalTraces} trace(s) analyzed`);
    lines.push(`  ${result.modelPaths} expected paths`);
    lines.push(`  ${result.modelTransitions} expected transitions`);
    lines.push(`  ${result.modelStates} expected states`);
    return lines.join("\n");
  }

  // Drift detected
  lines.push("");
  lines.push(`⚠️  MODEL DRIFT DETECTED — ${result.driftCount} drift(s)`);
  lines.push("");

  // Summary
  const parts: string[] = [];
  if (result.stateDrifts.length > 0) {
    parts.push(`${result.stateDrifts.length} CRITICAL state drift(s)`);
  }
  if (result.transitionDrifts.length > 0) {
    const criticalCount = result.transitionDrifts.filter(d => d.severity === "critical").length;
    const highCount = result.transitionDrifts.filter(d => d.severity === "high").length;
    if (criticalCount > 0) parts.push(`${criticalCount} critical transition drift(s)`);
    if (highCount > 0) parts.push(`${highCount} transition drift(s)`);
  }
  if (result.pathDrifts.length > 0) {
    parts.push(`${result.pathDrifts.length} path drift(s)`);
  }
  lines.push(`  ${parts.join(", ")}`);
  lines.push("");

  // State drifts (most severe)
  if (result.stateDrifts.length > 0) {
    lines.push("── State Drifts (CRITICAL) ──");
    lines.push("");
    for (const drift of result.stateDrifts) {
      lines.push(`  🔴 ${drift.id}`);
      lines.push(`     ${drift.description}`);
      lines.push(`     Source: ${drift.source}`);
      lines.push("");
    }
  }

  // Transition drifts
  if (result.transitionDrifts.length > 0) {
    lines.push("── Transition Drifts ──");
    lines.push("");
    for (const drift of result.transitionDrifts) {
      const icon = drift.severity === "critical" ? "🔴" : "🟠";
      lines.push(`  ${icon} ${drift.id}`);
      lines.push(`     ${drift.description}`);
      lines.push(`     Source: ${drift.source}`);
      lines.push("");
    }
  }

  // Path drifts
  if (result.pathDrifts.length > 0) {
    lines.push("── Path Drifts ──");
    lines.push("");
    for (const drift of result.pathDrifts) {
      lines.push(`  🟡 path: ${drift.id}`);
      lines.push(`     Source: ${drift.source}`);
      lines.push("");
    }
  }

  // Remediation
  lines.push("── Remediation ──");
  lines.push("");
  lines.push("  The model is INCOMPLETE. The system behaves in ways not predicted.");
  lines.push("");
  lines.push("  Actions required:");
  lines.push("  1. Review each drift to determine if it's legitimate behavior");
  lines.push("  2. If legitimate: update EXPECTED_PATHS / EXPECTED_TRANSITIONS");
  lines.push("  3. If illegitimate: investigate why the system produced this behavior");
  lines.push("");
  lines.push("  ⚠️  Until resolved, coverage metrics may be misleading.");
  lines.push("     The model tests what it KNOWS, not what the system DOES.");

  return lines.join("\n");
}

// ── JSON Reporter ─────────────────────────────────────────

/**
 * Format drift result as JSON.
 */
export function reportDriftToJSON(result: DriftResult): string {
  return JSON.stringify(result, null, 2);
}

// ── Compact Summary ───────────────────────────────────────

/**
 * Format a single-line drift summary.
 *
 * @example
 * "Drift: aligned ✔ (7 traces, 10 paths, 9 transitions, 5 states)"
 * "Drift: 2 drift(s) [1 path, 1 transition] — model incomplete ⚠"
 */
export function reportDriftSummary(result: DriftResult): string {
  if (result.aligned) {
    return `Drift: aligned ✔ (${result.totalTraces} traces, ${result.modelPaths} paths, ${result.modelTransitions} transitions, ${result.modelStates} states)`;
  }

  const parts: string[] = [];
  if (result.stateDrifts.length > 0) parts.push(`STATE:${result.stateDrifts.length}`);
  if (result.transitionDrifts.length > 0) parts.push(`TRANS:${result.transitionDrifts.length}`);
  if (result.pathDrifts.length > 0) parts.push(`PATH:${result.pathDrifts.length}`);

  return `Drift: ${result.driftCount} drift(s) [${parts.join(" ")}] — model incomplete ⚠`;
}
