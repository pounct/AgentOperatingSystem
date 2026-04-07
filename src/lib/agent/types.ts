// ============================================================
// Phoenix Agent OS v7 — Core Types
//
// Architecture:
//   User → Agent Scheduler → Agent Runtime → Phoenix Gateway → Providers
//              ↓                    ↓
//         Priority Queue       Execution DAG
//              ↓                    ↓
//         Rate Limiter       State Machine
//                                    ↓
//                            Context Builder
//                                    ↓
//                            Tool Sandbox
//                                    ↓
//                         Memory Layer (Persistent)
//                                    ↓
//                          Reflection Loop
// ============================================================

// ════════════════════════════════════════════════════════════
// LEGACY TYPES (v6, preserved for backward compatibility)
// ════════════════════════════════════════════════════════════

/** Agent session — a conversation with state */
export interface AgentSession {
  id: string;
  goal: string;
  status: AgentSessionStatus;
  plan: AgentPlan | null;
  currentStepIndex: number;
  steps: AgentStepResult[];
  memory: MemorySnapshot;
  reflectionHistory: ReflectionRecord[];
  createdAt: number;
  updatedAt: number;
  completedAt: number | null;
  error: string | null;
  metadata: Record<string, unknown>;
}

export type AgentSessionStatus =
  | "created"       // Goal set, no plan yet
  | "planning"      // Decomposing goal into steps
  | "executing"     // Running steps via DAG
  | "waiting_tool"  // Tool execution in progress (sandboxed)
  | "reflecting"    // Evaluating step results
  | "retrying"      // Re-executing failed step with different approach
  | "completed"     // All steps done successfully
  | "failed"        // Unrecoverable error
  | "paused"        // Waiting for user input
  | "scheduled";    // Queued in scheduler

/** Execution plan — decomposed from user goal */
export interface AgentPlan {
  id: string;
  goal: string;
  steps: AgentStep[];
  strategy: PlanStrategy;
  estimatedSteps: number;
  createdAt: number;
  dag?: DAGGraph;   // v7: Optional dependency graph
}

export type PlanStrategy =
  | "sequential"    // Steps run one after another
  | "parallel"      // Independent steps run concurrently
  | "dag"           // v7: DAG-aware execution
  | "adaptive";     // Steps may be added/removed dynamically

/** A single step in the execution plan */
export interface AgentStep {
  id: string;
  index: number;
  description: string;
  action: StepAction;
  requiredTools: string[];
  expectedOutput: string;
  dependsOn: string[];   // Step IDs that must complete first
  maxRetries: number;
  timeoutMs: number;
  status: StepStatus;
}

export type StepStatus =
  | "pending"
  | "ready"         // v7: All dependencies met, ready to execute
  | "running"
  | "completed"
  | "failed"
  | "skipped"
  | "reflecting"
  | "waiting";      // v7: Waiting for dependencies

/** What the step actually does */
export interface StepAction {
  type: StepActionType;
  // For LLM calls
  prompt?: string;
  model?: string;
  systemPrompt?: string;
  // For tool calls
  toolName?: string;
  toolInput?: Record<string, unknown>;
  // For conditional logic
  condition?: string;
}

export type StepActionType =
  | "llm_call"     // Call an LLM through the gateway
  | "tool_call"    // Execute a registered tool
  | "conditional"  // Branch based on previous results
  | "subplan"      // Spawn a sub-agent plan
  | "user_input";  // Wait for human response

/** Result of executing a step */
export interface AgentStepResult {
  stepId: string;
  stepIndex: number;
  status: StepStatus;
  output: string;
  toolCalls: ToolCallRecord[];
  durationMs: number;
  reflection: ReflectionRecord | null;
  error: string | null;
  tokensUsed: { input: number; output: number };
  startedAt: number;
  completedAt: number;
}

/** Tool definition — registered in the tool registry */
export interface ToolDefinition {
  name: string;
  description: string;
  category: ToolCategory;
  inputSchema: Record<string, unknown>;
  outputSchema?: Record<string, unknown>;
  timeoutMs: number;
  requiredPermissions: string[];
  isBuiltIn: boolean;
  handler?: string;
  sandbox?: SandboxConfig; // v7: Optional sandbox configuration
}

