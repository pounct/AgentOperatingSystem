// ============================================================
// Phoenix Trace CI — Minimize Fixture Suite
//
// Analyzes the current fixture suite to identify redundant
// fixtures that can be removed without reducing coverage.
//
// Pipeline:
//   1. Load all fixture traces (with filenames)
//   2. Validate each trace (skip invalid ones)
//   3. Analyze redundancy via TraceMinimizer
//   4. Report essential vs redundant classification
//
// Usage:
//   bun run src/lib/execution/trace/ci/minimize.ts
//   bun run src/lib/execution/trace/ci/minimize.ts --write    (delete redundant)
//
// Exit codes:
//   0 = analysis complete
//   1 = error during analysis
//
// This script is READ-ONLY by default — it reports what
// fixtures can be removed without actually deleting them.
// Use --write flag to delete redundant fixtures.
//
// Reference: docs/phoenix-contribution-constitution.md (Article 23)
// ============================================================

import { TraceValidator } from "../validator/TraceValidator";
import { TraceMinimizer } from "../coverage/graph/TraceMinimizer";
import {
  reportMinimizationToConsole,
  reportMinimizationSummary,
} from "../coverage/graph/MinimizerReporter";
import { resolve, join } from "node:path";
import { readdir, readFile, unlink } from "node:fs/promises";
import type { TraceEvent } from "../validator/types";

async function main(): Promise<void> {
  const writeMode = process.argv.includes("--write");
  const fixtureDir = resolve(process.cwd(), "tests/fixtures/traces");

  const lines: string[] = [];

  lines.push("🔍 Trace Minimizer");
  lines.push("═".repeat(40));
  lines.push("");

  // Phase 1: Load fixtures with filenames
  const validator = new TraceValidator();
  const validInputs: Array<{ trace: TraceEvent[]; filename: string }> = [];
  let invalidCount = 0;
  let errorCount = 0;

  let files: string[];
  try {
    const allFiles = await readdir(fixtureDir);
    files = allFiles.filter((f) => f.endsWith(".json")).sort();
  } catch {
    lines.push(`❌ No fixture directory found at ${fixtureDir}`);
    console.log(lines.join("\n"));
    process.exit(1);
    return;
  }

  for (const filename of files) {
    const filePath = join(fixtureDir, filename);

    try {
      const raw = await readFile(filePath, "utf-8");
      const parsed = JSON.parse(raw) as unknown;

      if (!Array.isArray(parsed)) {
        lines.push(`  ⚠ Skipping (not array): ${filename}`);
        errorCount++;
        continue;
      }

      const trace = parsed as TraceEvent[];
      const result = validator.validate(trace);

      if (result.valid) {
        validInputs.push({ trace, filename });
      } else {
        invalidCount++;
        const traceId = trace[0]?.executionId ?? "unknown";
        lines.push(`  ⚠ Skipping invalid: ${filename} (${traceId}, ${result.errors.length} error(s))`);
      }
    } catch (err) {
      errorCount++;
      lines.push(`  ⚠ Skipping (parse error): ${filename}`);
    }
  }

  lines.push(`Loaded: ${files.length} files`);
  lines.push(`  Valid:   ${validInputs.length}`);
  lines.push(`  Invalid: ${invalidCount}`);
  lines.push(`  Errors:  ${errorCount}`);
  lines.push("");

  if (validInputs.length === 0) {
    lines.push("❌ No valid fixtures to analyze.");
    console.log(lines.join("\n"));
    process.exit(1);
    return;
  }

  // Phase 2: Analyze redundancy
  const minimizer = new TraceMinimizer();
  const result = minimizer.analyze(validInputs);

  lines.push(reportMinimizationToConsole(result));
  lines.push("");
  lines.push(`Summary: ${reportMinimizationSummary(result)}`);

  // Phase 3: Delete redundant fixtures if --write
  if (writeMode && result.redundant.length > 0) {
    lines.push("");
    lines.push("── Removing Redundant Fixtures ──");
    lines.push("");

    for (const fixture of result.redundant) {
      const filePath = join(fixtureDir, fixture.filename);

      try {
        await unlink(filePath);
        lines.push(`  🗑 Removed: ${fixture.filename}`);
      } catch (err) {
        lines.push(`  ❌ Failed to remove ${fixture.filename}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    lines.push("");
    lines.push("→ Run `bun run trace:validate` to verify remaining fixtures.");
  } else if (result.redundant.length > 0) {
    lines.push("");
    lines.push("── Dry Run (no files removed) ──");
    lines.push("");
    lines.push("To remove redundant fixtures, run:");
    lines.push("  bun run trace:minimize --write");
  }

  lines.push("");
  console.log(lines.join("\n"));
}

main().catch((err) => {
  console.error("Fatal: Trace minimizer failed:", err);
  process.exit(1);
});
