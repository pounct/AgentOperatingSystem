// ============================================================
// Phoenix v8 Platform — Public API
//
// Central re-exports for the Agent Execution Platform.
// ============================================================

// Initialization
export { ensurePlatformInitialized, isPlatformInitialized } from "./init";

// Service definitions
export { getPlatformServices, getPlatformServiceByName } from "./services";

// Types
export type {
  // Kernel
  ServiceState, ServiceDescriptor, PlatformService, ServiceHealth,
  KernelStatus, ServiceInstanceStatus,
  // Execution
  ExecutionStatus, ExecutionRecord, ExecutionStepRecord,
  ExecutionQuery, ExecutionStats, ExecutionContext,
  // Telemetry
  PlatformEventType, PlatformEvent, TraceSpan, ExecutionTrace,
  MetricType, MetricPoint, MetricSummary, TelemetryStatus,
} from "./types";