export type ToolCategory =
  | "search"
  | "code"
  | "file"
  | "math"
  | "communication"
  | "system"
  | "ai"
  | "custom";

/** Record of a tool invocation */
export interface ToolCallRecord {
  id: string;
  toolName: string;
  input: Record<string, unknown>;
  output: unknown;
  status: "success" | "error" | "timeout" | "killed"; // v7: added "killed"
  durationMs: number;
  error?: string;
  sandboxed: boolean;  // v7: Whether sandbox was used
  memoryPeak?: number; // v7: Peak memory usage in bytes (if sandboxed)
  timestamp: number;
}

/** Memory types */
export type MemoryType = "short_term" | "long_term" | "working";

export interface MemoryEntry {
  id: string;
  type: MemoryType;
  content: string;
  source: string;
  importance: number;   // 0-1
  tags: string[];
  createdAt: number;
  accessedAt: number;
  accessCount: number;
  ttl?: number;
  persisted?: boolean;  // v7: Whether persisted to SQLite
}

export interface MemorySnapshot {
  shortTerm: MemoryEntry[];
  longTerm: MemoryEntry[];
  working: MemoryEntry[];
  totalEntries: number;
  contextTokens: number;
  maxContextTokens: number;
}

/** Reflection — evaluate step result and decide next action */
export interface ReflectionRecord {
  stepId: string;
  iteration: number;
  evaluation: ReflectionEvaluation;
  qualityScore: number;    // 0-1
  issues: string[];
  suggestedFix: string;
  action: ReflectionAction;
  timestamp: number;
}

export type ReflectionEvaluation =
  | "satisfactory"
  | "partial"
  | "insufficient"
  | "error";

export type ReflectionAction =
  | "continue"
  | "retry"
  | "alternative"
  | "revise_plan"
  | "escalate"
  | "abort";

/** Agent runtime configuration */
export interface AgentRuntimeConfig {
  maxStepsPerPlan: number;
  maxReflectionIterations: number;
  maxConcurrentSteps: number;
  defaultModel: string;
  shortTermMemoryLimit: number;
  longTermMemoryLimit: number;
  contextCompressionThreshold: number;
  toolExecutionTimeoutMs: number;
  stepTimeoutMs: number;
  planTimeoutMs: number;
  enableDAG: boolean;          // v7
  enablePersistence: boolean;  // v7
  enableScheduler: boolean;    // v7
}

/** Agent execution stats */
export interface AgentStats {
  totalSessions: number;
  completedSessions: number;
  failedSessions: number;
  totalStepsExecuted: number;
  totalToolCalls: number;
  totalReflections: number;
  totalTokensUsed: { input: number; output: number };
  averageStepsPerSession: number;
  averageReflectionScore: number;
  dagExecutions: number;        // v7
  parallelStepsExecuted: number; // v7
  averageDAGDepth: number;       // v7
}

/** Agent task request (from API) */
export interface AgentTaskRequest {
  goal: string;
  session_id?: string;
  strategy?: PlanStrategy;
  model?: string;
  tools?: string[];
  max_steps?: number;
  context?: string;
  priority?: number;        // v7: 1-15
  scheduled_at?: string;    // v7: ISO timestamp
  sandbox_tools?: boolean;  // v7: Force sandbox for all tools
}

/** Agent task response (to API) */
export interface AgentTaskResponse {
  session_id: string;
  plan: AgentPlan;
  status: AgentSessionStatus;
  result?: string;
  error?: string;
  steps_completed: number;
  steps_total: number;
  tokens_used: { input: number; output: number };
  duration_ms: number;
  dag_stats?: DAGExecutionStats; // v7
}

// ════════════════════════════════════════════════════════════
// v7 NEW TYPES — Execution DAG
// ════════════════════════════════════════════════════════════

/** Directed Acyclic Graph for step execution */
export interface DAGGraph {
  nodes: Map<string, DAGNode>;
  edges: DAGEdge[];
  entryNodes: string[];     // Nodes with no dependencies
  exitNodes: string[];      // Nodes with no dependents
  layers: string[][];       // Topological layers for parallel execution
  maxDepth: number;         // Critical path length
  hasCycle: boolean;
}

