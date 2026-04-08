// ============================================================
// Phoenix v9 — Brain-Execution Bridge Contract
//
// Defines the types that connect the Brain layer to the
// Execution layer. These are the shared contracts that both
// sides agree on, without either side importing the other.
//
// Key principle:
//   Execution creates the state view.
//   Brain reads the state view and returns a decision.
//   Execution applies the decision.
//
// Neither side knows about the other's internals.
// ============================================================

import type {
  BrainDecision,
  BrainPlan,
  BrainReflection,
  Goal,
  GoalConstraint,
  ExecutionStateView,
  AgentBrain,
} from "./agentBrain";

// ── Brain Invocation Request ─────────────────────────────────

/**
 * What the execution engine sends to the brain on each tick.
 *
 * This is the input envelope — it wraps the state view with
 * invocation metadata (why the brain is being called, which
 * phase of execution we're in).
 */
export type BrainInvocation =
  | PlanInvocation
  | DecideInvocation
  | ReflectInvocation;

/** Invoke the brain to plan (at execution start or after revision) */
export interface PlanInvocation {
  phase: "plan";
  goal: Goal;
  state: ExecutionStateView;
  /** If this is a re-plan after failure */
  revision?: {
    reason: string;
    previousPlan: BrainPlan;
    failedStepId?: string;
  };
}

/** Invoke the brain to decide the next action */
export interface DecideInvocation {
  phase: "decide";
  state: ExecutionStateView;
  /** How long the brain has to decide (ms) */
  deadlineMs: number;
}

/** Invoke the brain to reflect on a completed step */
export interface ReflectInvocation {
  phase: "reflect";
  state: ExecutionStateView;
  stepResult: {
    id: string;
    index: number;
    status: "completed" | "failed";
    output: string;
    error: string | null;
    durationMs: number;
    tokensUsed: { input: number; output: number };
  };
}

// ── Brain Invocation Result ──────────────────────────────────

/**
 * What the brain returns to the execution engine.
 *
 * Typed envelope for the brain's output.
 */
export type BrainInvocationResult =
  | PlanResult
  | DecisionResult
  | ReflectionResult;

export interface PlanResult {
  phase: "plan";
  plan: BrainPlan;
  /** Time the brain took to plan (ms) */
  durationMs: number;
}

export interface DecisionResult {
  phase: "decide";
  decision: BrainDecision;
  /** Time the brain took to decide (ms) */
  durationMs: number;
}

export interface ReflectionResult {
  phase: "reflect";
  reflection: BrainReflection;
  /** Time the brain took to reflect (ms) */
  durationMs: number;
}

// ── Brain Execution Binding ──────────────────────────────────

/**
 * A binding connects a brain type to an execution.
 *
 * The execution engine holds a binding and uses it to invoke
 * the brain without knowing the brain's implementation.
 */
export interface BrainBinding {
  /** The brain instance */
  brain: AgentBrain;
  /** The execution this brain is bound to */
  executionId: string;
  /** When this binding was created */
  boundAt: number;
  /** How many times this brain has been invoked */
  invocationCount: number;
  /** Total time spent in brain invocations (ms) */
  totalBrainTimeMs: number;
}

// ── Brain Switch Event ───────────────────────────────────────

/**
 * Event emitted when a brain is hot-swapped on an execution.
 *
 * This enables:
 *  - Telemetry tracking of brain switches
 *  - Audit logging of delegation chains
 *  - Debug replay of brain transitions
 */
export interface BrainSwitchEvent {
  executionId: string;
  fromBrainType: string;
  toBrainType: string;
  reason: string;
  /** The decision that triggered the switch (if any) */
  triggeringDecision?: BrainDecision;
  timestamp: number;
}

// ── Execution Start Request (Brain-Aware) ────────────────────

/**
 * How the external world requests a new execution.
 *
 * This replaces the old AgentTaskRequest for brain-aware starts.
 * The scheduler and API routes use this to create executions
 * with a specific brain type.
 */
export interface BrainAwareExecutionRequest {
  /** Goal to achieve */
  goal: string;
  /** Brain type to use for this execution */
  brainType: string;
  /** Optional context */
  context?: string;
  /** Optional constraints */
  constraints?: GoalConstraint[];
  /** Execution priority (1-15) */
  priority?: number;
  /** Optional session ID to continue */
  sessionId?: string;
  /** Override execution policy */
  policy?: {
    maxSteps?: number;
    maxRuntimeMs?: number;
    maxCostUsd?: number;
  };
}

/** Re-export for convenience */
export type { GoalConstraint } from "./agentBrain";
