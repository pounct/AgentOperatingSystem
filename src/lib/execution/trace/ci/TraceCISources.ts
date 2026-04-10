// ============================================================
// Phoenix Trace CI Plugin — Sources
//
// Pluggable trace sources for CI validation.
// Currently supports JSON fixture files.
//
// Fixture files live in: tests/fixtures/traces/*.json
// Each file contains a single TraceEvent[] array.
//
// Design rule: Sources load data only. No validation, no mutation.
// ============================================================

import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import type { TraceEvent } from "../validator/types";
import type { TraceSource } from "./types";

// ── Fixture Trace Source ──────────────────────────────────

/**
 * Loads trace fixtures from a directory of JSON files.
 *
 * Each JSON file must contain an array of TraceEvent objects.
 * Files that fail to parse are reported as errors, not silently skipped.
 *
 * @example
 * ```ts
 * const source = new FixtureTraceSource("tests/fixtures/traces");
 * const traces = await source.load();
 * // traces[0] = TraceEvent[] from first .json file
 * ```
 */
export class FixtureTraceSource implements TraceSource {
  readonly name: string;
  private readonly directory: string;

  /**
   * @param directory - Path to directory containing trace fixture JSON files
   */
  constructor(directory: string) {
    this.name = `fixtures:${directory}`;
    this.directory = directory;
  }

  /**
   * Load all trace fixtures from the configured directory.
   *
   * Reads all *.json files, parses each as TraceEvent[].
   * Non-existent directory returns empty array (no traces to validate).
   * Invalid JSON or malformed traces throw — CI must fail loudly.
   *
   * @returns Array of trace arrays
   */
  async load(): Promise<TraceEvent[][]> {
    let files: string[];

    try {
      files = await readdir(this.directory);
    } catch {
      // Directory doesn't exist — return empty (no fixtures yet)
      return [];
    }

    const jsonFiles = files.filter((f) => f.endsWith(".json")).sort();

    if (jsonFiles.length === 0) {
      return [];
    }

    const traces: TraceEvent[][] = [];

    for (const file of jsonFiles) {
      const filePath = join(this.directory, file);
      const raw = await readFile(filePath, "utf-8");

      const parsed = JSON.parse(raw) as unknown;

      if (!Array.isArray(parsed)) {
        throw new Error(
          `[TraceCI] Fixture ${file} must contain a JSON array of TraceEvent objects`
        );
      }

      traces.push(parsed as TraceEvent[]);
    }

    return traces;
  }
}

// ── Static Trace Source ───────────────────────────────────

/**
 * In-memory trace source for programmatic use (tests, dynamic scenarios).
 *
 * @example
 * ```ts
 * const source = new StaticTraceSource("test-traces", [trace1, trace2]);
 * const traces = await source.load();
 * ```
 */
export class StaticTraceSource implements TraceSource {
  readonly name: string;
  private readonly traces: TraceEvent[][];

  /**
   * @param name - Human-readable source name
   * @param traces - Array of trace arrays
   */
  constructor(name: string, traces: TraceEvent[][]) {
    this.name = name;
    this.traces = traces;
  }

  async load(): Promise<TraceEvent[][]> {
    return this.traces;
  }
}
