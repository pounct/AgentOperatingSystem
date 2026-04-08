// ============================================================
// Phoenix v9 — Agent Brain Contract
//
// The Brain is a pure cognitive function. It produces decisions
// based on execution state. It owns ZERO runtime state.
//
// Architecture rule:
//   Brain knows: ExecutionContext (read-only state view)
//   Brain NEVER knows: ExecutionEngine, Kernel, Scheduler, Telemetry
//
// This is the single most important contract in Phoenix v9.
// Everything else depends on it being pure and stateless.
// ============================================================

import type {
  ExecutionRecord,
  ExecutionStepRecord,
  ExecutionStatus,
} from "@/lib/platform/types";

// ── Goal ─────────────────────────────────────────────────────

/** A goal represents what the user wants to achieve */
export interface Goal {
  /** Natural language description of the goal */
  description: string;
  /** Optional structured constraints */
  constraints?: GoalConstraint[];
  /** Priority hint (1-15, higher = more urgent) */
  priority?: number;
  /** Optional context from the requester */
  context?: string;
  /** Timestamp when the goal was set */
  createdAt: number;
}

/** Constraints that limit how the brain may achieve the goal */
export interface GoalConstraint {
  /** Constraint type */
  type: "max_steps" | "max_cost" | "max_time" | "allowed_tools" | "forbidden_tools" | "custom";
  /** Constraint value */
  value: string | number | string[];
  /** Human-readable description */
  description: string;
}

// ── Plan ─────────────────────────────────────────────────────

/** A plan produced by the brain — a sequence of steps to achieve the goal */
export interface BrainPlan {
  /** Unique plan ID */
  id: string;
  /** The goal this plan addresses */
  goal: string;
  /** Ordered steps to execute */
  steps: BrainPlanStep[];
  /** Planning strategy */
  strategy: "sequential" | "parallel" | "dag" | "adaptive";
  /** Brain's reasoning for this plan */
  reasoning?: string;
  /** Estimated step count */
  estimatedSteps: number;
  /** Required tools for this plan */
  requiredTools: string[];
  /** Timestamp when plan was created */
  createdAt: number;
}

/** A single step within a brain's plan */
export interface BrainPlanStep {
  /** Step ID (must be unique within a plan) */
  id: string;
  /** Step index (0-based) */
  index: number;
  /** What this step does */
  description: string;
  /** Step dependencies (IDs of steps that must complete first) */
  dependsOn: string[];
  /** What action to take */
  action: BrainStepAction;
  /** Expected output description */
  expectedOutput?: string;
  /** Suggested timeout in ms */
  suggestedTimeoutMs?: number;
}

/** Action a brain step can take */
export interface BrainStepAction {
  type: "llm_call" | "tool_call" | "conditional" | "subplan" | "user_input";
  /** For LLM calls: the prompt to send */
  prompt?: string;
  /** For LLM calls: suggested model */
  model?: string;
  /** For LLM calls: system prompt override */
  systemPrompt?: string;
  /** For tool calls: tool name */
  toolName?: string;
  /** For tool calls: tool input parameters */
  toolInput?: Record<string, unknown>;
  /** For conditional: condition expression */
  condition?: string;
}

// ── Decision ─────────────────────────────────────────────────

/**
 * A decision is the brain's output for one execution tick.
 *
 * The execution engine reads the decision and acts on it.
 * The brain never executes anything — it only decides.
 */
export type BrainDecision =
  | ExecuteStepDecision
  | CompleteDecision
  | FailDecision
  | WaitDecision
  | DelegateDecision
  | RevisePlanDecision;

/** Execute a step */
export interface ExecuteStepDecision {
  type: "execute_step";
  /** The step to execute (from the plan or dynamically generated) */
  step: BrainPlanStep;
  /** Why the brain chose this step */
  reason: string;
}

/** Execution is complete — goal achieved */
export interface CompleteDecision {
  type: "complete";
  /** Final result summary */
  result: string;
  /** Quality assessment (0-1) */
  quality: number;
}

/** Execution has failed — unrecoverable */
export interface FailDecision {
  type: "fail";
  /** Why execution cannot continue */
  reason: string;
  /** Suggested recovery action for the runtime */
  recovery?: "retry" | "escalate" | "delegate" | "abort";
}

