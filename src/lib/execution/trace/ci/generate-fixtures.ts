// ============================================================
// Phoenix Trace CI — Generate Fixtures from Dead Zones
//
// Executes the dead zone → fixture generation pipeline:
//   1. Load all fixture traces
//   2. Build coverage graph
//   3. Detect dead zones
//   4. Generate fixture traces for each dead zone
//   5. Output results (console + optional file write)
//
// Usage:
//   bun run src/lib/execution/trace/ci/generate-fixtures.ts
//
// This script is READ-ONLY by default — it reports what
// fixtures SHOULD be generated without writing files.
// Use --write flag to actually write fixture files.
//
// Exit codes:
//   0 = success (may have dead zones or may be fully covered)
//   1 = error during analysis
// ============================================================

import { TraceCIValidator } from "./TraceCIValidator";
import { FixtureTraceSource } from "./TraceCISources";
import { DeadZoneFixtureGenerator } from "../coverage/graph/DeadZoneFixtureGenerator";
import { reportGraphToConsole, reportGraphSummary } from "../coverage/graph/GraphReporter";
import { CoverageGraphEngine } from "../coverage/graph/CoverageGraphEngine";
import { TraceValidator } from "../validator/TraceValidator";
import { resolve, join } from "node:path";
import { writeFileSync, mkdirSync } from "node:fs";

async function main(): Promise<void> {
  const writeMode = process.argv.includes("--write");
  const fixtureDir = resolve(process.cwd(), "tests/fixtures/traces");

  const lines: string[] = [];

  lines.push("🔍 Dead Zone → Fixture Generator");
  lines.push("═".repeat(50));
  lines.push("");

  // Phase 1: Load existing traces
  const source = new FixtureTraceSource(fixtureDir);
  const traces = await source.load();
  const validator = new TraceValidator();

  lines.push(`Loaded ${traces.length} traces from ${fixtureDir}`);
  lines.push("");

  // Phase 2: Validate all traces
  const validTraces: typeof traces = [];
  let invalidCount = 0;

  for (const trace of traces) {
    const result = validator.validate(trace);
    if (result.valid) {
      validTraces.push(trace);
    } else {
      invalidCount++;
      const traceId = trace[0]?.executionId ?? "unknown";
      lines.push(`  ⚠ Invalid trace: ${traceId} (${result.errors.length} errors)`);
    }
  }

  lines.push(`Valid traces: ${validTraces.length} / ${traces.length}`);
  lines.push("");

  // Phase 3: Build coverage graph
  const graphEngine = new CoverageGraphEngine();
  const graphReport = graphEngine.build(validTraces);

  lines.push("── Current Coverage ──");
  lines.push(reportGraphToConsole(graphReport));
  lines.push("");

  // Phase 4: Generate fixtures for dead zones
  const deadZones = graphReport.graph.deadZones;

  if (deadZones.length === 0) {
    lines.push("✅ No dead zones detected — full graph coverage!");
    lines.push("");
    console.log(lines.join("\n"));
    return;
  }

  lines.push("── Fixture Generation ──");
  lines.push("");

  const generator = new DeadZoneFixtureGenerator();
  const result = generator.generateAll(deadZones);

  for (const fixture of result.fixtures) {
    if (fixture.exerciseable) {
      lines.push(`  📝 ${fixture.targetDeadZone.id}`);
      lines.push(`     → ${fixture.suggestedFilename}`);
      if (fixture.expectedPath) {
        lines.push(`     → Path: ${fixture.expectedPath}`);
      }
      lines.push(`     → Events: ${fixture.trace.length}`);
      lines.push("");
    } else {
      lines.push(`  💭 ${fixture.targetDeadZone.id} (conceptual)`);
      lines.push(`     → ${fixture.reason}`);
      lines.push("");
    }
  }

  lines.push(`Summary: ${result.exerciseable} exerciseable, ${result.conceptual} conceptual`);
  lines.push("");

  // Phase 5: Write fixtures if --write flag is set
  if (writeMode && result.exerciseable > 0) {
    lines.push("── Writing Fixtures ──");
    lines.push("");

    for (const fixture of result.fixtures) {
      if (!fixture.exerciseable) continue;

      const filePath = join(fixtureDir, fixture.suggestedFilename);

      try {
        writeFileSync(filePath, JSON.stringify(fixture.trace, null, 2) + "\n", "utf-8");
        lines.push(`  ✅ Written: ${fixture.suggestedFilename}`);
      } catch (err) {
        lines.push(`  ❌ Failed to write ${fixture.suggestedFilename}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    lines.push("");
    lines.push("→ Run `bun run trace:validate` to verify new fixtures.");
    lines.push("");
  } else if (result.exerciseable > 0) {
    lines.push("── Dry Run (no files written) ──");
    lines.push("");
    lines.push("To write fixtures, run:");
    lines.push("  bun run trace:generate --write");
    lines.push("");
  }

  console.log(lines.join("\n"));
}

main().catch((err) => {
  console.error("Fatal: Fixture generator failed:", err);
  process.exit(1);
});
