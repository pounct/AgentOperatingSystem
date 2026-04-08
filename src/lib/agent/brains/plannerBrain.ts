// ============================================================
// Phoenix v9 — Planner Brain
//
// Multi-step planning brain that decomposes complex goals into
// structured plans with dependencies.
//
// Strategy:
//   plan: Decompose goal into 3-5 steps based on heuristic analysis
//   decide: Execute pending steps respecting dependencies
//   reflect: Assess quality, suggest revision on persistent failures
//
// ARCHITECTURE RULE (Golden Rule #1):
//   This brain NEVER:
//   - Calls the LLM gateway
//   - Modifies execution state
//   - Performs retries
//   - Writes to database
//
//   This brain ONLY:
//   - Reads ExecutionStateView (read-only)
//   - Produces BrainDecision (pure output)
//   - Produces BrainReflection (pure assessment)
//
// ARCHITECTURE RULE (Golden Rule #3):
//   Brain defines policy — what to do, continue?, correct?
//   Execution defines mechanics — how to execute, retry, replan.
//
// RANDOM BRAIN TEST:
//   This brain produces deterministic decisions based on state.
//   Replacing it with RandomBrain would still work because the
//   ExecutionEngine handles any BrainDecision type.
// ============================================================

import type {
  AgentBrain,
  Goal,
  ExecutionStateView,
  BrainPlan,
  BrainPlanStep,
  BrainDecision,
  BrainReflection,
  BrainCapabilities,
} from "@/lib/contracts";

// ── Step Decomposition Patterns ─────────────────────────────

/** Patterns that indicate multi-step goals */
const MULTI_STEP_PATTERNS: Array<{
  keywords: string[];
  stepTemplate: (goal: string, context?: string) => BrainPlanStep[];
}> = [
  {
    keywords: ["analyze", "research", "investigate", "explore", "study", "review", "examine", "compare", "evaluate"],
    stepTemplate: (goal, context) => [
      createStep(0, "Gather information and context", "llm_call", {
        prompt: goal,
        systemPrompt: buildSystemPrompt("gather information", context),
      }),
      createStep(1, "Analyze and synthesize findings", "llm_call", {
        prompt: goal,
        systemPrompt: buildSystemPrompt("analyze comprehensively", context),
      }, ["step_0"]),
      createStep(2, "Produce structured analysis output", "llm_call", {
        prompt: goal,
        systemPrompt: buildSystemPrompt("produce structured output", context),
      }, ["step_1"]),
    ],
  },
  {
    keywords: ["create", "build", "write", "generate", "design", "compose", "draft", "implement", "develop"],
    stepTemplate: (goal, context) => [
      createStep(0, "Plan the creation approach", "llm_call", {
        prompt: goal,
        systemPrompt: buildSystemPrompt("plan the approach and structure", context),
      }),
      createStep(1, "Execute the creation", "llm_call", {
        prompt: goal,
        systemPrompt: buildSystemPrompt("execute the creation task", context),
      }, ["step_0"]),
      createStep(2, "Review and refine the output", "llm_call", {
        prompt: goal,
        systemPrompt: buildSystemPrompt("review and refine the output", context),
      }, ["step_1"]),
    ],
  },
  {
    keywords: ["fix", "debug", "troubleshoot", "resolve", "repair", "solve", "diagnose"],
    stepTemplate: (goal, context) => [
      createStep(0, "Identify the root cause", "llm_call", {
        prompt: goal,
        systemPrompt: buildSystemPrompt("identify the root cause of the problem", context),
      }),
      createStep(1, "Propose solution", "llm_call", {
        prompt: goal,
        systemPrompt: buildSystemPrompt("propose a concrete solution", context),
      }, ["step_0"]),
      createStep(2, "Verify the fix", "llm_call", {
        prompt: goal,
        systemPrompt: buildSystemPrompt("verify the solution works", context),
      }, ["step_1"]),
    ],
  },
  {
    keywords: ["translate", "convert", "transform", "rewrite", "refactor", "migrate", "adapt"],
    stepTemplate: (goal, context) => [
      createStep(0, "Understand the source material", "llm_call", {
        prompt: goal,
        systemPrompt: buildSystemPrompt("understand the source material thoroughly", context),
      }),
      createStep(1, "Perform the transformation", "llm_call", {
        prompt: goal,
        systemPrompt: buildSystemPrompt("perform the transformation accurately", context),
      }, ["step_0"]),
      createStep(2, "Verify output quality", "llm_call", {
        prompt: goal,
        systemPrompt: buildSystemPrompt("verify output quality and accuracy", context),
      }, ["step_1"]),
    ],
  },
  {
    keywords: ["explain", "teach", "tutorial", "guide", "walkthrough", "how to", "instruct"],
    stepTemplate: (goal, context) => [
      createStep(0, "Outline the explanation structure", "llm_call", {
        prompt: goal,
        systemPrompt: buildSystemPrompt("create a clear outline for the explanation", context),
      }),
      createStep(1, "Write the detailed explanation", "llm_call", {
        prompt: goal,
        systemPrompt: buildSystemPrompt("write a thorough, clear explanation", context),
      }, ["step_0"]),
      createStep(2, "Add examples and summaries", "llm_call", {
        prompt: goal,
        systemPrompt: buildSystemPrompt("enhance with examples and summaries", context),
      }, ["step_1"]),
    ],
  },
];