/** Brain needs to wait (e.g., for external input, dependency) */
export interface WaitDecision {
  type: "wait";
  /** What the brain is waiting for */
  reason: string;
  /** Suggested maximum wait time in ms */
  maxWaitMs?: number;
}

/** Brain delegates to another brain type */
export interface DelegateDecision {
  type: "delegate";
  /** Target brain type to delegate to */
  brainType: string;
  /** Why delegation is needed */
  reason: string;
  /** Context to pass to the delegated brain */
  context?: Record<string, unknown>;
}

/** Brain wants to revise the plan (new steps, different strategy) */
export interface RevisePlanDecision {
  type: "revise_plan";
  /** The revised plan */
  revisedPlan: BrainPlan;
  /** Why revision is needed */
  reason: string;
}

// ── Reflection ───────────────────────────────────────────────

/** Result of the brain reflecting on a step's outcome */
export interface BrainReflection {
  /** Step ID that was reflected on */
  stepId: string;
  /** Quality assessment (0-1) */
  quality: number;
  /** What went well */
  assessment: "satisfactory" | "partial" | "insufficient" | "error";
  /** Issues identified */
  issues: string[];
  /** Suggested next action */
  action: "continue" | "retry" | "alternative" | "revise_plan" | "abort";
  /** Suggested fix (if retry/alternative) */
  suggestedFix?: string;
}

// ── Deep Readonly Utility (Golden Rule #2 Enforcement) ──────

/**
 * DeepReadonly — recursively makes all properties readonly.
 *
 * Used to enforce Golden Rule #2:
 *   Brain reads projection, NEVER real state.
 *   Brain receives ReadonlyExecutionView = DeepReadonly<ExecutionStateView>.
 *
 * At compile time: TypeScript prevents mutations.
 * At runtime: BrainInvoker can Object.freeze() the view.
 *
 * @example
 * ```ts
 * type FrozenView = DeepReadonly<ExecutionStateView>;
 * view.status = 'COMPLETED'; // ❌ TypeScript error
 * view.completedSteps.push(...); // ❌ TypeScript error
 * ```
 */
export type DeepReadonly<T> = {
  readonly [K in keyof T]: T[K] extends (...args: unknown[]) => unknown ? T[K] : T[K] extends object ? DeepReadonly<T[K]> : T[K];
};

/**
 * ReadonlyExecutionView — the frozen state projection given to brains.
 *
 * Alias for DeepReadonly<ExecutionStateView>.
 * All brain methods (plan, decide, reflect) receive this type.
 *
 * Golden Rule #2: If you can mutate the view, the architecture is broken.
 */
export type ReadonlyExecutionView = DeepReadonly<ExecutionStateView>;

// ── Execution State View (read-only for the brain) ───────────

/**
 * Read-only view of execution state that the brain receives.
 *
 * This is NOT the execution store — it's a projection that the
 * brain can read to make decisions. The brain NEVER mutates this.
 *
 * The execution engine (via BrainInvoker) is responsible for
 * creating this view from the ExecutionRecord + ExecutionStore.
 *
 * Golden Rule #2:
 *   Brain reads this projection.
 *   Execution holds MutableExecutionState (ExecutionRecord).
 *   NEVER pass ExecutionRecord directly to a brain.
 */
export interface ExecutionStateView {
  /** Execution ID */
  executionId: string;
  /** Brain type currently assigned */
  brainType: string;
  /** The goal being pursued */
  goal: Goal;
  /** Current execution status */
  status: ExecutionStatus;
  /** Current plan (if planned) */
  plan: BrainPlan | null;
  /** All steps in the plan */
  steps: BrainPlanStep[];
  /** Completed steps (from execution record) */
  completedSteps: ExecutionStepRecord[];
  /** Failed steps */
  failedSteps: ExecutionStepRecord[];
  /** Currently running step (if any) */
  runningStep: ExecutionStepRecord | null;
  /** Current step index */
  currentStepIndex: number;
  /** Total tokens consumed so far */
  tokensUsed: { input: number; output: number };
  /** Total duration so far */
  durationMs: number;
  /** Memory snapshot (read-only) */
  memory: {
    shortTerm: Array<{ content: string; importance: number }>;
    longTerm: Array<{ content: string; importance: number }>;
    contextTokens: number;
    maxContextTokens: number;
  };
  /** Reflection history (read-only) */
  reflections: BrainReflection[];
  /** Metadata from the execution record */
  metadata: Record<string, unknown>;
}

