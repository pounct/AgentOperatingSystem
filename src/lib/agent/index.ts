/**
 * Phoenix Agent Runtime v6 — Index
 *
 * The Agent Core layer that sits on top of Phoenix Gateway v5.
 *
 * Architecture:
 *   User → Agent Core → Phoenix Gateway → Providers
 *
 * Components:
 *   - Task Planner: Goal → Plan → Steps
 *   - Tool Registry: Register, discover, execute tools
 *   - Memory Layer: Working, short-term, long-term memory
 *   - Reflection Loop: Evaluate results, retry/alternative
 *   - Agent Runtime: Session management, orchestration
 */

export { createPlan, getPlanStats } from "./task-planner";

export {
  registerTool, unregisterTool, getTool, getAllTools,
  getToolsByCategory, getToolNames, hasTool, getToolRegistryStats,
  recordToolCall, getToolCallHistory, getToolCallHistoryByName,
  clearToolCallHistory, executeBuiltinTool,
  type ToolExecutionResult,
} from "./tool-registry";

export {
  addMemory, getMemoryById, searchMemory, searchMemoryByTags,
  getMemorySnapshot, clearMemory, clearExpiredMemory,
  promoteToLongTerm, needsCompression, compressContext, getMemoryStats,
} from "./memory-layer";

export { reflect, getReflectionStats } from "./reflection-loop";

export {
  createSession, getSession, getAllSessions, deleteSession,
  clearAllSessions, executeGoal, getAgentStats, getRuntimeStatus,
} from "./agent-runtime";

export type {
  AgentSession, AgentSessionStatus, AgentPlan, AgentStep,
  AgentStepResult, ToolDefinition, ToolCallRecord, ToolCategory,
  MemoryEntry, MemoryType, MemorySnapshot,
  ReflectionRecord, ReflectionEvaluation, ReflectionAction,
  StepAction, StepActionType, StepStatus, PlanStrategy,
  AgentRuntimeConfig, AgentStats, AgentTaskRequest, AgentTaskResponse,
} from "./types";
