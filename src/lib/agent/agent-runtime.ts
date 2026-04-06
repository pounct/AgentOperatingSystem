import {
  AgentSession, AgentSessionStatus, AgentPlan, AgentStep,
  AgentStepResult, AgentTaskRequest, AgentTaskResponse,
  AgentStats, ToolCallRecord, MemorySnapshot,
} from "./types";
import { createPlan, getPlanStats } from "./task-planner";
import {
  registerTool, getTool, getAllTools, executeBuiltinTool,
  recordToolCall, getToolRegistryStats, getToolCallHistory,
} from "./tool-registry";
import {
  addMemory, getMemorySnapshot, clearMemory, compressContext,
  needsCompression, getMemoryStats, promoteToLongTerm,
} from "./memory-layer";
import { reflect, getReflectionStats } from "./reflection-loop";
import { withRetry, generateRequestId, logStructured, smartRoute } from "../providers";

// ============================================================
// Agent Runtime — v6 Orchestrator
//
// Manages the complete agent lifecycle:
//   1. Receive goal → Create session
//   2. Plan → Decompose into steps
//   3. Execute steps → Route through gateway
//   4. Reflect → Evaluate results
//   5. Remember → Store important findings
//
// Architecture:
//   User → Agent Runtime → Phoenix Gateway → Providers
// ============================================================

// Global state
interface AgentRuntimeState {
  sessions: Map<string, AgentSession>;
  maxSessions: number;
  config: AgentRuntimeConfig;
  stats: AgentStats;
}

interface AgentRuntimeConfig {
  maxStepsPerPlan: number;
  maxReflectionIterations: number;
  maxConcurrentSteps: number;
  defaultModel: string;
  stepTimeoutMs: number;
}

const DEFAULT_CONFIG: AgentRuntimeConfig = {
  maxStepsPerPlan: 10,
  maxReflectionIterations: 3,
  maxConcurrentSteps: 1,
  defaultModel: "llama3.2:3b",
  stepTimeoutMs: 60000,
};

function getAgentState(): AgentRuntimeState {
  if (!(globalThis as Record<string, unknown>).__phoenixAgent) {
    (globalThis as Record<string, unknown>).__phoenixAgent = {
      sessions: new Map(),
      maxSessions: 100,
      config: { ...DEFAULT_CONFIG },
      stats: {
        totalSessions: 0,
        completedSessions: 0,
        failedSessions: 0,
        totalStepsExecuted: 0,
        totalToolCalls: 0,
        totalReflections: 0,
        totalTokensUsed: { input: 0, output: 0 },
        averageStepsPerSession: 0,
        averageReflectionScore: 0,
      },
    };
  }
  return (globalThis as unknown as Record<string, AgentRuntimeState>).__phoenixAgent;
}

let _sessionCounter = 0;

function generateSessionId(): string {
  _sessionCounter++;
  return `sess_${Date.now().toString(36)}_${_sessionCounter.toString(36)}`;
}

// ============================================================
// Session Management
// ============================================================

/** Create a new agent session */
export function createSession(request: AgentTaskRequest): AgentSession {
  const state = getAgentState();
  
  // Evict oldest sessions if at limit
  if (state.sessions.size >= state.maxSessions) {
    const oldest = Array.from(state.sessions.entries())
      .sort(([, a], [, b]) => a.createdAt - b.createdAt)[0];
    if (oldest) state.sessions.delete(oldest[0]);
  }
  
  const sessionId = request.session_id || generateSessionId();
  const now = Date.now();
  
  const session: AgentSession = {
    id: sessionId,
    goal: request.goal,
    status: "created",
    plan: null,
    currentStepIndex: 0,
    steps: [],
    memory: {
      shortTerm: [],
      longTerm: [],
      working: [],
      totalEntries: 0,
      contextTokens: 0,
      maxContextTokens: 8000,
    },
    reflectionHistory: [],
    createdAt: now,
    updatedAt: now,
    completedAt: null,
    error: null,
    metadata: {
      strategy: request.strategy || "sequential",
      model: request.model,
      tools: request.tools || [],
      max_steps: request.max_steps,
    },
  };
  
  state.sessions.set(sessionId, session);
  state.stats.totalSessions++;
  
  // Store goal in memory
  addMemory("short_term", `Goal: ${request.goal}`, "session_start", {
    importance: 1.0,
    tags: ["goal", "session"],
  });
  
  if (request.context) {
    addMemory("short_term", `Context: ${request.context}`, "user_input", {
      importance: 0.8,
      tags: ["context"],
    });
  }
  
  logStructured({
    level: "info",
    requestId: sessionId,
    component: "AGENT",
    message: `Session created: "${request.goal.slice(0, 80)}..."`,
    decisionPath: "session.create",
    metadata: { strategy: request.strategy, model: request.model },
  });
  
  return session;
}

