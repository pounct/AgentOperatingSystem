/**
 * Phoenix Agent OS v7 — Index
 *
 * The Agent Core layer that sits on top of Phoenix Gateway.
 * Full agent lifecycle with DAG execution, state machine,
 * persistent memory, tool sandbox, and priority scheduling.
 *
 * Architecture:
 *   User → Scheduler → Agent Runtime → DAG Executor → Gateway → Providers
 *                                 ↓
 *                      State Machine + Context Builder + Memory Layer
 *
 * Components:
 *   - Task Planner: Goal → Plan → Steps (v6, DAG-aware in v7)
 *   - Tool Registry: Register, discover, execute tools (sandboxed in v7)
 *   - Memory Layer: Working, short-term, long-term (persistent in v7)
 *   - Reflection Loop: Evaluate results, retry/alternative
 *   - Agent Runtime: Session management, orchestration
 *   - Execution DAG: Dependency graph, parallel executor (v7)
 *   - State Machine: Execution lifecycle audit (v7)
 *   - Context Builder: 7-source context engineering (v7)
 *   - Agent Scheduler: Priority queue, rate limiting (v7)
 */

export { createPlan, getPlanStats } from "./task-planner";

export {
  registerTool, unregisterTool, getTool, getAllTools,
  getToolsByCategory, getToolNames, hasTool, getToolRegistryStats,
  recordToolCall, getToolCallHistory, getToolCallHistoryByName,
  clearToolCallHistory, executeBuiltinTool,
  getDefaultSandboxConfig, executeWithSandbox,
  type ToolExecutionResult,
} from "./tool-registry";

export {
  addMemory, getMemoryById, searchMemory, searchMemoryByTags,
  getMemorySnapshot, clearMemory, clearExpiredMemory,
  promoteToLongTerm, needsCompression, compressContext, getMemoryStats,
  flushToPersistence, configurePersistence, deleteMemory, searchPersistentMemory,
} from "./memory-layer";

export { reflect, getReflectionStats } from "./reflection-loop";

export {
  createSession, getSession, getStateMachine, getAllSessions,
  deleteSession, clearAllSessions, executeGoal,
  getAgentStats, getRuntimeStatus,
} from "./agent-runtime";

export {
  buildDAG, executeDAG, getDAGStats, getCriticalPath, validateDependencies,
  type DAGExecutionResult,
} from "./execution-dag";

export {
  AgentStateMachine, createSessionStateMachine,
  getValidTransitions, isTransitionValid,
} from "./state-machine";

export {
  buildContext, formatContextAsPrompt, analyzeContextQuality, estimateTokens,
} from "./context-builder";

export {
  AgentScheduler, getScheduler, initScheduler,
} from "./agent-scheduler";

// v9 — Brain Layer (cognitive function management)
export {
  BrainRegistry, initBrainRegistry, getBrainRegistry,
} from "./brainRegistry";

export { DefaultBrain } from "./brains/defaultBrain";
export { PlannerBrain } from "./brains/plannerBrain";

export type {
  // v6 core types
  AgentSession, AgentSessionStatus, AgentPlan, AgentStep,
  AgentStepResult, ToolDefinition, ToolCallRecord, ToolCategory,
  MemoryEntry, MemoryType, MemorySnapshot,
  ReflectionRecord, ReflectionEvaluation, ReflectionAction,
  StepAction, StepActionType, StepStatus, PlanStrategy,
  AgentRuntimeConfig, AgentStats, AgentTaskRequest, AgentTaskResponse,
  // v7 DAG types
  DAGGraph, DAGNode, DAGEdge, DAGExecutionStats,
  // v7 State Machine types
  ExecutionState, StateTransition, StateTransitionContext,
  StateTransitionLog, StateMachineSnapshot,
  // v7 Sandbox types
  SandboxConfig, SandboxResult, ResourceGuardState,
  // v7 Memory types
  MemoryStoreAdapter, MemoryPersistenceConfig,
  // v7 Scheduler types
  TaskPriority, ScheduledAgentTask, ScheduledTaskStatus,
  SchedulerConfig, SchedulerStats,
  // v7 Context Builder types
  ContextSection, BuiltContext, ContextBuilderConfig,
} from "./types";
