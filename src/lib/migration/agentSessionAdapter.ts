// ============================================================
// Phoenix v9 — Agent Session Adapter (v8.9 → v9 Bridge)
//
// Provides adapters to convert between v8.9 AgentSession
// and v9 ExecutionStateView, enabling progressive migration.
//
// Migration path:
//   v8.9: AgentSession + ExecutionStore (parallel)
//   v9.0: Adapter bridges the two (this file)
//   v9.5: ExecutionContext only (adapter deprecated)
//   v10:  Pure brain architecture (adapter removed)
//
// IMPORTANT: This file is TEMPORARY. Once migration is complete,
// it should be deleted.
// ============================================================

import type {
  AgentSession,
  AgentPlan,
  AgentStepResult,
  AgentSessionStatus,
} from "@/lib/agent/types";
import type {
  Goal,
  ExecutionStateView,
  BrainPlan,
  BrainPlanStep,
  BrainReflection,
} from "@/lib/contracts";
import type {
  ExecutionRecord,
  ExecutionStepRecord,
} from "@/lib/platform/types";

// ── Session → State View Adapter ────────────────────────────

/**
 * Convert an AgentSession (v8.9) to an ExecutionStateView (v9).
 *
 * This is the primary bridge — it lets the brain read execution
 * state from the existing AgentSession while the migration is
 * in progress.
 *
 * The ExecutionStateView is read-only from the brain's perspective,
 * so this adapter creates a projection (not a copy).
 */
export function sessionToStateView(
  session: AgentSession,
  brainType: string = "default"
): ExecutionStateView {
  const plan = session.plan ? sessionPlanToBrainPlan(session.plan) : null;
  const steps = session.plan ? stepsToBrainPlanSteps(session.plan) : [];

  return {
    executionId: session.id,
    brainType,
    goal: {
      description: session.goal,
      constraints: [],
      priority: (session.metadata.priority as number) ?? 5,
      context: (session.metadata.context as string) ?? undefined,
      createdAt: session.createdAt,
    },
    status: sessionStatusToExecutionStatus(session.status),
    plan,
    steps,
    completedSteps: sessionCompletedStepsToRecords(session),
    failedSteps: sessionFailedStepsToRecords(session),
    runningStep: null,
    currentStepIndex: session.currentStepIndex,
    tokensUsed: aggregateSessionTokens(session),
    durationMs: Date.now() - session.createdAt,
    memory: {
      shortTerm: session.memory.shortTerm.map((e) => ({
        content: e.content,
        importance: e.importance,
      })),
      longTerm: session.memory.longTerm.map((e) => ({
        content: e.content,
        importance: e.importance,
      })),
      contextTokens: session.memory.contextTokens,
      maxContextTokens: session.memory.maxContextTokens,
    },
    reflections: sessionReflectionsToBrainReflections(session),
    metadata: session.metadata,
  };
}

// ── Session → Plan Adapter ──────────────────────────────────

/**
 * Convert an AgentPlan (v8.9) to a BrainPlan (v9).
 */
export function sessionPlanToBrainPlan(plan: AgentPlan): BrainPlan {
  return {
    id: plan.id,
    goal: plan.goal,
    steps: stepsToBrainPlanSteps(plan),
    strategy: plan.strategy,
    reasoning: `Migrated from v8.9 plan (strategy: ${plan.strategy})`,
    estimatedSteps: plan.estimatedSteps,
    requiredTools: plan.steps
      .flatMap((s) => s.requiredTools)
      .filter((v, i, a) => a.indexOf(v) === i),
    createdAt: plan.createdAt,
  };
}

// ── ExecutionRecord → State View Adapter ─────────────────────

/**
 * Convert an ExecutionRecord (v8+ store) to an ExecutionStateView (v9).
 *
 * Alternative bridge — reads from ExecutionStore instead of AgentSession.
 * Used when the scheduler migrates to ExecutionStore as primary source.
 */
