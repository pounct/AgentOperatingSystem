// ============================================================
// Phoenix v8 Platform — Core Types
//
// Shared type definitions for the Agent Execution Platform.
// These types define the contracts between:
//   Kernel ↔ Services
//   Execution Engine ↔ Telemetry
//   Telemetry ↔ EventBus
//
// Architecture stack (bottom to top):
//   Kernel → Execution → Telemetry → Agents → Scheduler → Supervisor
// ============================================================

// ════════════════════════════════════════════════════════════
// KERNEL TYPES — Service Lifecycle & Container
// ════════════════════════════════════════════════════════════

/** Service lifecycle states */
export type ServiceState =
  | "REGISTERED"    // Registered but not initialized
  | "INITIALIZING"  // Running init()
  | "READY"         // Initialized, ready to start
  | "STARTING"      // Running start()
  | "RUNNING"       // Actively running
  | "STOPPING"      // Running stop()
  | "STOPPED"       // Gracefully stopped
  | "FAILED";       // Initialization or runtime failure

/** Service descriptor — what the kernel manages */
export interface ServiceDescriptor {
  /** Unique service name (e.g. "supervisor", "scheduler", "gateway") */
  name: string;
  /** Service version string */
  version: string;
  /** Ordered list of service names this depends on (kernel ensures order) */
  dependencies: string[];
  /** Service priority: lower = starts first, higher = stops first */
  priority: number;
  /** Human-readable description */
  description: string;
}

/** A platform service that can be managed by the kernel */
export interface PlatformService {
  /** Service descriptor metadata */
  descriptor: ServiceDescriptor;
  /** Initialize the service (called before start) */
  init?(): Promise<void>;
  /** Start the service (after all dependencies are running) */
  start?(): Promise<void>;
  /** Stop the service gracefully */
  stop?(): Promise<void>;
  /** Get the current health status of this service */
  getStatus?(): ServiceHealth;
  /** Get runtime metrics from this service */
  getMetrics?(): Record<string, unknown>;
}

/** Service health report */
export interface ServiceHealth {
  status: "healthy" | "degraded" | "unhealthy" | "unknown";
  message?: string;
  details?: Record<string, unknown>;
  checkedAt: number;
}

/** Kernel status snapshot */
export interface KernelStatus {
  version: string;
  state: "initializing" | "running" | "stopping" | "stopped" | "failed";
  startedAt: number;
  services: ServiceInstanceStatus[];
  serviceCount: number;
  runningCount: number;
  failedCount: number;
}

/** Status of a single service instance in the kernel */
export interface ServiceInstanceStatus {
  name: string;
  version: string;
  state: ServiceState;
  priority: number;
  dependencies: string[];
  health: ServiceHealth | null;
  startedAt: number | null;
  stoppedAt: number | null;
  error?: string;
}

// ════════════════════════════════════════════════════════════
// EXECUTION POLICY — Limits & Budget
// ════════════════════════════════════════════════════════════

/** Execution policy — defines resource limits for a single execution */
export interface ExecutionPolicy {
  /** Maximum wall-clock time for execution (ms). Default: 5 minutes */
  maxRuntimeMs: number;
  /** Maximum number of steps. Default: 50 */
  maxSteps: number;
  /** Maximum input tokens. Default: 100,000 */
  maxInputTokens: number;
  /** Maximum output tokens. Default: 50,000 */
  maxOutputTokens: number;
  /** Maximum tool calls per step. Default: 10 */
  maxToolCallsPerStep: number;
  /** Maximum tool calls total. Default: 100 */
  maxToolCallsTotal: number;
  /** Maximum retries per step. Default: 3 */
  maxRetriesPerStep: number;
  /** Maximum cost per execution in USD. Default: 1.00 */
  maxCostUsd: number;
}

// ════════════════════════════════════════════════════════════
// EXECUTION TYPES — Execution Engine
// ════════════════════════════════════════════════════════════

/** Execution status (maps to state machine states) */
export type ExecutionStatus =
  | "CREATED"
  | "PLANNED"
  | "EXECUTING"
  | "WAITING_TOOL"
  | "WAITING_MODEL"
  | "REFLECTING"
  | "RETRYING"
  | "COMPLETED"
  | "FAILED"
  | "CANCELLED"
  | "PAUSED";

/** An execution record — the unit of work in the platform */
export interface ExecutionRecord {
  id: string;
  /** Parent session ID (links to agent session) */
  sessionId: string;
  /** The goal or task being executed */
  goal: string;
  /** Current execution state */
  status: ExecutionStatus;
  /** Strategy used for this execution */
  strategy: "sequential" | "parallel" | "dag" | "adaptive";
  /** Total steps in the execution plan */
  totalSteps: number;
  /** Index of the current step */
  currentStep: number;
  /** Completed steps count */
  completedSteps: number;
  /** Total tokens consumed */
  tokensUsed: { input: number; output: number };
  /** Total wall-clock duration in ms */
  durationMs: number;
  /** Error message if failed */
  error: string | null;
  /** Timestamps */
  createdAt: number;
  startedAt: number | null;
  completedAt: number | null;
  /** DAG execution stats (if applicable) */
  dagStats?: {
    layers: number;
    maxParallelism: number;
    criticalPathLength: number;
    speedupFactor: number;
  };
  /** Steps detail */
  steps: ExecutionStepRecord[];
  /** True when step details have been stripped by GC compaction */
  compacted?: boolean;
  /** Execution policy applied to this execution (defaults used if absent) */
  policy?: Partial<ExecutionPolicy>;
  /** Brain type assigned to this execution (v9 brain-aware execution) */
  brainType?: string;
  /** Current brain plan (v9 — stored on execution for brain continuity) */
  brainPlan?: unknown;
  /** Policy violation details if execution was auto-failed due to a policy breach */
  policyViolation?: {
    policy: string;
    limit: number;
    actual: number;
    timestamp: number;
  };
}