// ── Agent Brain Interface (THE CONTRACT) ─────────────────────

/**
 * AgentBrain — the core cognitive contract.
 *
 * A Brain is a PURE decision function. It receives execution state
 * and produces decisions. It owns NO state.
 *
 * ┌──────────────────────────────────────────────────────────────┐
 * │  PHOENIX v9 — 3 GOLDEN RULES FOR BRAINS                      │
 * ├──────────────────────────────────────────────────────────────┤
 * │                                                              │
 * │  Rule #1: Brain = Decision ONLY (never execution)             │
 * │    ❌ Never: await gateway.generate(...)                      │
 * │    ✅ Always: return { type: "execute_step", step: {...} }    │
 * │    Test: Remove ExecutionEngine → Brain cannot function.      │
 * │                                                              │
 * │  Rule #2: Brain reads PROJECTION (never real state)           │
 * │    ❌ Never: context.steps.push(...)                          │
 * │    ❌ Never: context.status = "failed"                         │
 * │    ✅ Always: context.getPendingSteps() (read-only)            │
 * │    Brain receives ReadonlyExecutionView. Execution owns state. │
 * │                                                              │
 * │  Rule #3: Brain = POLICY (not strategy)                       │
 * │    Brain: decide(), reflect() — what/continue/correct          │
 * │    Planner: buildPlan() — strategy                             │
 * │    Execution: runPlan() — mechanics                            │
 * │    Brain answers 3 questions: what to do? continue? correct?   │
 * │                                                              │
 * │  SECRET RULE: Execution MUST survive a stupid Brain.          │
 * │    Replace DefaultBrain with RandomBrain → runtime works.     │
 * │    Because brains change, runtime stays.                       │
 * └──────────────────────────────────────────────────────────────┘
 *
 * Import rules:
 *  - Brain MUST be stateless (no mutable instance fields)
 *  - Brain MUST NOT import from: execution/, kernel/, telemetry/
 *  - Brain MAY import from: contracts/ only
 *
 * @example
 * ```ts
 * class PlannerBrain implements AgentBrain {
 *   readonly type = "planner";
 *   async plan(goal, state) { ... }
 *   async decide(state) { ... }
 *   async reflect(state, stepResult) { ... }
 * }
 * ```
 */
export interface AgentBrain {
  /** Unique brain type identifier (e.g., "default", "planner", "coder") */
  readonly type: string;

  /** Human-readable brain description */
  readonly description?: string;

  /**
   * Plan — decompose a goal into executable steps.
   *
   * Called when execution starts (no plan yet) or when the plan
   * needs revision (after a `revise_plan` decision or failure).
   *
   * @param goal - The goal to achieve
   * @param state - Current execution state (may have partial results)
   * @returns A plan with ordered steps
   */
  plan(goal: Goal, state: ExecutionStateView): Promise<BrainPlan>;

  /**
   * Decide — choose the next action based on current state.
   *
   * Called on every execution tick. The brain inspects the state
   * and returns a decision. The execution engine acts on it.
   *
   * @param state - Current read-only execution state
   * @returns A decision for the execution engine to execute
   */
  decide(state: ExecutionStateView): Promise<BrainDecision>;

  /**
   * Reflect — evaluate a completed step's outcome.
   *
   * Called after a step completes (success or failure).
   * The brain assesses quality and suggests next action.
   *
   * @param state - Current execution state
   * @param stepResult - The step that just completed
   * @returns Reflection assessment
   */
  reflect(
    state: ExecutionStateView,
    stepResult: ExecutionStepRecord
  ): Promise<BrainReflection>;
}

// ── Brain Capabilities (optional introspection) ───────────────

/**
 * Optional capability descriptor for brain discovery.
 * Brains MAY implement this for self-description.
 */
export interface BrainCapabilities {
  /** Which step actions this brain supports */
  supportedActions: Array<BrainStepAction["type"]>;
  /** Whether this brain supports plan revision mid-execution */
  supportsRevision: boolean;
  /** Whether this brain supports delegation to other brains */
  supportsDelegation: boolean;
  /** Maximum steps this brain typically produces */
  typicalStepRange: { min: number; max: number };
  /** Suggested use cases */
  useCases: string[];
}