export function executionRecordToStateView(
  record: ExecutionRecord,
  brainType: string = "default"
): ExecutionStateView {
  return {
    executionId: record.id,
    brainType,
    goal: {
      description: record.goal,
      constraints: [],
      priority: 5,
      createdAt: record.createdAt,
    },
    status: record.status,
    plan: null,
    steps: [],
    completedSteps: record.steps.filter((s) => s.status === "completed"),
    failedSteps: record.steps.filter((s) => s.status === "failed"),
    runningStep: record.steps.find((s) => s.status === "running") ?? null,
    currentStepIndex: record.currentStep,
    tokensUsed: record.tokensUsed,
    durationMs: record.durationMs,
    memory: {
      shortTerm: [],
      longTerm: [],
      contextTokens: 0,
      maxContextTokens: 100_000,
    },
    reflections: [],
    metadata: {},
  };
}

// ── Internal Helpers ────────────────────────────────────────

function stepsToBrainPlanSteps(plan: AgentPlan): BrainPlanStep[] {
  return plan.steps.map((step) => ({
    id: step.id,
    index: step.index,
    description: step.description,
    dependsOn: step.dependsOn,
    action: {
      type: step.action.type,
      prompt: step.action.prompt,
      model: step.action.model,
      systemPrompt: step.action.systemPrompt,
      toolName: step.action.toolName,
      toolInput: step.action.toolInput,
      condition: step.action.condition,
    },
    expectedOutput: step.expectedOutput,
    suggestedTimeoutMs: step.timeoutMs,
  }));
}

function sessionCompletedStepsToRecords(session: AgentSession): ExecutionStepRecord[] {
  return session.steps
    .filter((s) => s.status === "completed")
    .map(stepResultToRecord);
}

function sessionFailedStepsToRecords(session: AgentSession): ExecutionStepRecord[] {
  return session.steps
    .filter((s) => s.status === "failed")
    .map(stepResultToRecord);
}

function stepResultToRecord(result: AgentStepResult): ExecutionStepRecord {
  return {
    id: result.stepId,
    index: result.stepIndex,
    description: "",
    status: result.status === "completed" ? "completed" : "failed",
    action: result.toolCalls.length > 0 ? "tool_call" : "llm_call",
    output: result.output,
    durationMs: result.durationMs,
    tokensUsed: result.tokensUsed,
    toolCalls: result.toolCalls.length,
    reflections: result.reflection ? 1 : 0,
    startedAt: result.startedAt,
    completedAt: result.completedAt,
    error: result.error,
  };
}

function sessionStatusToExecutionStatus(status: AgentSessionStatus): ExecutionRecord["status"] {
  const map: Record<AgentSessionStatus, ExecutionRecord["status"]> = {
    created: "CREATED",
    planning: "PLANNED",
    executing: "EXECUTING",
    waiting_tool: "WAITING_TOOL",
    reflecting: "REFLECTING",
    retrying: "RETRYING",
    completed: "COMPLETED",
    failed: "FAILED",
    paused: "PAUSED",
    scheduled: "CREATED",
  };
  return map[status] ?? "CREATED";
}

function aggregateSessionTokens(session: AgentSession): { input: number; output: number } {
  return session.steps.reduce(
    (acc, step) => ({
      input: acc.input + step.tokensUsed.input,
      output: acc.output + step.tokensUsed.output,
    }),
    { input: 0, output: 0 }
  );
}

function sessionReflectionsToBrainReflections(session: AgentSession): BrainReflection[] {
  return session.reflectionHistory.map((r) => ({
    stepId: r.stepId,
    quality: r.qualityScore,
    assessment: r.evaluation === "satisfactory"
      ? "satisfactory" as const
      : r.evaluation === "partial"
        ? "partial" as const
        : r.evaluation === "insufficient"
          ? "insufficient" as const
          : "error" as const,
    issues: r.issues,
    action: mapReflectionAction(r.action),
    suggestedFix: r.suggestedFix,
  }));
}

/** Map v8.9 ReflectionAction to v9 BrainReflection action */
function mapReflectionAction(action: string): BrainReflection["action"] {
  switch (action) {
    case "continue": return "continue";
    case "retry": return "retry";
    case "alternative": return "alternative";
    case "revise_plan": return "revise_plan";
    case "abort":
    case "escalate": // v8.9 has "escalate", v9 maps to "abort"
      return "abort";
    default: return "continue";
  }
}
