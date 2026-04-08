// ============================================================
// Phoenix v9 — Brain Invoker
//
// The indirection layer between ExecutionEngine and Brain.
//
// WHY THIS EXISTS:
//   ExecutionEngine → BrainInvoker → BrainRegistry → AgentBrain
//
//   NOT: ExecutionEngine → Brain (direct coupling)
//
// This layer enables future additions WITHOUT refactoring:
//   - Timeouts (brain must respond within deadline)
//   - Metrics (brain latency histograms, invocation counts)
//   - Tracing (brain invocation spans)
//   - Fallback brain (use DefaultBrain if primary fails)
//   - Shadow testing (invoke shadow brain without affecting execution)
//   - Retry on transient brain errors
//
// ARCHITECTURE RULE (Golden Rule #1):
//   Brain = decision only, never execution.
//   BrainInvoker enforces this by:
//     1. Building a read-only state view from ExecutionRecord
//     2. Passing only the view to the brain
//     3. Receiving only a decision back
//     4. Never allowing the brain to access ExecutionStore or Engine
//
// ARCHITECTURE RULE (Golden Rule #2):
//   Brain reads projection, never real state.
//   BrainInvoker creates the projection (ExecutionStateView).
//   The projection is built from ExecutionRecord + ExecutionStore.
//   The brain receives it as read-only.
//
// ARCHITECTURE RULE (Golden Rule #3):
//   Brain defines policy, execution defines mechanics.
//   BrainInvoker ensures the brain only produces decisions.
//   The execution engine acts on those decisions.
//
// RANDOM BRAIN TEST:
//   If you replace any brain with a RandomBrain that returns
//   random decisions, the runtime MUST still function correctly.
//   BrainInvoker guarantees this by standardizing the output
//   envelope (BrainInvocationResult).
//
// Singleton: initBrainInvoker() / getBrainInvoker()
// ============================================================

import type {
  AgentBrain,
  Goal,
  BrainPlan,
  BrainDecision,
  BrainReflection,
  BrainPlanStep,
  ExecutionStateView,
} from "@/lib/contracts";
import type {
  BrainInvocation,
  BrainInvocationResult,
  PlanResult,
  DecisionResult,
  ReflectionResult,
  BrainSwitchEvent,
} from "@/lib/contracts";
import type {
  ExecutionRecord,
  ExecutionStepRecord,
} from "@/lib/platform/types";
import { getBrainRegistry } from "@/lib/agent/brainRegistry";
import { runtimeLog } from "@/lib/runtime-supervisor";

// ── Types ────────────────────────────────────────────────────

/** Configuration for BrainInvoker */
export interface BrainInvokerConfig {
  /** Default timeout for brain decide() calls (ms) */
  defaultDecideTimeoutMs: number;
  /** Default timeout for brain plan() calls (ms) */
  defaultPlanTimeoutMs: number;
  /** Default timeout for brain reflect() calls (ms) */
  defaultReflectTimeoutMs: number;
  /** Whether to use fallback brain on primary failure */
  enableFallback: boolean;
  /** Fallback brain type (used when primary fails) */
  fallbackBrainType: string;
}

/** Default BrainInvoker configuration */
export const DEFAULT_BRAIN_INVOKER_CONFIG: BrainInvokerConfig = {
  defaultDecideTimeoutMs: 10_000,
  defaultPlanTimeoutMs: 30_000,
  defaultReflectTimeoutMs: 15_000,
  enableFallback: true,
  fallbackBrainType: "default",
};

/** Statistics for BrainInvoker */
export interface BrainInvokerStats {
  /** Total invocations */
  totalInvocations: number;
  /** Successful invocations */
  successCount: number;
  /** Failed invocations */
  failureCount: number;
  /** Timeout count */
  timeoutCount: number;
  /** Fallback activations */
  fallbackCount: number;
  /** Total brain compute time (ms) */
  totalBrainTimeMs: number;
  /** Average brain time (ms) */
  averageBrainTimeMs: number;
  /** Per-brain-type stats */
  perBrain: Record<string, {
    invocations: number;
    successCount: number;
    failureCount: number;
    totalTimeMs: number;
    avgTimeMs: number;
  }>;
}

/** Result of invoking a brain with error handling */
export interface BrainInvokeOutcome<T> {
  /** Whether the invocation succeeded */
  success: boolean;
  /** The result (if successful) */
  result: T | null;
  /** Error message (if failed) */
  error: string | null;
  /** Time taken (ms) */
  durationMs: number;
  /** Whether fallback brain was used */
  usedFallback: boolean;
  /** Which brain type was actually invoked */
  invokedBrainType: string;
}

