import {
  AgentSession, AgentSessionStatus, AgentPlan, AgentStep,
  AgentStepResult, AgentTaskRequest, AgentTaskResponse,
  AgentStats, ToolCallRecord, MemorySnapshot, DAGExecutionStats,
} from "./types";
import { createPlan, getPlanStats } from "./task-planner";
import {
  getTool, executeBuiltinTool,
  getToolRegistryStats, getToolCallHistory,
} from "./tool-registry";
import {
  addMemory, getMemorySnapshot, clearMemory, compressContext,
  needsCompression, getMemoryStats, promoteToLongTerm,
} from "./memory-layer";
import { reflect, getReflectionStats } from "./reflection-loop";
import { buildDAG, executeDAG, getDAGStats } from "./execution-dag";
import { AgentStateMachine, createSessionStateMachine } from "./state-machine";
import { buildContext, formatContextAsPrompt } from "./context-builder";
import { getScheduler, initScheduler } from "./agent-scheduler";
import { withRetry, generateRequestId, logStructured, smartRoute } from "../providers";

// ============================================================
// Agent Runtime — v7 Orchestrator (Agent OS)
//
// Full agent lifecycle with:
//   1. Goal → Scheduler (priority queue, rate limiting)
//   2. Session → State Machine (lifecycle audit)
//   3. Plan → DAG (parallel execution, dependency resolution)
//   4. Steps → Context Builder (7-source context engineering)
//   5. Execution → Tool Sandbox (timeout, abort, resource guards)
//   6. Reflection → Memory (persistent, compressed)
//
// Architecture:
//   User → Scheduler → Agent Runtime → DAG Executor → Gateway → Providers
//                                 ↓
//                      State Machine + Context Builder + Memory Layer
// ============================================================

// Global state
interface AgentRuntimeState {
  sessions: Map<string, AgentSession>;
  stateMachines: Map<string, AgentStateMachine>;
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
  enableDAG: boolean;
  enablePersistence: boolean;
  enableScheduler: boolean;
}

const DEFAULT_CONFIG: AgentRuntimeConfig = {
  maxStepsPerPlan: 10,
  maxReflectionIterations: 3,
  maxConcurrentSteps: 4,
  defaultModel: "llama3.2:3b",
  stepTimeoutMs: 60000,
  enableDAG: true,
  enablePersistence: true,
  enableScheduler: true,
};

function getAgentState(): AgentRuntimeState {
  if (!(globalThis as Record<string, unknown>).__phoenixAgent) {
    const state: AgentRuntimeState = {
      sessions: new Map(),
      stateMachines: new Map(),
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
        dagExecutions: 0,
        parallelStepsExecuted: 0,
        averageDAGDepth: 0,
      },
    };
    (globalThis as Record<string, unknown>).__phoenixAgent = state;

    // Initialize scheduler
    if (state.config.enableScheduler) {
      const scheduler = initScheduler();
      scheduler.onExecute = async (task) => {
        return executeGoal(task.request);
      };
      scheduler.start();
    }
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

/** Create a new agent session with state machine */
export function createSession(request: AgentTaskRequest): AgentSession {
  const state = getAgentState();

  // Evict oldest sessions if at limit
  if (state.sessions.size >= state.maxSessions) {
    const oldest = Array.from(state.sessions.entries())
      .sort(([, a], [, b]) => a.createdAt - b.createdAt)[0];
    if (oldest) {
      state.sessions.delete(oldest[0]);
      state.stateMachines.delete(oldest[0]);
    }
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
      strategy: request.strategy || "dag",
      model: request.model,
      tools: request.tools || [],
      max_steps: request.max_steps,
      priority: request.priority,
    },
  };

  // Create state machine for this session
  const sm = createSessionStateMachine(sessionId);
  state.stateMachines.set(sessionId, sm);

  state.sessions.set(sessionId, session);
  state.stats.totalSessions++;

  // Store goal in memory (async persistence)
  void addMemory("short_term", `Goal: ${request.goal}`, "session_start", {
    importance: 1.0,
    tags: ["goal", "session"],
  });

  if (request.context) {
    void addMemory("short_term", `Context: ${request.context}`, "user_input", {
      importance: 0.8,
      tags: ["context"],
    });
  }

  logStructured({
    level: "info",
    requestId: sessionId,
    component: "AGENT_OS",
    message: `Session created: "${request.goal.slice(0, 80)}..."`,
    decisionPath: "session.create",
    metadata: { strategy: request.strategy, model: request.model, priority: request.priority },
  });

  return session;
}

