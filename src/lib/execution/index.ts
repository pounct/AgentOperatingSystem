// ============================================================
// Phoenix v8 Execution Engine — Public API
//
// Singleton initialization and re-exports for all execution
// engine modules: store, context builder, engine, and policies.
//
// Usage:
//   import { getExecutionEngine, ExecutionStore } from "@/lib/execution";
//   const engine = getExecutionEngine();
// ============================================================

export { ExecutionStore } from "./store";
export {
  createExecutionContext,
  mergeContext,
  contextToLogFields,
} from "./context";
export {
  ExecutionEngine,
  initExecutionEngine,
  getExecutionEngine,
} from "./engine";
export {
  ExecutionPolicyEnforcer,
  DEFAULT_EXECUTION_POLICY,
  PolicyViolation,
} from "./policies";
export {
  ExecutionGC,
  initExecutionGC,
  getExecutionGC,
  DEFAULT_RETENTION_POLICY,
} from "./gc";
export type {
  RetentionPolicy,
  GCStats,
  SweepResult,
} from "./gc";

// Re-export platform types used by consumers
export type {
  ExecutionRecord,
  ExecutionStepRecord,
  ExecutionQuery,
  ExecutionStats,
  ExecutionStatus,
  ExecutionContext,
  ExecutionPolicy,
} from "@/lib/platform/types";