// ── BrainInvoker ────────────────────────────────────────────

/**
 * Brain Invoker — the indirection layer between ExecutionEngine and Brain.
 *
 * This is the ONLY way the ExecutionEngine should interact with brains.
 * Never call brain.plan()/decide()/reflect() directly.
 *
 * Responsibilities:
 *   1. Get brain from registry (or fallback)
 *   2. Build read-only state view from ExecutionRecord
 *   3. Wrap brain call with timeout + error handling
 *   4. Record metrics (invocation count, latency)
 *   5. Return standardized BrainInvocationResult
 *
 * Usage:
 * ```ts
 * const invoker = getBrainInvoker();
 * const result = await invoker.invokeDecide(executionId, "default", stateView);
 * // result.phase === "decide"
 * // result.decision is the brain's BrainDecision
 * ```
 */
export class BrainInvoker {
  private config: BrainInvokerConfig;
  private stats: {
    totalInvocations: number;
    successCount: number;
    failureCount: number;
    timeoutCount: number;
    fallbackCount: number;
    totalBrainTimeMs: number;
    perBrain: Record<string, {
      invocations: number;
      successCount: number;
      failureCount: number;
      totalTimeMs: number;
    }>;
  };

  constructor(config?: Partial<BrainInvokerConfig>) {
    this.config = { ...DEFAULT_BRAIN_INVOKER_CONFIG, ...config };
    this.stats = {
      totalInvocations: 0,
      successCount: 0,
      failureCount: 0,
      timeoutCount: 0,
      fallbackCount: 0,
      totalBrainTimeMs: 0,
      perBrain: {},
    };
  }

  // ══════════════════════════════════════════════════════════
  // CORE INVOCATION METHODS
  // ══════════════════════════════════════════════════════════

  /**
   * Invoke the brain to PLAN — decompose a goal into steps.
   *
   * The brain receives a read-only state view and produces a plan.
   * The execution engine then creates steps from the plan.
   *
   * @param executionId - Execution ID (for logging/metrics)
   * @param brainType - Which brain to use
   * @param goal - The goal to plan for
   * @param stateView - Read-only execution state view
   * @returns Standardized plan result with duration
   */
  async invokePlan(
    executionId: string,
    brainType: string,
    goal: Goal,
    stateView: ExecutionStateView
  ): Promise<PlanResult> {
    const start = Date.now();
    const outcome = await this.invokeBrain<BrainPlan>(
      executionId, brainType, "plan", stateView,
      (brain) => brain.plan(goal, stateView),
      this.config.defaultPlanTimeoutMs
    );

    if (!outcome.success || !outcome.result) {
      // Plan failure is critical — create a minimal single-step plan
      const fallbackPlan = this.createFallbackPlan(goal);
      runtimeLog("warn", `Brain plan invocation failed for ${executionId.slice(0, 8)}, using fallback plan`, {
        component: "BrainInvoker",
        brainType,
        error: outcome.error,
      });
      return {
        phase: "plan",
        plan: fallbackPlan,
        durationMs: outcome.durationMs,
      };
    }

    return {
      phase: "plan",
      plan: outcome.result,
      durationMs: outcome.durationMs,
    };
  }

  /**
   * Invoke the brain to DECIDE — choose the next action.
   *
   * The brain inspects the read-only state view and returns
   * a decision. The execution engine acts on this decision.
   *
   * @param executionId - Execution ID (for logging/metrics)
   * @param brainType - Which brain to use
   * @param stateView - Read-only execution state view
   * @param deadlineMs - Optional deadline for the decision (ms from now)
   * @returns Standardized decision result with duration
   */
  async invokeDecide(
    executionId: string,
    brainType: string,
    stateView: ExecutionStateView,
    deadlineMs?: number
  ): Promise<DecisionResult> {
    const start = Date.now();
    const timeout = deadlineMs
      ? Math.min(deadlineMs, this.config.defaultDecideTimeoutMs)
      : this.config.defaultDecideTimeoutMs;

    const outcome = await this.invokeBrain<BrainDecision>(
      executionId, brainType, "decide", stateView,
      (brain) => brain.decide(stateView),
      timeout
    );

    if (!outcome.success || !outcome.result) {
      // Decision failure — return a safe "fail" decision
      runtimeLog("error", `Brain decide invocation failed for ${executionId.slice(0, 8)}`, {
        component: "BrainInvoker",
        brainType,
        error: outcome.error,
      });
      return {
        phase: "decide",
        decision: {
          type: "fail",
          reason: `Brain invocation failed: ${outcome.error ?? "unknown error"}`,
          recovery: "abort",
        },
        durationMs: outcome.durationMs,
      };
    }

    return {
      phase: "decide",
      decision: outcome.result,
      durationMs: outcome.durationMs,
    };
  }

