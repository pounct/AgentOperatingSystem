// ============================================================
// Phoenix Trace Module — Barrel Exports
//
// Central access point for the trace subsystem:
//   - Extractor:  JournalEntry[] → TraceEvent[]
//   - Validator:  TraceEvent[]   → TraceValidationResult
//   - Replay:     TraceEvent[]   → ReplayResult (state reconstruction)
//   - Coverage:   TraceEvent[][] → CoverageReport (completeness)
//   - CI:         fixtures → validate → coverage → pass/fail
//
// Pipeline: Journal → Extract → Validate → Replay → Coverage → CI Gate
//
// Reference: docs/phoenix-execution-trace-spec.md
//            docs/phoenix-invariants.md (I18: coverage completeness)
// ============================================================

export { extractTrace, extractAndValidate } from "./extractor";
export type { TraceExtractionResult, TraceExtractionStats } from "./extractor";

export * from "./validator";
export * from "./replay";
export * from "./coverage";
export * from "./ci";
