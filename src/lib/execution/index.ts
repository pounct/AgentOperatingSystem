// ============================================================
// Phoenix v8 Execution Engine — Public API
//
// Singleton initialization and re-exports for all execution
// engine modules: store, context builder, and engine.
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

// Re-export platform types used by consumers
export type {
  ExecutionRecord,
  ExecutionStepRecord,
  ExecutionQuery,
  ExecutionStats,
  ExecutionStatus,
  ExecutionContext,
} from "@/lib/platform/types";
