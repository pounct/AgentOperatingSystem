// ============================================================
// Phoenix Trace Module — Barrel Exports
//
// Central access point for the trace subsystem:
//   - Extractor: JournalEntry[] → TraceEvent[]
//   - Validator: TraceEvent[] → TraceValidationResult
//   - Replay:    TraceEvent[]  → ReplayResult (state reconstruction)
//
// Pipeline: Journal → Extract → Validate → Replay
//
// Reference: docs/phoenix-execution-trace-spec.md
// ============================================================

export { extractTrace, extractAndValidate } from "./extractor";
export type { TraceExtractionResult, TraceExtractionStats } from "./extractor";

export * from "./validator";
export * from "./replay";