// ── Helpers ─────────────────────────────────────────────────

function createStep(
  index: number,
  description: string,
  actionType: "llm_call" | "tool_call",
  action: { prompt: string; systemPrompt: string },
  dependsOn: string[] = []
): BrainPlanStep {
  const planId = "plan";
  return {
    id: `${planId}_step_${index}`,
    index,
    description,
    dependsOn,
    action: {
      type: actionType,
      prompt: action.prompt,
      systemPrompt: action.systemPrompt,
    },
    expectedOutput: `Output for: ${description}`,
    suggestedTimeoutMs: 30_000,
  };
}

function buildSystemPrompt(instruction: string, context?: string): string {
  let prompt = `You are a helpful assistant. ${instruction}. Be thorough and precise.`;
  if (context) {
    prompt = `Context: ${context}\n\n${prompt}`;
  }
  return prompt;
}

function matchesPattern(goal: string): Array<BrainPlanStep> | null {
  const lowerGoal = goal.toLowerCase();
  for (const pattern of MULTI_STEP_PATTERNS) {
    if (pattern.keywords.some((kw) => lowerGoal.includes(kw))) {
      const steps = pattern.stepTemplate(goal);
      // Generate unique IDs for steps
      const planId = `plan_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      return steps.map((step, i) => ({
        ...step,
        id: `${planId}_step_${i}`,
        dependsOn: step.dependsOn.map((_, j) => `${planId}_step_${j}`),
      }));
    }
  }
  return null;
}

// ── PlannerBrain ────────────────────────────────────────────

/**
 * Planner Brain — multi-step planning for complex goals.
 *
 * Decomposes goals into 3-5 sequential steps based on
 * heuristic keyword analysis. More sophisticated than
 * DefaultBrain (single-step) but still deterministic.
 *
 * This brain is stateless — it produces the same plan for
 * the same goal every time. Plan caching can be added at
 * the BrainInvoker level without modifying this brain.
 */
export class PlannerBrain implements AgentBrain {
  readonly type = "planner";
  readonly description = "Multi-step planning brain for complex goal decomposition";

  /**
   * Plan — decompose a goal into structured steps.
   *
   * Strategy:
   * 1. If state has a valid plan with pending steps → keep it
   * 2. Match goal against known patterns → use template
   * 3. Fallback → 2-step plan (understand + execute)
   *
   * Golden Rule #1: This only produces a plan (BrainPlan).
   * It NEVER calls the gateway, never executes, never mutates state.
   */
  async plan(goal: Goal, state: ExecutionStateView): Promise<BrainPlan> {
    // Reuse existing plan if it has pending steps
    if (state.plan) {
      const hasPending = state.plan.steps.some(
        (s) => s.index >= state.currentStepIndex &&
          !state.completedSteps.some((cs) => cs.description === s.description) &&
          !state.failedSteps.some((fs) => fs.description === s.description)
      );
      if (hasPending) {
        return state.plan;
      }
    }

    const planId = `plan_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

    // Try pattern matching
    const patternSteps = matchesPattern(goal.description);
    if (patternSteps) {
      return {
        id: planId,
        goal: goal.description,
        steps: patternSteps,
        strategy: "sequential",
        reasoning: `Planner brain: multi-step decomposition matched pattern for "${goal.description.slice(0, 60)}"`,
        estimatedSteps: patternSteps.length,
        requiredTools: [],
        createdAt: Date.now(),
      };
    }

    // Fallback: 2-step plan (understand + execute)
    const steps: BrainPlanStep[] = [
      {
        id: `${planId}_step_0`,
        index: 0,
        description: "Understand the goal and plan approach",
        dependsOn: [],
        action: {
          type: "llm_call",
          prompt: goal.description,
          systemPrompt: buildSystemPrompt("understand the goal and plan your approach", goal.context),
        },
        expectedOutput: "Understanding and approach plan",
        suggestedTimeoutMs: 30_000,
      },
      {
        id: `${planId}_step_1`,
        index: 1,
        description: "Execute the goal",
        dependsOn: [`${planId}_step_0`],
        action: {
          type: "llm_call",
          prompt: goal.description,
          systemPrompt: buildSystemPrompt("execute the goal based on understanding", goal.context),
        },
        expectedOutput: "Final output",
        suggestedTimeoutMs: 30_000,
      },
    ];

    return {
      id: planId,
      goal: goal.description,
      steps,
      strategy: "sequential",
      reasoning: `Planner brain: 2-step fallback for "${goal.description.slice(0, 60)}"`,
      estimatedSteps: 2,
      requiredTools: [],
      createdAt: Date.now(),
    };
  }

  /**
   * Decide — choose the next action based on execution state.
   *
   * Strategy:
   * 1. No plan → complete (caller should invoke plan() first)
   * 2. Find next step whose dependencies are met → execute it
   * 3. All steps completed → complete with accumulated output
   * 4. All steps failed → fail
   * 5. No steps ready but some pending → wait
   *
   * Golden Rule #1: This only produces a decision (BrainDecision).
   * It NEVER executes steps, never modifies state.
   */
  async decide(state: ExecutionStateView): Promise<BrainDecision> {
    const { plan, steps, completedSteps, failedSteps } = state;

    // No plan — signal planning is needed
    if (!plan) {
      return {
        type: "complete",
        result: "No plan available. Planning phase required.",
        quality: 0,
      } satisfies BrainDecision;
    }

    const completedIds = new Set(completedSteps.map((s) => s.description));
    const failedIds = new Set(failedSteps.map((s) => s.description));

    // Find next step whose dependencies are all completed
    const nextStep = steps.find((step) => {
      if (completedIds.has(step.description) || failedIds.has(step.description)) {
        return false;
      }
      // Check all dependencies are met
      return step.dependsOn.every((depId) => {
        const depStep = steps.find((s) => s.id === depId);
        if (!depStep) return true; // Unknown dep → assume met
        return completedIds.has(depStep.description);
      });
    });

    if (nextStep) {
      return {
        type: "execute_step",
        step: nextStep,
        reason: `Next pending step: "${nextStep.description}" (index ${nextStep.index})`,
      } satisfies BrainDecision;
    }

    // Check if all steps are done (completed or failed)
    const allDone = steps.every(
      (s) => completedIds.has(s.description) || failedIds.has(s.description)
    );

    if (allDone) {
      if (completedSteps.length >= plan.steps.length) {
        // All completed — success
        const outputs = completedSteps.map((s) => s.output).filter(Boolean);
        return {
          type: "complete",
          result: outputs.join("\n\n---\n\n"),
          quality: failedSteps.length === 0 ? 1.0 : 0.7,
        } satisfies BrainDecision;
      }

      // All failed or mixed
      const lastError = failedSteps[failedSteps.length - 1]?.error ?? "Steps exhausted";
      return {
        type: "fail",
        reason: `Plan exhausted: ${completedSteps.length} completed, ${failedSteps.length} failed. Last error: ${lastError}`,
        recovery: completedSteps.length > 0 ? "delegate" : "abort",
      } satisfies BrainDecision;
    }

    // Some steps pending but none ready (dependency not met)
    // This shouldn't normally happen with correct dependency chains
    return {
      type: "wait",
      reason: "Waiting for dependent steps to complete",
      maxWaitMs: 5_000,
    } satisfies BrainDecision;
  }

  /**
   * Reflect — assess a completed step's quality.
   *
   * Strategy:
   * - Success with output → satisfactory (continue)
   * - Success with short output → partial (retry once)
   * - Failure → error (retry up to 2 times, then suggest abort)
   *
   * IMPORTANT (Golden Rule #3):
   *   This only produces BrainReflection (quality/issues/action).
   *   It NEVER retries, replans, or aborts.
   *   The ExecutionEngine decides what to do with this reflection.
   */
  async reflect(
    state: ExecutionStateView,
    stepResult: { id: string; status: string; output: string; error: string | null }
  ): Promise<BrainReflection> {
    const isFailure = stepResult.status === "failed";
    const hasOutput = stepResult.output && stepResult.output.trim().length > 0;
    const shortOutput = stepResult.output && stepResult.output.trim().length < 20;

    // Count previous reflections for this step
    const previousReflections = state.reflections.filter(
      (r) => r.stepId === stepResult.id
    );

    if (isFailure) {
      const errorStr = stepResult.error ?? "Unknown error";
      if (previousReflections.length >= 2) {
        // Max retries reached — suggest abort
        return {
          stepId: stepResult.id,
          quality: 0,
          assessment: "error",
          issues: [errorStr, `Max retries (${previousReflections.length}) reached`],
          action: "abort",
          suggestedFix: undefined,
        };
      }
      // Suggest retry
      return {
        stepId: stepResult.id,
        quality: 0,
        assessment: "error",
        issues: [errorStr],
        action: "retry",
        suggestedFix: `Retry with error context: "${errorStr.slice(0, 200)}"`,
      };
    }

    if (!hasOutput || shortOutput) {
      if (previousReflections.length >= 1) {
        // Already retried once — continue
        return {
          stepId: stepResult.id,
          quality: 0.3,
          assessment: "insufficient",
          issues: ["Step output is empty or too short"],
          action: "continue",
        };
      }
      return {
        stepId: stepResult.id,
        quality: 0.3,
        assessment: "insufficient",
        issues: ["Step output is empty or too short"],
        action: "retry",
        suggestedFix: "Retry with explicit instruction to provide detailed output",
      };
    }

    // Success with good output
    return {
      stepId: stepResult.id,
      quality: 0.8,
      assessment: "satisfactory",
      issues: [],
      action: "continue",
    };
  }

  /**
   * Get capabilities for this brain.
   * Used for brain discovery and routing.
   */
  getCapabilities(): BrainCapabilities {
    return {
      supportedActions: ["llm_call"],
      supportsRevision: true,
      supportsDelegation: true,
      typicalStepRange: { min: 2, max: 5 },
      useCases: [
        "Complex multi-step goals",
        "Research and analysis tasks",
        "Content creation with revision",
        "Debugging and troubleshooting",
        "Any goal requiring structured decomposition",
      ],
    };
  }
}
