// ============================================================
// Phoenix Trace CI — Run Script
//
// Executable CI entry point.
// Loads fixture traces, validates, replays, measures coverage,
// reports, exits with code.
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
import { resolve } from "node:path";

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

main().catch((err) => {
  console.error("Fatal: Trace CI plugin failed to run:", err);
  process.exit(1);
});