/** Get a session by ID */
export function getSession(sessionId: string): AgentSession | null {
  return getAgentState().sessions.get(sessionId) || null;
}

/** Get all sessions (summary) */
export function getAllSessions(): Array<{
  id: string;
  goal: string;
  status: AgentSessionStatus;
  stepsCompleted: number;
  stepsTotal: number;
  createdAt: number;
  durationMs: number;
}> {
  return Array.from(getAgentState().sessions.values()).map((s) => ({
    id: s.id,
    goal: s.goal.slice(0, 100),
    status: s.status,
    stepsCompleted: s.steps.filter((st) => st.status === "completed").length,
    stepsTotal: s.plan?.steps.length || 0,
    createdAt: s.createdAt,
    durationMs: (s.completedAt || Date.now()) - s.createdAt,
  }));
}

/** Delete a session */
export function deleteSession(sessionId: string): boolean {
  const state = getAgentState();
  return state.sessions.delete(sessionId);
}

/** Clear all sessions */
export function clearAllSessions(): number {
  const state = getAgentState();
  const count = state.sessions.size;
  state.sessions.clear();
  clearMemory();
  return count;
}

// ============================================================
// Plan Execution
// ============================================================

/** Plan and execute a goal */
export async function executeGoal(request: AgentTaskRequest): Promise<AgentTaskResponse> {
  const session = createSession(request);
  const state = getAgentState();
  
  const startTime = Date.now();
  
  try {
    // Phase 1: Planning
    session.status = "planning";
    session.updatedAt = Date.now();
    
    const plan = createPlan(request.goal, request.strategy, {
      maxSteps: request.max_steps || state.config.maxStepsPerPlan,
      model: request.model || state.config.defaultModel,
    });
    
    session.plan = plan;
    session.status = "executing";
    session.updatedAt = Date.now();
    
    logStructured({
      level: "info",
      requestId: session.id,
      component: "AGENT",
      message: `Plan created: ${plan.steps.length} steps, strategy: ${plan.strategy}`,
      decisionPath: "plan.created",
      metadata: { stepCount: plan.steps.length, strategy: plan.strategy },
    });
    
    // Store plan in memory
    addMemory("working", `Plan: ${plan.steps.length} steps for "${request.goal}"`, "planner", {
      importance: 0.7,
      tags: ["plan", "strategy"],
    });
    
    // Phase 2: Execute steps
    for (let i = 0; i < plan.steps.length; i++) {
      const step = plan.steps[i];
      step.status = "running";
      session.currentStepIndex = i;
      session.updatedAt = Date.now();
      
      logStructured({
        level: "info",
        requestId: session.id,
        component: "AGENT",
        message: `Executing step ${i + 1}/${plan.steps.length}: ${step.description.slice(0, 80)}`,
        decisionPath: `step.${i + 1}.start`,
      });
      
      // Execute step
      const stepResult = await executeStep(session, step, i);
      session.steps.push(stepResult);
      
      // Store result in working memory
      addMemory("working", `Step ${i + 1} result: ${stepResult.output.slice(0, 200)}`, `step_${step.id}`, {
        importance: 0.6,
        tags: ["step_result"],
      });
      
      // Phase 3: Reflection
      step.status = "reflecting";
      session.status = "reflecting";
      session.updatedAt = Date.now();
      
      const reflection = reflect(stepResult, step.expectedOutput, 0, session.reflectionHistory);
      session.reflectionHistory.push(reflection);
      state.stats.totalReflections++;
      stepResult.reflection = reflection;
      
      logStructured({
        level: reflection.evaluation === "error" ? "warn" : "info",
        requestId: session.id,
        component: "AGENT",
        message: `Reflection: ${reflection.evaluation} (score: ${(reflection.qualityScore * 100).toFixed(0)}%)`,
        decisionPath: `step.${i + 1}.reflect.${reflection.action}`,
        metadata: { quality: reflection.qualityScore, action: reflection.action },
      });
      
      // Update step status based on reflection
      if (reflection.action === "abort") {
        step.status = "failed";
        session.status = "failed";
        session.error = "Execution aborted by reflection loop";
        break;
      } else if (reflection.evaluation === "error" && reflection.action === "escalate") {
        step.status = "failed";
        session.status = "paused";
        session.error = "Step failed — awaiting human intervention";
        break;
      } else {
        step.status = stepResult.status;
        session.status = "executing";
      }
      
      // Context compression check
      if (needsCompression()) {
        const compression = compressContext();
        logStructured({
          level: "info",
          requestId: session.id,
          component: "AGENT",
          message: `Context compressed: ${compression.compressed} entries removed, saved ~${compression.tokensBefore - compression.tokensAfter} tokens`,
          decisionPath: "memory.compress",
        });
      }
    }
    
    // Phase 4: Completion
    const allCompleted = plan.steps.every((s) => s.status === "completed" || s.status === "skipped");
    
    if (session.status !== "failed" && session.status !== "paused") {
      session.status = allCompleted ? "completed" : "completed"; // Mark as completed even with partial
      session.completedAt = Date.now();
      state.stats.completedSessions++;
    } else if (session.status === "failed") {
      state.stats.failedSessions++;
    }
    
    // Promote important memories to long-term
    const importantMemories = getMemorySnapshot().shortTerm.filter((m) => m.importance >= 0.8);
    for (const mem of importantMemories) {
      promoteToLongTerm(mem.id);
    }
    
    // Update stats
    state.stats.totalStepsExecuted += session.steps.length;
    const totalInput = session.steps.reduce((s, st) => s + st.tokensUsed.input, 0);
    const totalOutput = session.steps.reduce((s, st) => s + st.tokensUsed.output, 0);
    state.stats.totalTokensUsed.input += totalInput;
    state.stats.totalTokensUsed.output += totalOutput;
    
    // Clear working memory after session
    clearMemory("working");
    
    const finalResult = session.steps.length > 0
      ? session.steps[session.steps.length - 1]?.output || "No output"
      : "No steps executed";
    
    const duration = Date.now() - startTime;
    
    logStructured({
      level: session.status === "completed" ? "info" : "warn",
      requestId: session.id,
      component: "AGENT",
      message: `Session ${session.status}: ${session.steps.filter((s) => s.status === "completed").length}/${plan.steps.length} steps in ${duration}ms`,
      decisionPath: `session.${session.status}`,
      metadata: { duration, tokensUsed: { input: totalInput, output: totalOutput } },
    });
    
    return {
      session_id: session.id,
      plan,
      status: session.status,
      result: finalResult,
      steps_completed: session.steps.filter((s) => s.status === "completed").length,
      steps_total: plan.steps.length,
      tokens_used: { input: totalInput, output: totalOutput },
      duration_ms: duration,
    };
  } catch (err) {
    session.status = "failed";
    session.error = err instanceof Error ? err.message : "Unknown error";
    session.updatedAt = Date.now();
    state.stats.failedSessions++;
    
    logStructured({
      level: "error",
      requestId: session.id,
      component: "AGENT",
      message: `Session failed: ${session.error}`,
      decisionPath: "session.error",
    });
    
    return {
      session_id: session.id,
      plan: session.plan || { id: "none", goal: request.goal, steps: [], strategy: "sequential", estimatedSteps: 0, createdAt: Date.now() },
      status: "failed",
      error: session.error,
      steps_completed: 0,
      steps_total: 0,
      tokens_used: { input: 0, output: 0 },
      duration_ms: Date.now() - startTime,
    };
  }
}

