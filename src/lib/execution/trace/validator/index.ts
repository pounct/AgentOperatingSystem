// ============================================================
// Phoenix Trace Validator — Barrel Exports
//
// Exports all trace validation types, rules, and the main
// TraceValidator class.
//
// Usage:
//   import { TraceValidator, TraceEvent } from "@/lib/execution/trace/validator";
// ============================================================

export * from "./types";
export * from "./TraceValidator";

export { orderingRule } from "./rules/ordering.rule";
export { completenessRule } from "./rules/completeness.rule";
export { outcomeRule } from "./rules/outcome.rule";
export { authorityRule } from "./rules/authority.rule";
export { lifecycleRule } from "./rules/lifecycle.rule";
export { invariantRule } from "./rules/invariant.rule";
export { integrityRule } from "./rules/integrity.rule";
