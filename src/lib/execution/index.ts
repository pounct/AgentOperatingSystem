// ============================================================
// Phoenix v9.5 Execution Engine — Public API
//
// Singleton initialization and re-exports for all execution
// engine modules: store, context, engine, policies, GC, and
// v8.5 safety layer (budget, admission, monitor, watchdog,
// scheduler pressure, journal) + v8.6 circuit breaker +
// v8.7 restart rate limiter + failure classification +
// v8.8 runtime snapshot + v8.9 dependency graph +
// v9 Brain Invoker (brain-aware execution layer) +
// v9.5 Execution Pipeline (phases: planning, decision, reflection).
//
// Usage:
//   import { getExecutionEngine, getExecutionBudget, getCircuitBreaker, getBrainInvoker } from "@/lib/execution";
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

// v8.7a — Restart Rate Limiter (restart pacing)
export {
  RestartRateLimiter,
  initRestartRateLimiter,
  getRestartRateLimiter,
  DEFAULT_RATE_LIMITER_CONFIG,
} from "./restartRateLimiter";
export type {
  RestartRateLimiterConfig,
  LoopRateLimitState,
  RestartRateLimiterStats,
} from "./restartRateLimiter";

// v8.7b — Failure Classifier (smart recovery)
export {
  FailureClassifier,
  initFailureClassifier,
  getFailureClassifier,
  DEFAULT_CLASSIFIER_CONFIG,
} from "./failureClassifier";
export type {
  FailureCategory,
  RecoveryStrategy,
  ClassifiedFailure,
  CategoryStats,
  FailureClassifierConfig,
  FailureClassifierStats,
} from "./failureClassifier";

// v8.8 — Runtime State Snapshot (crash recovery)
export {
  RuntimeSnapshotter,
  initRuntimeSnapshotter,
  getRuntimeSnapshotter,
  DEFAULT_SNAPSHOT_CONFIG,
} from "./runtimeSnapshot";
export type {
  RuntimeSnapshot,
  RuntimeSnapshotConfig,
  RuntimeSnapshotStats,
  SnapshotLoopState,
  SnapshotExecutionState,
  SnapshotBudgetState,
  SnapshotPressureState,
  SnapshotCircuitState,
} from "./runtimeSnapshot";

// v8.9 — Dependency Failure Graph (loop dependency awareness)
export {
  DependencyGraph,
  initDependencyGraph,
  getDependencyGraph,
  DEFAULT_DEPENDENCY_GRAPH_CONFIG,
} from "./dependencyGraph";
export type {
  DependencyEdge,
  LoopDependencyState,
  DependencyGraphStats,
  DependencyGraphConfig,
} from "./dependencyGraph";

// v9 — Brain Invoker (indirection layer: Engine → Invoker → Registry → Brain)
export {
  BrainInvoker,
  initBrainInvoker,
  getBrainInvoker,
  DEFAULT_BRAIN_INVOKER_CONFIG,
} from "./brainInvoker";
export type {
  BrainInvokerConfig,
  BrainInvokerStats,
  BrainInvokeOutcome,
} from "./brainInvoker";

// v9.8 — Execution Pipeline (phase-based execution with ordering + hooks + flow control)
export { ExecutionPipeline } from "./pipeline";
export { ExecutionCycle } from "./cycle";
export type { ExecutionPhase, PhaseContext, PhaseResult, PhaseNextAction, PhaseHook } from "./pipeline";

// v9.8 — Execution Phases (stateless phase services)
export {
  PlanningPhase,
  DecisionPhase,
  ReflectionPhase,
  StepPhase,
} from "./phases";

// Engine Bridge (shared infrastructure for phases)
export {
  beat,
  stopBeat,
  journal as engineJournal,
  consumeBudgetTokens,
  consumeBudgetSteps,
  emitEvent as engineEmitEvent,
  loadTelemetry,
  loadSafetyLayer,
} from "./engineBridge";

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