/** Get a session by ID */
export function getSession(sessionId: string): AgentSession | null {
  return getAgentState().sessions.get(sessionId) || null;
}

/** Get state machine for a session */
export function getStateMachine(sessionId: string): AgentStateMachine | null {
  return getAgentState().stateMachines.get(sessionId) || null;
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
  executionState?: string;
}> {
  const state = getAgentState();
  return Array.from(state.sessions.values()).map((s) => {
    const sm = state.stateMachines.get(s.id);
    return {
      id: s.id,
      goal: s.goal.slice(0, 100),
      status: s.status,
      stepsCompleted: s.steps.filter((st) => st.status === "completed").length,
      stepsTotal: s.plan?.steps.length || 0,
      createdAt: s.createdAt,
      durationMs: (s.completedAt || Date.now()) - s.createdAt,
      executionState: sm?.getCurrentState(),
    };
  });
}

/** Delete a session */
export function deleteSession(sessionId: string): boolean {
  const state = getAgentState();
  state.stateMachines.delete(sessionId);
  return state.sessions.delete(sessionId);
}

/** Clear all sessions */
export function clearAllSessions(): number {
  const state = getAgentState();
  const count = state.sessions.size;
  state.sessions.clear();
  state.stateMachines.clear();
  clearMemory();
  return count;
}

// ============================================================
// Plan Execution (v7 — DAG-aware)
// ============================================================

