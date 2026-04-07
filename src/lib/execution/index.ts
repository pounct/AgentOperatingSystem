// ============================================================
// Phoenix v8.6 Execution Engine — Public API
//
// Singleton initialization and re-exports for all execution
// engine modules: store, context, engine, policies, GC, and
// v8.5 safety layer (budget, admission, monitor, watchdog,
// scheduler pressure, journal) + v8.6 circuit breaker.
//
// Usage:
//   import { getExecutionEngine, getExecutionBudget, getCircuitBreaker } from "@/lib/execution";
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

// v8.5 — Runtime Safety Layer
export {
  ExecutionBudget,
  initExecutionBudget,
  getExecutionBudget,
} from "./executionBudget";
export type {
  BudgetState,
  ConsumeResult,
} from "./executionBudget";

export {
  ExecutionAdmissionGate,
  initAdmissionGate,
  getAdmissionGate,
  DEFAULT_ADMISSION_WATERMARKS,
} from "./executionAdmission";
export type {
  AdmissionDecision,
  AdmissionContext,
  AdmissionResult,
  AdmissionWatermarks,
  AdmissionStats,
} from "./executionAdmission";

export {
  ExecutionMonitor,
  initExecutionMonitor,
  getExecutionMonitor,
  DEFAULT_MONITOR_CONFIG,
} from "./executionMonitor";
export type {
  ExecutionMonitorConfig,
  MonitoredExecution,
  ExecutionMonitorStats,
} from "./executionMonitor";

export {
  RuntimeWatchdog,
  initRuntimeWatchdog,
  getRuntimeWatchdog,
  DEFAULT_WATCHDOG_CONFIG,
} from "./runtimeWatchdog";
export type {
  WatchdogConfig,
  WatchdogLoopStatus,
  WatchdogStats,
} from "./runtimeWatchdog";

export {
  SchedulerPressureController,
  initSchedulerPressure,
  getSchedulerPressure,
  DEFAULT_PRESSURE_CONFIG,
} from "./schedulerPressure";
export type {
  PressureLevel,
  PressureSignals,
  PressureAssessment,
  SchedulerPressureConfig,
  PressureStats,
} from "./schedulerPressure";

export {
  ExecutionJournal,
  initExecutionJournal,
  getExecutionJournal,
  DEFAULT_JOURNAL_CONFIG,
} from "./executionJournal";
export type {
  JournalEntryType,
  JournalEntry,
  JournalConfig,
  JournalStats,
} from "./executionJournal";

// v8.6 — Circuit Breaker (restart storm prevention)
export {
  LoopCircuitBreaker,
  initCircuitBreaker,
  getCircuitBreaker,
  DEFAULT_CIRCUIT_CONFIG,
} from "./circuitBreaker";
export type {
  CircuitState,
  CircuitBreakerConfig,
  LoopCircuitState,
  CircuitBreakerStats,
} from "./circuitBreaker";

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