/** A single step within an execution */
export interface ExecutionStepRecord {
  id: string;
  index: number;
  description: string;
  status: "pending" | "ready" | "running" | "completed" | "failed" | "skipped" | "reflecting";
  action: string;
  output: string;
  durationMs: number;
  tokensUsed: { input: number; output: number };
  toolCalls: number;
  reflections: number;
  startedAt: number | null;
  completedAt: number | null;
  error: string | null;
}

/** Execution query filters */
export interface ExecutionQuery {
  status?: ExecutionStatus;
  sessionId?: string;
  limit?: number;
  offset?: number;
  since?: number;
}

/** Execution engine stats */
export interface ExecutionStats {
  totalExecutions: number;
  runningExecutions: number;
  completedExecutions: number;
  failedExecutions: number;
  cancelledExecutions: number;
  totalStepsExecuted: number;
  averageStepsPerExecution: number;
  averageDurationMs: number;
  totalTokensUsed: { input: number; output: number };
}

// ════════════════════════════════════════════════════════════
// EXECUTION CONTEXT — Scoped execution metadata
// ════════════════════════════════════════════════════════════

/** Scoped execution context — attached to all events and traces */
export interface ExecutionContext {
  executionId: string;
  sessionId: string;
  stepId?: string;
  spanId?: string;
  requestId?: string;
  agentId?: string;
  metadata?: Record<string, unknown>;
}

// ════════════════════════════════════════════════════════════
// TELEMETRY TYPES — Events, Traces, Metrics
// ════════════════════════════════════════════════════════════

/** All platform event types */
export type PlatformEventType =
  // Execution lifecycle
  | "execution.created"
  | "execution.started"
  | "execution.completed"
  | "execution.failed"
  | "execution.cancelled"
  | "execution.paused"
  | "execution.resumed"
  // State transitions
  | "state.changed"
  // Step lifecycle
  | "step.started"
  | "step.completed"
  | "step.failed"
  | "step.retrying"
  // Model interactions
  | "model.called"
  | "model.response"
  | "model.error"
  // Tool interactions
  | "tool.called"
  | "tool.completed"
  | "tool.error"
  | "tool.timeout"
  // Memory
  | "memory.read"
  | "memory.write"
  | "memory.evicted"
  // Reflection
  | "reflection.evaluated"
  | "reflection.action"
  // System
  | "system.kernel.started"
  | "system.kernel.stopped"
  | "system.service.started"
  | "system.service.stopped"
  | "system.service.failed"
  | "system.error";

/** Platform event — the unit of telemetry */
export interface PlatformEvent {
  id: string;
  type: PlatformEventType;
  timestamp: number;
  context: ExecutionContext;
  data?: Record<string, unknown>;
  durationMs?: number;
}

/** A trace span — represents a unit of timed work */
export interface TraceSpan {
  id: string;
  executionId: string;
  name: string;
  type: "execution" | "step" | "model_call" | "tool_call" | "reflection" | "system";
  status: "active" | "completed" | "error" | "cancelled";
  parentId?: string;
  startTime: number;
  endTime?: number;
  durationMs?: number;
  events: PlatformEvent[];
  attributes: Record<string, unknown>;
  children: string[];  // IDs of child spans
}

/** A complete execution trace */
export interface ExecutionTrace {
  executionId: string;
  sessionId: string;
  goal: string;
  status: ExecutionStatus;
  startTime: number;
  endTime?: number;
  durationMs?: number;
  spans: TraceSpan[];
  totalEvents: number;
  totalSpans: number;
}

/** Metric types */
export type MetricType = "counter" | "gauge" | "histogram";

/** A metric data point */
export interface MetricPoint {
  type: MetricType;
  name: string;
  value: number;
  timestamp: number;
  labels?: Record<string, string>;
}

/** Metric summary (for display) */
export interface MetricSummary {
  name: string;
  type: MetricType;
  count: number;
  last: number;
  min?: number;
  max?: number;
  avg?: number;
  p50?: number;
  p95?: number;
  p99?: number;
  labels?: Record<string, string>;
}

/** Telemetry status snapshot */
export interface TelemetryStatus {
  totalEvents: number;
  totalSpans: number;
  activeSpans: number;
  completedTraces: number;
  metricsCount: number;
  recentEventTypes: Array<{ type: PlatformEventType; count: number }>;
  topSlowOperations: Array<{ name: string; avgDurationMs: number; count: number }>;
  uptimeSeconds: number;
}
