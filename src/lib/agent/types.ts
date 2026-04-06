// ============================================================
// Phoenix Agent Runtime v6 — Core Types
//
// Architecture:
//   Agent Core (task planner, tools, memory, reflection)
//     ↓
//   Phoenix Gateway v5 (routing, resilience, providers)
//     ↓
//   External LLM Providers
// ============================================================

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
  | "created"      // Goal set, no plan yet
  | "planning"     // Decomposing goal into steps
  | "executing"    // Running steps sequentially
  | "reflecting"   // Evaluating step results
  | "completed"    // All steps done successfully
  | "failed"       // Unrecoverable error
  | "paused";      // Waiting for user input

/** Execution plan — decomposed from user goal */
export interface AgentPlan {
  id: string;
  goal: string;
  steps: AgentStep[];
  strategy: PlanStrategy;
  estimatedSteps: number;
  createdAt: number;
}

export type PlanStrategy =
  | "sequential"    // Steps run one after another
  | "parallel"      // Independent steps run concurrently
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
  | "running"
  | "completed"
  | "failed"
  | "skipped"
  | "reflecting";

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
  handler?: string; // For built-in tools, the handler function name
}

export type ToolCategory =
  | "search"       // Web search, information retrieval
  | "code"         // Code execution, compilation
  | "file"         // File I/O
  | "math"         // Calculations
  | "communication" // Email, messaging
  | "system"       // OS-level operations
  | "ai"           // AI/ML operations
  | "custom";      // User-defined

/** Record of a tool invocation */
export interface ToolCallRecord {
  id: string;
  toolName: string;
  input: Record<string, unknown>;
  output: unknown;
  status: "success" | "error" | "timeout";
  durationMs: number;
  error?: string;
  timestamp: number;
}

/** Memory types */
export type MemoryType = "short_term" | "long_term" | "working";

export interface MemoryEntry {
  id: string;
  type: MemoryType;
  content: string;
  source: string;       // Which step/interaction created this
  importance: number;   // 0-1, used for eviction
  tags: string[];
  createdAt: number;
  accessedAt: number;
  accessCount: number;
  ttl?: number;         // Time-to-live in ms
}

export interface MemorySnapshot {
  shortTerm: MemoryEntry[];
  longTerm: MemoryEntry[];
  working: MemoryEntry[];
  totalEntries: number;
  contextTokens: number; // Estimated tokens in context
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
  | "satisfactory"    // Step completed well
  | "partial"         // Some issues but acceptable
  | "insufficient"    // Result doesn't meet expectations
  | "error";          // Step failed

export type ReflectionAction =
  | "continue"        // Move to next step
  | "retry"           // Retry with same approach
  | "alternative"     // Try different approach/tool
  | "revise_plan"     // Go back and modify the plan
  | "escalate"        // Ask for human help
  | "abort";          // Give up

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
}