/** Execute a single step */
async function executeStep(
  session: AgentSession,
  step: AgentStep,
  stepIndex: number
): Promise<AgentStepResult> {
  const start = Date.now();
  const toolCalls: ToolCallRecord[] = [];
  let output = "";
  let status: AgentStepResult["status"] = "completed";
  let error: string | null = null;
  let inputTokens = 0;
  let outputTokens = 0;
  
  try {
    if (step.action.type === "llm_call") {
      // Route through Phoenix Gateway
      const prompt = buildPromptWithContext(session, step.action.prompt || step.description);
      
      const result = await withRetry(
        async (provider) => {
          const timeoutMs = step.timeoutMs || 60000;
          const controller = new AbortController();
          const timeout = setTimeout(() => controller.abort(), timeoutMs);
          
          const res = await fetch(`/api/gateway/generate`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              prompt,
              model: step.action.model || "llama3.2:3b",
              auto_route: true,
            }),
            signal: controller.signal,
          });
          clearTimeout(timeout);
          
          if (!res.ok) {
            const errData = await res.json().catch(() => ({}));
            throw new Error(errData?.error?.message || `Gateway returned ${res.status}`);
          }
          
          return res.json();
        },
        { requestId: session.id, model: step.action.model || "llama3.2:3b" }
      );
      
      if (result.success && result.data) {
        output = result.data.response || result.data.message?.content || "";
        inputTokens = result.data.usage?.input_tokens || 0;
        outputTokens = result.data.usage?.output_tokens || 0;
        status = "completed";
      } else {
        output = `Step failed: ${result.errors.map((e) => e.error).join(", ")}`;
        status = "failed";
        error = result.errors.map((e) => e.error).join("; ");
      }
    } else if (step.action.type === "tool_call" && step.action.toolName) {
      // Execute tool
      const tool = getTool(step.action.toolName);
      if (!tool) {
        output = `Tool not found: ${step.action.toolName}`;
        status = "failed";
        error = `Unknown tool: ${step.action.toolName}`;
      } else {
        const execResult = await executeBuiltinTool(tool.name, step.action.toolInput || {});
        output = typeof execResult.output === "string" ? execResult.output : JSON.stringify(execResult.output, null, 2);
        
        if (execResult.success) {
          status = "completed";
        } else {
          status = "failed";
          error = execResult.error || "Tool execution failed";
        }
        
        toolCalls.push({
          id: `tc_${Date.now().toString(36)}`,
          toolName: tool.name,
          input: step.action.toolInput || {},
          output: execResult.output,
          status: execResult.success ? "success" : "error",
          durationMs: execResult.durationMs,
          error: execResult.error,
          timestamp: Date.now(),
        });
      }
    } else {
      output = `Unsupported action type: ${step.action.type}`;
      status = "skipped";
    }
  } catch (err) {
    output = `Step execution error: ${err instanceof Error ? err.message : "Unknown error"}`;
    status = "failed";
    error = err instanceof Error ? err.message : "Unknown error";
  }
  
  return {
    stepId: step.id,
    stepIndex,
    status,
    output,
    toolCalls,
    durationMs: Date.now() - start,
    reflection: null,
    error,
    tokensUsed: { input: inputTokens, output: outputTokens },
    startedAt: start,
    completedAt: Date.now(),
  };
}