  /**
   * Invoke the brain to REFLECT — assess a completed step's outcome.
   *
   * The brain evaluates the step result and produces a reflection.
   * The execution engine then decides (retry/replan/continue/abort).
   *
   * IMPORTANT (Golden Rule #3):
   *   Brain's reflect() only produces BrainReflection (quality/issues/action).
   *   Execution engine decides retry/replan/abort based on the reflection.
   *   Brain NEVER retries, replans, or aborts — it only suggests.
   *
   * @param executionId - Execution ID (for logging/metrics)
   * @param brainType - Which brain to use
   * @param stateView - Read-only execution state view
   * @param stepResult - The completed step to reflect on
   * @returns Standardized reflection result with duration
   */
  async invokeReflect(
    executionId: string,
    brainType: string,
    stateView: ExecutionStateView,
    stepResult: ExecutionStepRecord
  ): Promise<ReflectionResult> {
    const start = Date.now();

    const outcome = await this.invokeBrain<BrainReflection>(
      executionId, brainType, "reflect", stateView,
      (brain) => brain.reflect(stateView, stepResult),
      this.config.defaultReflectTimeoutMs
    );

    if (!outcome.success || !outcome.result) {
      // Reflection failure — produce a safe default reflection
      runtimeLog("warn", `Brain reflect invocation failed for ${executionId.slice(0, 8)}`, {
        component: "BrainInvoker",
        brainType,
        error: outcome.error,
      });
      return {
        phase: "reflect",
        reflection: {
          stepId: stepResult.id,
          quality: stepResult.status === "completed" ? 0.5 : 0,
          assessment: stepResult.status === "completed" ? "partial" : "error",
          issues: stepResult.error ? [stepResult.error] : ["Reflection unavailable — brain error"],
          action: stepResult.status === "failed" ? "retry" : "continue",
        },
        durationMs: outcome.durationMs,
      };
    }

    return {
      phase: "reflect",
      reflection: outcome.result,
      durationMs: outcome.durationMs,
    };
  }

  // ══════════════════════════════════════════════════════════
  // STATE VIEW BUILDER (Golden Rule #2)
  // ══════════════════════════════════════════════════════════