/** Plan and execute a goal using DAG-aware execution */
export async function executeGoal(request: AgentTaskRequest): Promise<AgentTaskResponse> {
  const session = createSession(request);
  const state = getAgentState();
  const sm = state.stateMachines.get(session.id)!;
  const startTime = Date.now();

  try {
    // Phase 1: Planning (State: CREATED → PLANNED → DAG_READY)
    sm.transition("PLANNED", "Goal received, starting decomposition");
    session.status = "planning";
    session.updatedAt = Date.now();

    const strategy = request.strategy || (state.config.enableDAG ? "dag" : "sequential");
    const plan = createPlan(request.goal, strategy, {
      maxSteps: request.max_steps || state.config.maxStepsPerPlan,
      model: request.model || state.config.defaultModel,
    });

    session.plan = plan;

    // Build DAG if enabled
    if (state.config.enableDAG && plan.steps.length > 1) {
      const dag = buildDAG(plan.steps);
      plan.dag = dag;

      if (dag.hasCycle) {
        logStructured({
          level: "error",
          requestId: session.id,
          component: "AGENT_OS",
          message: "DAG has cycle — falling back to sequential",
          decisionPath: "plan.dag.cycle_detected",
        });
        // Fall back to sequential
        plan.strategy = "sequential";
        plan.dag = undefined;
      } else {
        logStructured({
          level: "info",
          requestId: session.id,
          component: "AGENT_OS",
          message: `DAG built: ${dag.layers.length} layers, max parallelism: ${Math.max(...dag.layers.map(l => l.length))}`,
          decisionPath: "plan.dag.built",
          metadata: { layers: dag.layers.length, nodes: dag.nodes.size, edges: dag.edges.length },
        });
      }
    }

    sm.transition("DAG_READY", "Plan and DAG constructed");
    sm.transition("EXECUTING", "Starting step execution");
    session.status = "executing";
    session.updatedAt = Date.now();

    logStructured({
      level: "info",
      requestId: session.id,
      component: "AGENT_OS",
      message: `Plan created: ${plan.steps.length} steps, strategy: ${plan.strategy}`,
      decisionPath: "plan.created",
      metadata: { stepCount: plan.steps.length, strategy: plan.strategy },
    });

    // Store plan in memory
    void addMemory("working", `Plan: ${plan.steps.length} steps for "${request.goal}"`, "planner", {
      importance: 0.7,
      tags: ["plan", "strategy"],
    });

    // Phase 2: Execute steps (DAG or Sequential)
    let dagStats: DAGExecutionStats | undefined;

    if (plan.dag && !plan.dag.hasCycle && plan.dag.layers.length > 1) {
      // ── DAG Execution (Parallel) ──
      dagStats = await executeWithDAG(session, plan, sm);
    } else {
      // ── Sequential Execution (v6 fallback) ──
      await executeSequential(session, plan, sm);
    }

    // Phase 3: Completion
    const allCompleted = plan.steps.every((s) => s.status === "completed" || s.status === "skipped");

    if (session.status !== "failed" && session.status !== "paused") {
      session.status = "completed";
      session.completedAt = Date.now();
      state.stats.completedSessions++;
      sm.transition("COMPLETED", "All steps executed");
    } else if (session.status === "failed") {
      state.stats.failedSessions++;
      sm.transition("FAILED", session.error || "Unknown error");
    }

    // Promote important memories to long-term
    const importantMemories = getMemorySnapshot().shortTerm.filter((m) => m.importance >= 0.8);
    for (const mem of importantMemories) {
      void promoteToLongTerm(mem.id);
    }

    // Update stats
    state.stats.totalStepsExecuted += session.steps.length;
    if (dagStats) {
      state.stats.dagExecutions++;
      state.stats.parallelStepsExecuted += dagStats.actualParallelism;
      state.stats.averageDAGDepth = Math.round(
        ((state.stats.averageDAGDepth * (state.stats.dagExecutions - 1)) + dagStats.layers) / state.stats.dagExecutions * 10
      ) / 10;
    }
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
      component: "AGENT_OS",
      message: `Session ${session.status}: ${session.steps.filter((s) => s.status === "completed").length}/${plan.steps.length} steps in ${duration}ms`,
      decisionPath: `session.${session.status}`,
      metadata: { duration, tokensUsed: { input: totalInput, output: totalOutput }, dagSpeedup: dagStats?.speedupFactor },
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
      dag_stats: dagStats,
    };
  } catch (err) {
    session.status = "failed";
    session.error = err instanceof Error ? err.message : "Unknown error";
    session.updatedAt = Date.now();
    state.stats.failedSessions++;

    // Try to transition to FAILED
    try { sm.forceTransition("FAILED", session.error || "Unknown error"); } catch { /* ignore */ }

    logStructured({
      level: "error",
      requestId: session.id,
      component: "AGENT_OS",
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

// ============================================================
// DAG Execution Path
// ============================================================

/** Execute plan steps using DAG parallel execution */
async function executeWithDAG(
  session: AgentSession,
  plan: AgentPlan,
  sm: AgentStateMachine,
): Promise<DAGExecutionStats> {
  const dag = plan.dag!;
  const state = getAgentState();

  sm.transition("STEP_RUNNING", "DAG execution starting");

  const result = await executeDAG(dag, plan.steps, async (step) => {
    step.status = "running";
    session.currentStepIndex = step.index;
    session.updatedAt = Date.now();

    const stepResult = await executeStep(session, step, step.index);
    session.steps.push(stepResult);

    // Store in working memory
    void addMemory("working", `Step ${step.index + 1} result: ${stepResult.output.slice(0, 200)}`, `step_${step.id}`, {
      importance: 0.6,
      tags: ["step_result"],
    });

    // Reflection after each step
    sm.transition("REFLECTING", `Reflecting on step ${step.index + 1}`);
    session.status = "reflecting";

    const reflection = reflect(stepResult, step.expectedOutput, 0, session.reflectionHistory);
    session.reflectionHistory.push(reflection);
    state.stats.totalReflections++;
    stepResult.reflection = reflection;

    logStructured({
      level: reflection.evaluation === "error" ? "warn" : "info",
      requestId: session.id,
      component: "AGENT_OS",
      message: `Reflection: ${reflection.evaluation} (score: ${(reflection.qualityScore * 100).toFixed(0)}%)`,
      decisionPath: `step.${step.index + 1}.reflect.${reflection.action}`,
      metadata: { quality: reflection.qualityScore, action: reflection.action },
    });

    // Update step status based on reflection
    if (reflection.action === "abort") {
      step.status = "failed";
      session.status = "failed";
      session.error = "Execution aborted by reflection loop";
    } else if (reflection.evaluation === "error" && reflection.action === "escalate") {
      step.status = "failed";
      session.status = "paused";
      session.error = "Step failed — awaiting human intervention";
    } else {
      step.status = stepResult.status;
      session.status = "executing";
      sm.transition("EXECUTING", "Continuing to next DAG layer");
    }

    // Context compression check
    if (needsCompression()) {
      const compression = compressContext();
      logStructured({
        level: "info",
        requestId: session.id,
        component: "AGENT_OS",
        message: `Context compressed: ${compression.compressed} entries removed`,
        decisionPath: "memory.compress",
      });
    }

    return stepResult;
  });

  return result.stats;
}

// ============================================================
// Sequential Execution Path (v6 fallback)
// ============================================================

/** Execute plan steps sequentially (v6-compatible fallback) */
async function executeSequential(
  session: AgentSession,
  plan: AgentPlan,
  sm: AgentStateMachine,
): Promise<void> {
  const state = getAgentState();

  for (let i = 0; i < plan.steps.length; i++) {
    const step = plan.steps[i];
    step.status = "running";
    session.currentStepIndex = i;
    session.updatedAt = Date.now();

    sm.transition("STEP_RUNNING", `Executing step ${i + 1}/${plan.steps.length}`);

    logStructured({
      level: "info",
      requestId: session.id,
      component: "AGENT_OS",
      message: `Executing step ${i + 1}/${plan.steps.length}: ${step.description.slice(0, 80)}`,
      decisionPath: `step.${i + 1}.start`,
    });

    const stepResult = await executeStep(session, step, i);
    session.steps.push(stepResult);

    void addMemory("working", `Step ${i + 1} result: ${stepResult.output.slice(0, 200)}`, `step_${step.id}`, {
      importance: 0.6,
      tags: ["step_result"],
    });

    // Reflection
    step.status = "reflecting";
    session.status = "reflecting";
    sm.transition("REFLECTING", `Reflecting on step ${i + 1}`);

    const reflection = reflect(stepResult, step.expectedOutput, 0, session.reflectionHistory);
    session.reflectionHistory.push(reflection);
    state.stats.totalReflections++;
    stepResult.reflection = reflection;

    logStructured({
      level: reflection.evaluation === "error" ? "warn" : "info",
      requestId: session.id,
      component: "AGENT_OS",
      message: `Reflection: ${reflection.evaluation} (score: ${(reflection.qualityScore * 100).toFixed(0)}%)`,
      decisionPath: `step.${i + 1}.reflect.${reflection.action}`,
      metadata: { quality: reflection.qualityScore, action: reflection.action },
    });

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
      sm.transition("EXECUTING", "Continuing to next step");
    }

    if (needsCompression()) {
      const compression = compressContext();
      logStructured({
        level: "info",
        requestId: session.id,
        component: "AGENT_OS",
        message: `Context compressed: ${compression.compressed} entries removed`,
        decisionPath: "memory.compress",
      });
    }
  }
}

// ============================================================
// Step Execution (v7 — uses Context Builder)
// ============================================================

/** Execute a single step using context builder for prompt assembly */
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
      // v7: Use context builder instead of simple last-3-steps
      const memorySnapshot = getMemorySnapshot();
      const builtContext = buildContext(session, step, memorySnapshot);
      const prompt = formatContextAsPrompt(builtContext) + `\n\n---\n\nCurrent task: ${step.action.prompt || step.description}`;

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
      const tool = getTool(step.action.toolName);
      if (!tool) {
        output = `Tool not found: ${step.action.toolName}`;
        status = "failed";
        error = `Unknown tool: ${step.action.toolName}`;
      } else {
        // v7: Tool execution is sandboxed (handled by tool-registry)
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
          sandboxed: true,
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
  const scheduler = getScheduler();

  return {
    version: "7.0.0",
    architecture: "Agent OS",
    sessions: {
      active: state.sessions.size,
      maxSessions: state.maxSessions,
    },
    stats: getAgentStats(),
    memory: memoryStats,
    tools: toolStats,
    scheduler: scheduler?.getStats() || null,
    config: state.config,
    capabilities: {
      dag: state.config.enableDAG,
      persistence: state.config.enablePersistence,
      scheduler: state.config.enableScheduler,
      sandbox: true,
      stateMachine: true,
      contextBuilder: true,
    },
  };
}