/** Build prompt with session context from memory */
function buildPromptWithContext(session: AgentSession, basePrompt: string): string {
  const memory = getMemorySnapshot();
  const contextParts: string[] = [];
  
  // Add previous step results as context
  if (session.steps.length > 0) {
    const recentResults = session.steps.slice(-3);
    contextParts.push("Previous steps:");
    for (const sr of recentResults) {
      contextParts.push(`- Step ${sr.stepIndex + 1}: ${sr.output.slice(0, 300)}`);
    }
  }
  
  // Add short-term memory
  const recentMemory = memory.shortTerm.slice(-5);
  if (recentMemory.length > 0) {
    contextParts.push("\nRelevant context:");
    for (const mem of recentMemory) {
      contextParts.push(`- ${mem.content.slice(0, 200)}`);
    }
  }
  
  if (contextParts.length > 0) {
    return `${contextParts.join("\n")}\n\nCurrent task: ${basePrompt}`;
  }
  
  return basePrompt;
}

// ============================================================
// Statistics & Monitoring
// ============================================================

/** Get agent runtime statistics */
export function getAgentStats(): AgentStats {
  const state = getAgentState();
  const sessions = Array.from(state.sessions.values());
  const completedSessions = sessions.filter((s) => s.status === "completed").length;
  
  return {
    ...state.stats,
    averageStepsPerSession: completedSessions > 0
      ? Math.round((state.stats.totalStepsExecuted / completedSessions) * 10) / 10
      : 0,
    averageReflectionScore: state.stats.totalReflections > 0
      ? Math.round(
          sessions
            .flatMap((s) => s.reflectionHistory)
            .reduce((sum, r) => sum + r.qualityScore, 0) / state.stats.totalReflections * 100
        ) / 100
      : 0,
  };
}

/** Get full runtime status */
export function getRuntimeStatus() {
  const state = getAgentState();
  const memoryStats = getMemoryStats();
  const toolStats = getToolRegistryStats();
  
  return {
    version: "6.0.0",
    sessions: {
      active: state.sessions.size,
      maxSessions: state.maxSessions,
    },
    stats: getAgentStats(),
    memory: memoryStats,
    tools: toolStats,
    config: state.config,
  };
}
