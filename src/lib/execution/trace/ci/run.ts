// ============================================================
// Phoenix Trace CI — Run Script
//
// Executable CI entry point.
// Loads fixture traces, validates, replays, measures coverage,
// reports, exits with code.
//
// Pipeline:
//   Sources.load() → TraceValidator.validate()
//                   → ReplayEngine.replayAll()
//                   → CoverageIndex.build()          (path coverage + CQI)
//                   → CoverageGraphEngine.build()    (graph coverage + dead zones)
//                   → TraceMinimizer.analyze()       (minimization report)
//                   → aggregate
//
// Usage:
//   bun run src/lib/execution/trace/ci/run.ts
//
// Exit codes:
//   0 = all traces valid (and coverage meets threshold if enforced)
//   1 = one or more traces invalid (or coverage too low)
//
// NO --skip flag. NO --tolerant mode.
// Architecture violations ALWAYS fail the build.
// ============================================================

import { TraceCIValidator } from "./TraceCIValidator";
import { FixtureTraceSource } from "./TraceCISources";
import { reportToConsole, getFailureMessage } from "./TraceCIReporter";
import { TraceMinimizer } from "../coverage/graph/TraceMinimizer";
import { reportMinimizationSummary } from "../coverage/graph/MinimizerReporter";
import { TraceValidator } from "../validator/TraceValidator";
import { resolve, join } from "node:path";
import { readdir, readFile } from "node:fs/promises";
import type { TraceEvent } from "../validator/types";

async function main(): Promise<void> {
  const fixtureDir = resolve(process.cwd(), "tests/fixtures/traces");

  const ci = new TraceCIValidator({
    sources: [new FixtureTraceSource(fixtureDir)],
    failOnFirstError: false,
    failOnAnomaly: true,
    // Coverage is always computed and reported.
    // Set failOnLowCoverage: true to enforce minimum coverage.
    failOnLowCoverage: false,
    minCoverageRatio: 0.5,
  });

  const result = await ci.run();

  // Always print console report (includes coverage)
  console.log(reportToConsole(result));

  // Informational: minimization report (never affects pass/fail)
  if (result.passed && result.totalTraces > 0) {
    try {
      const minimizer = await buildMinimizer(fixtureDir);
      if (minimizer) {
        console.log("");
        console.log(minimizer.report);
      }
    } catch {
      // Minimization is informational only — don't fail CI
    }
  }

  if (!result.passed) {
    // Always print GitHub annotations if in CI
    if (process.env.GITHUB_ACTIONS === "true") {
      const { reportToGitHubAnnotations } = await import("./TraceCIReporter");
      for (const annotation of reportToGitHubAnnotations(result)) {
        console.log(annotation);
      }
    }

    console.error(`\n💥 ${getFailureMessage(result)}`);
    process.exit(1);
  }
}

/**
 * Build minimizer analysis from fixture directory.
 * Returns null if no valid fixtures found.
 */
async function buildMinimizer(
  fixtureDir: string
): Promise<{ report: string } | null> {
  const validator = new TraceValidator();

  let files: string[];
  try {
    const allFiles = await readdir(fixtureDir);
    files = allFiles.filter((f) => f.endsWith(".json")).sort();
  } catch {
    return null;
  }

  const validInputs: Array<{ trace: TraceEvent[]; filename: string }> = [];

  for (const filename of files) {
    const filePath = join(fixtureDir, filename);

    try {
      const raw = await readFile(filePath, "utf-8");
      const parsed = JSON.parse(raw) as unknown;

      if (!Array.isArray(parsed)) continue;

      const trace = parsed as TraceEvent[];
      const validation = validator.validate(trace);

      if (validation.valid) {
        validInputs.push({ trace, filename });
      }
    } catch {
      // Skip unparseable files
    }
  }

  if (validInputs.length === 0) return null;

  const minimizer = new TraceMinimizer();
  const minResult = minimizer.analyze(validInputs);

  const report = `Minimization: ${reportMinimizationSummary(minResult)}`;

  return { report };
}

main().catch((err) => {
  console.error("Fatal: Trace CI plugin failed to run:", err);
  process.exit(1);
});