export interface DAGNode {
  id: string;
  stepIndex: number;
  description: string;
  dependencies: Set<string>;    // Step IDs this depends on
  dependents: Set<string>;      // Step IDs that depend on this
  layer: number;                // Topological layer (0 = can run first)
  parallelGroup: number;        // Steps in same layer can run in parallel
  estimatedDurationMs: number;
}

export interface DAGEdge {
  from: string;
  to: string;
  type: "dependency" | "data_flow";
}

export interface DAGExecutionStats {
  totalNodes: number;
  totalEdges: number;
  layers: number;
  maxParallelism: number;       // Max nodes in a single layer
  actualParallelism: number;    // Actual concurrent executions
  criticalPathLength: number;
  totalDurationMs: number;
  sequentialDurationMs: number; // If all ran sequentially
  speedupFactor: number;        // sequential / parallel ratio
  layerTimings: number[];       // Duration per layer
}

// ════════════════════════════════════════════════════════════
// v7 NEW TYPES — State Machine
// ════════════════════════════════════════════════════════════

/** Full state machine for agent session lifecycle */
export type ExecutionState =
  | "CREATED"
  | "PLANNED"
  | "DAG_READY"
  | "EXECUTING"
  | "STEP_RUNNING"
  | "STEP_WAITING_DEPS"
  | "STEP_PARALLEL_EXEC"
  | "TOOL_SANDBOXED"
  | "REFLECTING"
  | "RETRYING"
  | "REVISING_PLAN"
  | "COMPLETED"
  | "FAILED"
  | "PAUSED"
  | "SCHEDULED"
  | "CANCELLED";

/** Valid state transitions */
export interface StateTransition {
  from: ExecutionState;
  to: ExecutionState;
  guard?: (context: StateTransitionContext) => boolean;
  description: string;
}

export interface StateTransitionContext {
  sessionId: string;
  currentStepId?: string;
  error?: string;
  retryCount?: number;
  metadata?: Record<string, unknown>;
}

export interface StateTransitionLog {
  id: string;
  sessionId: string;
  from: ExecutionState;
  to: ExecutionState;
  timestamp: number;
  reason: string;
  metadata?: Record<string, unknown>;
  durationInStateMs: number;
}

export interface StateMachineSnapshot {
  currentState: ExecutionState;
  enteredAt: number;
  timeInStateMs: number;
  totalTransitions: number;
  history: StateTransitionLog[];
  isTerminal: boolean;
}

// ════════════════════════════════════════════════════════════
// v7 NEW TYPES — Tool Sandbox
// ════════════════════════════════════════════════════════════

export interface SandboxConfig {
  enabled: boolean;
  timeoutMs: number;
  maxOutputLength: number;       // Max chars in tool output
  maxMemoryBytes?: number;       // Memory limit (estimation)
  allowNetwork?: boolean;        // Network access for code tools
  allowedModules?: string[];     // Allowed imports/modules
  killSwitch: boolean;           // Enable kill switch
  resourceGuardIntervalMs: number; // How often to check resources
}

export const DEFAULT_SANDBOX_CONFIG: SandboxConfig = {
  enabled: true,
  timeoutMs: 30000,
  maxOutputLength: 100000,
  killSwitch: true,
  resourceGuardIntervalMs: 1000,
};

export interface SandboxResult {
  success: boolean;
  output: unknown;
  error?: string;
  durationMs: number;
  timedOut: boolean;
  killed: boolean;
  memoryPeakEstimate: number;    // Estimated memory usage in bytes
  outputTruncated: boolean;
  resourceGuardChecks: number;   // How many times resource guard checked
}

export interface ResourceGuardState {
  startTime: number;
  lastCheckAt: number;
  checksPerformed: number;
  memoryEstimate: number;
  outputLength: number;
  isWithinLimits: boolean;
}

// ════════════════════════════════════════════════════════════
// v7 NEW TYPES — Memory Persistence Adapter
// ════════════════════════════════════════════════════════════