  /**
   * Build a read-only ExecutionStateView from an ExecutionRecord.
   *
   * This is the ONLY way to create a state view for the brain.
   * The view is a projection — it contains only what the brain
   * needs to make decisions. It NEVER exposes:
   *   - ExecutionStore internals
   *   - ExecutionEngine methods
   *   - Telemetry/Kernel/Supervisor references
   *
   * Golden Rule #2: Brain reads projection, never real state.
   *
   * @param record - The execution record to project
   * @param brainType - The brain type assigned to this execution
   * @param plan - The current brain plan (if any)
   * @param reflections - Accumulated reflections (if any)
   * @returns A read-only state view for the brain
   */
  buildStateView(
    record: ExecutionRecord,
    brainType: string,
    plan: BrainPlan | null = null,
    reflections: BrainReflection[] = []
  ): ExecutionStateView {
    const completedSteps = record.steps.filter((s) => s.status === "completed");
    const failedSteps = record.steps.filter((s) => s.status === "failed");
    const runningStep = record.steps.find((s) => s.status === "running") ?? null;

    // Convert ExecutionStepRecord[] to BrainPlanStep[] from plan
    const planSteps = plan?.steps ?? [];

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
      plan,
      steps: planSteps,
      completedSteps,
      failedSteps,
      runningStep,
      currentStepIndex: record.currentStep,
      tokensUsed: record.tokensUsed,
      durationMs: record.durationMs,
      memory: {
        shortTerm: [],
        longTerm: [],
        contextTokens: record.tokensUsed.input,
        maxContextTokens: 100_000,
      },
      reflections,
      metadata: record.policy ? { policy: record.policy } : {},
    };
  }

  /**
   * Update a state view with new plan and reflections.
   * Returns a new view (immutable — never mutates the original).
   *
   * @param baseView - The existing state view
   * @param updates - Partial updates
   * @returns A new state view with updates applied
   */
  updateStateView(
    baseView: ExecutionStateView,
    updates: {
      plan?: BrainPlan | null;
      reflections?: BrainReflection[];
      completedSteps?: ExecutionStepRecord[];
      failedSteps?: ExecutionStepRecord[];
      runningStep?: ExecutionStepRecord | null;
    }
  ): ExecutionStateView {
    return {
      ...baseView,
      ...updates,
      steps: updates.plan?.steps ?? baseView.steps,
    };
  }

  // ══════════════════════════════════════════════════════════
  // STATISTICS
  // ══════════════════════════════════════════════════════════

  /**
   * Get invocation statistics.
   */
  getStats(): BrainInvokerStats {
    const perBrain: BrainInvokerStats["perBrain"] = {};
    for (const [type, data] of Object.entries(this.stats.perBrain)) {
      perBrain[type] = {
        invocations: data.invocations,
        successCount: data.successCount,
        failureCount: data.failureCount,
        totalTimeMs: data.totalTimeMs,
        avgTimeMs: data.invocations > 0
          ? Math.round(data.totalTimeMs / data.invocations)
          : 0,
      };
    }

    return {
      totalInvocations: this.stats.totalInvocations,
      successCount: this.stats.successCount,
      failureCount: this.stats.failureCount,
      timeoutCount: this.stats.timeoutCount,
      fallbackCount: this.stats.fallbackCount,
      totalBrainTimeMs: this.stats.totalBrainTimeMs,
      averageBrainTimeMs: this.stats.totalInvocations > 0
        ? Math.round(this.stats.totalBrainTimeMs / this.stats.totalInvocations)
        : 0,
      perBrain,
    };
  }

  // ══════════════════════════════════════════════════════════
  // INTERNAL: Brain Resolution + Invocation
  // ══════════════════════════════════════════════════════════

  /**
   * Core invocation method — wraps brain call with:
   *   1. Brain resolution (from registry, with fallback)
   *   2. Timeout enforcement
   *   3. Error handling
   *   4. Metrics recording
   */
  private async invokeBrain<T>(
    executionId: string,
    brainType: string,
    phase: "plan" | "decide" | "reflect",
    _stateView: ExecutionStateView,
    invoke: (brain: AgentBrain) => Promise<T>,
    timeoutMs: number
  ): Promise<BrainInvokeOutcome<T>> {
    const start = Date.now();
    let usedFallback = false;
    let resolvedBrainType = brainType;

    // 1. Resolve brain from registry
    let brain = this.resolveBrain(brainType);
    if (!brain) {
      if (this.config.enableFallback && brainType !== this.config.fallbackBrainType) {
        brain = this.resolveBrain(this.config.fallbackBrainType);
        if (brain) {
          usedFallback = true;
          resolvedBrainType = this.config.fallbackBrainType;
          this.stats.fallbackCount++;
          runtimeLog("warn", `Brain "${brainType}" not found, falling back to "${this.config.fallbackBrainType}"`, {
            component: "BrainInvoker",
            executionId: executionId.slice(0, 8),
            phase,
          });
        }
      }
      if (!brain) {
        this.recordStats(resolvedBrainType, false, 0);
        return {
          success: false,
          result: null,
          error: `Brain "${brainType}" not registered and no fallback available`,
          durationMs: Date.now() - start,
          usedFallback: false,
          invokedBrainType: brainType,
        };
      }
    }

    // 2. Invoke with timeout
    try {
      const result = await this.withTimeout(invoke(brain), timeoutMs);
      const durationMs = Date.now() - start;

      this.recordStats(resolvedBrainType, true, durationMs);
      this.recordBrainStats(resolvedBrainType, true, durationMs);

      return {
        success: true,
        result,
        error: null,
        durationMs,
        usedFallback,
        invokedBrainType: resolvedBrainType,
      };
    } catch (err) {
      const durationMs = Date.now() - start;
      const errorMessage = err instanceof Error ? err.message : String(err);
      const isTimeout = errorMessage.includes("timeout") || errorMessage.includes("Timeout");

      if (isTimeout) {
        this.stats.timeoutCount++;
      }

      this.recordStats(resolvedBrainType, false, durationMs);
      this.recordBrainStats(resolvedBrainType, false, durationMs);

      runtimeLog("error", `Brain ${phase} invocation failed: ${errorMessage}`, {
        component: "BrainInvoker",
        executionId: executionId.slice(0, 8),
        brainType: resolvedBrainType,
        phase,
        durationMs,
        isTimeout,
      });

      return {
        success: false,
        result: null,
        error: errorMessage,
        durationMs,
        usedFallback,
        invokedBrainType: resolvedBrainType,
      };
    }
  }

  /**
   * Resolve a brain from the registry.
   * Returns null if registry is not initialized or brain not found.
   */
  private resolveBrain(brainType: string): AgentBrain | null {
    const registry = getBrainRegistry();
    if (!registry) {
      runtimeLog("warn", "Brain registry not initialized — brain invocations will fail", {
        component: "BrainInvoker",
      });
      return null;
    }

    try {
      return registry.get(brainType);
    } catch {
      return null;
    }
  }

  /**
   * Wrap a promise with a timeout.
   */
  private withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error(`Brain invocation timed out after ${timeoutMs}ms`));
      }, timeoutMs);

      promise
        .then((result) => {
          clearTimeout(timer);
          resolve(result);
        })
        .catch((err) => {
          clearTimeout(timer);
          reject(err);
        });
    });
  }

  /**
   * Record global stats for an invocation.
   */
  private recordStats(brainType: string, success: boolean, durationMs: number): void {
    this.stats.totalInvocations++;
    if (success) {
      this.stats.successCount++;
    } else {
      this.stats.failureCount++;
    }
    this.stats.totalBrainTimeMs += durationMs;

    // Record in registry for cross-component visibility
    const registry = getBrainRegistry();
    if (registry) {
      registry.recordInvocation(durationMs);
    }
  }

  /**
   * Record per-brain stats.
   */
  private recordBrainStats(brainType: string, success: boolean, durationMs: number): void {
    if (!this.stats.perBrain[brainType]) {
      this.stats.perBrain[brainType] = {
        invocations: 0,
        successCount: 0,
        failureCount: 0,
        totalTimeMs: 0,
      };
    }
    const brainStats = this.stats.perBrain[brainType];
    brainStats.invocations++;
    brainStats.totalTimeMs += durationMs;
    if (success) {
      brainStats.successCount++;
    } else {
      brainStats.failureCount++;
    }
  }

  /**
   * Create a minimal fallback plan for when brain planning fails.
   * This ensures the execution can still proceed even with a broken brain.
   */
  private createFallbackPlan(goal: Goal): BrainPlan {
    const planId = `fallback_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    return {
      id: planId,
      goal: goal.description,
      steps: [
        {
          id: `${planId}_step_0`,
          index: 0,
          description: goal.description,
          dependsOn: [],
          action: {
            type: "llm_call",
            prompt: goal.description,
            systemPrompt: goal.context
              ? `Context: ${goal.context}\n\nAddress the goal directly.`
              : "Address the goal directly.",
          },
          expectedOutput: "Response to the goal",
          suggestedTimeoutMs: 30_000,
        },
      ],
      strategy: "sequential",
      reasoning: "Fallback plan — brain planning unavailable",
      estimatedSteps: 1,
      requiredTools: [],
      createdAt: Date.now(),
    };
  }
}

// ── Singleton Management ───────────────────────────────────

const INVOKER_KEY = "__phoenixBrainInvoker";

/**
 * Initialize the BrainInvoker singleton.
 *
 * @param config - Optional configuration overrides
 * @returns The singleton BrainInvoker instance
 */
export function initBrainInvoker(config?: Partial<BrainInvokerConfig>): BrainInvoker {
  const g = globalThis as unknown as Record<string, unknown>;
  if (!g[INVOKER_KEY]) {
    g[INVOKER_KEY] = new BrainInvoker(config);
    runtimeLog("info", "Phoenix Brain Invoker v9 initialized", {
      component: "BrainInvoker",
    });
  }
  return g[INVOKER_KEY] as BrainInvoker;
}

/**
 * Get the BrainInvoker singleton.
 * Initializes lazily with default config if not yet created.
 *
 * @returns The singleton BrainInvoker instance
 */
export function getBrainInvoker(): BrainInvoker {
  const g = globalThis as unknown as Record<string, unknown>;
  if (!g[INVOKER_KEY]) {
    return initBrainInvoker();
  }
  return g[INVOKER_KEY] as BrainInvoker;
}
