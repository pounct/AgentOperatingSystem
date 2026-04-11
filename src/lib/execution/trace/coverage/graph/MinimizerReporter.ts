// ============================================================
// Phoenix Trace Coverage Graph — Minimizer Reporter
//
// Formats minimization results for console and JSON output.
//
// Design rule: Reporter NEVER changes minimization data.
//              It only formats existing MinimizationResult.
//
// Reference: docs/phoenix-contribution-constitution.md (Article 23)
// ============================================================

import type { MinimizationResult } from "./types";

// ── Console Reporter ──────────────────────────────────────

/**
 * Format minimization result for console output.
 *
 * Shows:
 *   - Summary: essential vs redundant counts
 *   - Coverage comparison: before vs after
 *   - Essential fixtures with their unique contributions
 *   - Redundant fixtures (candidates for removal)
 *   - Recommendation
 */
export function reportMinimizationToConsole(result: MinimizationResult): string {
  const lines: string[] = [];

  // Header
  lines.push("Trace Minimization Report");
  lines.push("═".repeat(40));

  // Summary
  lines.push("");
  lines.push(`Total fixtures:  ${result.totalFixtures}`);
  lines.push(`Essential:       ${result.essentialCount} (required for coverage)`);
  lines.push(`Redundant:       ${result.redundantCount} (candidates for removal)`);
  lines.push(`Reduction:       ${result.reduction}%`);

  if (result.redundantCount === 0) {
    lines.push("");
    lines.push("✅ All fixtures are essential — suite is already minimal.");
    return lines.join("\n");
  }

  // Coverage comparison
  lines.push("");
  lines.push("── Coverage Comparison ──");
  lines.push("");

  const fmt = (n: number) => `${(n * 100).toFixed(0)}%`;
  const before = result.coverageBefore;
  const after = result.coverageAfter;

  lines.push(
    `  Transitions: ${fmt(before.transitionCoverage)} → ${fmt(after.transitionCoverage)}` +
    (after.transitionCoverage >= before.transitionCoverage ? " ✔" : " ⚠ decreased")
  );
  lines.push(
    `  States:      ${fmt(before.stateCoverage)} → ${fmt(after.stateCoverage)}` +
    (after.stateCoverage >= before.stateCoverage ? " ✔" : " ⚠ decreased")
  );
  lines.push(
    `  Paths:       ${before.uniquePaths} unique → ${after.uniquePaths} unique` +
    (after.uniquePaths >= before.uniquePaths ? " ✔" : " ⚠ decreased")
  );

  if (!result.coveragePreserved) {
    lines.push("");
    lines.push("  ⚠ WARNING: Removing redundant fixtures would reduce coverage!");
    lines.push("  This should not happen — review minimization algorithm.");
  }

  // Essential fixtures
  if (result.essential.length > 0) {
    lines.push("");
    lines.push("── Essential Fixtures ──");
    lines.push("");

    for (const fixture of result.essential) {
      const parts: string[] = [];

      if (fixture.uniqueTransitions.length > 0) {
        parts.push(`${fixture.uniqueTransitions.length} unique transition(s)`);
      }
      if (fixture.uniquePath) {
        parts.push("unique path");
      }
      if (fixture.uniqueStates.length > 0) {
        parts.push(`${fixture.uniqueStates.length} unique state(s)`);
      }

      const contributionStr = parts.length > 0
        ? ` (${parts.join(", ")})`
        : "";

      lines.push(`  ✔ ${fixture.filename}${contributionStr}`);

      // Show unique transitions detail
      if (fixture.uniqueTransitions.length > 0) {
        for (const t of fixture.uniqueTransitions) {
          const [from, to, authority] = t.split("|");
          lines.push(`      ↳ ${from} → ${to} (${authority})`);
        }
      }

      // Show path if unique
      if (fixture.uniquePath && fixture.pathSignature) {
        lines.push(`      ↳ path: ${fixture.pathSignature}`);
      }
    }
  }

  // Redundant fixtures
  if (result.redundant.length > 0) {
    lines.push("");
    lines.push("── Redundant Fixtures (safe to remove) ──");
    lines.push("");

    for (const fixture of result.redundant) {
      const pathInfo = fixture.pathSignature
        ? ` — path: ${fixture.pathSignature}`
        : "";
      lines.push(`  ✘ ${fixture.filename}${pathInfo}`);
      lines.push(`      (${fixture.transitions.length} transition(s), all already covered)`);
    }
  }

  // Recommendation
  lines.push("");
  lines.push("── Recommendation ──");
  lines.push("");
  lines.push(`  Remove ${result.redundantCount} redundant fixture(s) to achieve minimal suite.`);

  if (result.redundant.length > 0) {
    lines.push("");
    lines.push("  Files to remove:");
    for (const fixture of result.redundant) {
      lines.push(`    tests/fixtures/traces/${fixture.filename}`);
    }
  }

  lines.push("");
  lines.push(`  Result: ${result.essentialCount} fixtures → 100% of current coverage`);

  return lines.join("\n");
}

// ── JSON Reporter ─────────────────────────────────────────

/**
 * Format minimization result as JSON.
 */
export function reportMinimizationToJSON(result: MinimizationResult): string {
  return JSON.stringify(result, null, 2);
}

// ── Compact Summary ───────────────────────────────────────

/**
 * Format a single-line minimization summary.
 *
 * @example
 * "Min: 5/7 essential (29% reduction) — coverage preserved ✔"
 */
export function reportMinimizationSummary(result: MinimizationResult): string {
  const preserved = result.coveragePreserved ? "coverage preserved ✔" : "⚠ coverage loss";

  if (result.redundantCount === 0) {
    return `Min: ${result.totalFixtures}/${result.totalFixtures} essential — already minimal ✔`;
  }

  return `Min: ${result.essentialCount}/${result.totalFixtures} essential (${result.reduction}% reduction) — ${preserved}`;
}