export interface MemoryStoreAdapter {
  name: string;
  save(entry: MemoryEntry): Promise<void>;
  load(id: string): Promise<MemoryEntry | null>;
  loadBySession(sessionId: string): Promise<MemoryEntry[]>;
  loadByType(type: MemoryType, limit?: number): Promise<MemoryEntry[]>;
  search(query: string, options?: { type?: MemoryType; tags?: string[]; limit?: number }): Promise<MemoryEntry[]>;
  delete(id: string): Promise<boolean>;
  deleteBySession(sessionId: string): Promise<number>;
  update(entry: MemoryEntry): Promise<void>;
  count(): Promise<number>;
  flush(): Promise<void>;
}

export interface MemoryPersistenceConfig {
  adapter: "hybrid" | "sqlite" | "memory";
  autoPersist: boolean;           // Auto-save to DB on add
  autoFlushIntervalMs: number;    // Periodic flush interval
  persistOnPromotion: boolean;    // Persist when memory promoted to long-term
  persistOnSessionEnd: boolean;   // Persist all session memory on completion
}

export const DEFAULT_PERSISTENCE_CONFIG: MemoryPersistenceConfig = {
  adapter: "hybrid",
  autoPersist: true,
  autoFlushIntervalMs: 30000,
  persistOnPromotion: true,
  persistOnSessionEnd: true,
};

// ════════════════════════════════════════════════════════════
// v7 NEW TYPES — Agent Scheduler
// ════════════════════════════════════════════════════════════

export type TaskPriority = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15;
export type ScheduledTaskStatus = "pending" | "queued" | "running" | "completed" | "failed" | "cancelled";

export interface ScheduledAgentTask {
  id: string;
  sessionId?: string;
  goal: string;
  priority: TaskPriority;
  status: ScheduledTaskStatus;
  request: AgentTaskRequest;
  scheduledAt: number;
  executeAt: number;          // When to execute (for delayed tasks)
  startedAt: number | null;
  completedAt: number | null;
  result?: AgentTaskResponse;
  error?: string;
  retryCount: number;
  maxRetries: number;
  rateLimitWaitUntil: number; // Don't execute before this time
}

export interface SchedulerConfig {
  maxConcurrentTasks: number;
  maxQueueSize: number;
  defaultPriority: TaskPriority;
  retryDelayMs: number;
  rateLimitIntervalMs: number; // Min interval between task starts
  rateLimitMaxPerWindow: number;
  enablePersistence: boolean;
}

export const DEFAULT_SCHEDULER_CONFIG: SchedulerConfig = {
  maxConcurrentTasks: 3,
  maxQueueSize: 50,
  defaultPriority: 5,
  retryDelayMs: 5000,
  rateLimitIntervalMs: 1000,
  rateLimitMaxPerWindow: 5,
  enablePersistence: true,
};

export interface SchedulerStats {
  queueSize: number;
  activeTasks: number;
  completedTasks: number;
  failedTasks: number;
  totalTasksProcessed: number;
  averageWaitTimeMs: number;
  averageExecutionTimeMs: number;
  rateLimitRemaining: number;
  isPaused: boolean;
}

// ════════════════════════════════════════════════════════════
// v7 NEW TYPES — Context Builder
// ════════════════════════════════════════════════════════════

export interface ContextSection {
  type: "goal" | "step_result" | "memory" | "tool_output" | "compressed_history" | "reflection" | "system";
  content: string;
  priority: number;       // 1-10, higher = more important
  estimatedTokens: number;
  source: string;         // Where this context came from
  createdAt: number;
}

export interface BuiltContext {
  sections: ContextSection[];
  totalTokens: number;
  maxTokens: number;
  tokenUtilization: number; // 0-1
  truncated: boolean;
  compressedSections: number;
}

export interface ContextBuilderConfig {
  maxTokens: number;
  maxStepResults: number;      // How many recent step results to include
  maxMemoryEntries: number;    // How many memory entries to include
  maxToolOutputs: number;      // How many tool outputs to include
  includeReflectionHistory: boolean;
  includeCompressedHistory: boolean;
  prioritizeRecent: boolean;
  prioritizeByImportance: boolean;
}

export const DEFAULT_CONTEXT_BUILDER_CONFIG: ContextBuilderConfig = {
  maxTokens: 6000,
  maxStepResults: 5,
  maxMemoryEntries: 10,
  maxToolOutputs: 3,
  includeReflectionHistory: true,
  includeCompressedHistory: true,
  prioritizeRecent: true,
  prioritizeByImportance: true,
};
