import {
  AgentPlan, AgentStep, PlanStrategy, StepAction,
} from "./types";

// Constants
const MAX_STEPS_DEFAULT = 10;
const STEP_TIMEOUT_DEFAULT = 30000;

let _planCounter = 0;
let _stepCounter = 0;

/** Generate unique plan ID */
function generatePlanId(): string {
  _planCounter++;
  return `plan_${Date.now().toString(36)}_${_planCounter.toString(36)}`;
}

/** Generate unique step ID */
function generateStepId(): string {
  _stepCounter++;
  return `step_${Date.now().toString(36)}_${_stepCounter.toString(36)}`;
}

/**
 * Decompose a user goal into an execution plan.
 *
 * v6: Uses heuristic rules + keyword analysis to create plans.
 * Future: Will use LLM-based planning for complex goals.
 *
 * Strategy:
 *  1. Analyze goal keywords to identify task type
 *  2. Generate appropriate steps based on task type
 *  3. Order steps by dependency
 *  4. Assign tools to each step
 */
export function createPlan(
  goal: string,
  strategy: PlanStrategy = "sequential",
  options?: { maxSteps?: number; model?: string }
): AgentPlan {
  const maxSteps = options?.maxSteps || MAX_STEPS_DEFAULT;
  const model = options?.model || "llama3.2:3b";
  
  const goalAnalysis = analyzeGoal(goal);
  const steps = generateSteps(goal, goalAnalysis, model, maxSteps);
  
  return {
    id: generatePlanId(),
    goal,
    steps,
    strategy,
    estimatedSteps: steps.length,
    createdAt: Date.now(),
  };
}

/** Analyze goal to determine task type and required capabilities */
interface GoalAnalysis {
  taskType: string;
  requiresSearch: boolean;
  requiresCode: boolean;
  requiresReasoning: boolean;
  requiresCreative: boolean;
  complexity: "simple" | "moderate" | "complex";
  keywords: string[];
}

function analyzeGoal(goal: string): GoalAnalysis {
  const lower = goal.toLowerCase();
  const keywords: string[] = [];
  
  const requiresSearch = /\b(search|find|look up|what is|who is|when|where|latest|news|information)\b/i.test(goal);
  const requiresCode = /\b(code|program|function|class|debug|fix|implement|build|create api|write code|develop|compile)\b/i.test(goal);
  const requiresReasoning = /\b(explain|why|how does|analyze|compare|evaluate|prove|derive|calculate|math|logic|reason|think|solve|optimize)\b/i.test(goal);
  const requiresCreative = /\b(write|story|poem|creative|imagine|brainstorm|draft|essay|article|blog|narrative|design|idea)\b/i.test(goal);
  
  if (requiresSearch) keywords.push("search");
  if (requiresCode) keywords.push("code");
  if (requiresReasoning) keywords.push("reasoning");
  if (requiresCreative) keywords.push("creative");
  if (!keywords.length) keywords.push("general");
  
  // Determine complexity
  const wordCount = goal.split(/\s+/).length;
  const hasMultiPart = /\b(and|then|also|furthermore|additionally|after that|next|finally)\b/i.test(goal);
  
  let complexity: GoalAnalysis["complexity"];
  if (wordCount > 20 || hasMultiPart || (requiresSearch && requiresCode)) {
    complexity = "complex";
  } else if (wordCount > 8 || keywords.length > 1) {
    complexity = "moderate";
  } else {
    complexity = "simple";
  }
  
  const taskType = requiresCode ? "code" : requiresReasoning ? "reasoning" : requiresCreative ? "creative" : requiresSearch ? "research" : "general";
  
  return {
    taskType,
    requiresSearch,
    requiresCode,
    requiresReasoning,
    requiresCreative,
    complexity,
    keywords,
  };
}

/** Generate execution steps based on goal analysis */
function generateSteps(
  goal: string,
  analysis: GoalAnalysis,
  model: string,
  maxSteps: number
): AgentStep[] {
  const steps: AgentStep[] = [];
  
  // Step 1: Understand the goal (always)
  steps.push({
    id: generateStepId(),
    index: 0,
    description: `Analyze the goal and create an approach: "${goal}"`,
    action: {
      type: "llm_call",
      prompt: `You are a planning assistant. Analyze this goal and describe your approach:\n\nGoal: ${goal}\n\nProvide a clear, step-by-step approach. Be concise.`,
      model: selectModelForTask(analysis.taskType),
      systemPrompt: "You are a helpful AI planning assistant. Break down goals into clear actionable steps.",
    },
    requiredTools: [],
    expectedOutput: "A clear approach description",
    dependsOn: [],
    maxRetries: 2,
    timeoutMs: STEP_TIMEOUT_DEFAULT,
    status: "pending",
  });
  
  // Step 2+: Based on analysis
  let stepIndex = 1;
  
  if (analysis.requiresSearch) {
    steps.push({
      id: generateStepId(),
      index: stepIndex++,
      description: "Search for relevant information",
      action: {
        type: "tool_call",
        toolName: "web_search",
        toolInput: { query: extractSearchQuery(goal) },
      },
      requiredTools: ["web_search"],
      expectedOutput: "Relevant search results",
      dependsOn: [],
      maxRetries: 2,
      timeoutMs: 15000,
      status: "pending",
    });
  }
  
  if (analysis.requiresCode) {
    steps.push({
      id: generateStepId(),
      index: stepIndex++,
      description: "Generate code solution",
      action: {
        type: "llm_call",
        prompt: `Generate code for: ${goal}\n\nProvide clean, well-commented code with explanations.`,
        model: selectModelForTask("code"),
        systemPrompt: "You are an expert programmer. Write clean, efficient, well-documented code.",
      },
      requiredTools: [],
      expectedOutput: "Code implementation with explanation",
      dependsOn: [],
      maxRetries: 2,
      timeoutMs: 60000,
      status: "pending",
    });
  }
  
  if (analysis.requiresReasoning) {
    steps.push({
      id: generateStepId(),
      index: stepIndex++,
      description: "Perform deep analysis and reasoning",
      action: {
        type: "llm_call",
        prompt: `Analyze step by step: ${goal}\n\nShow your reasoning clearly.`,
        model: selectModelForTask("reasoning"),
        systemPrompt: "You are an analytical AI. Break down complex problems step by step with clear reasoning.",
      },
      requiredTools: [],
      expectedOutput: "Detailed analysis with reasoning",
      dependsOn: [],
      maxRetries: 2,
      timeoutMs: 45000,
      status: "pending",
    });
  }
  
  if (analysis.requiresCreative) {
    steps.push({
      id: generateStepId(),
      index: stepIndex++,
      description: "Generate creative content",
      action: {
        type: "llm_call",
        prompt: `Create content for: ${goal}\n\nBe creative and engaging.`,
        model: selectModelForTask("creative"),
        systemPrompt: "You are a creative AI assistant. Generate engaging, original content.",
      },
      requiredTools: [],
      expectedOutput: "Creative content",
      dependsOn: [],
      maxRetries: 2,
      timeoutMs: 45000,
      status: "pending",
    });
  }
  
  // If only 1 step (understand goal), add an execution step
  if (steps.length === 1) {
    steps.push({
      id: generateStepId(),
      index: stepIndex++,
      description: `Execute the goal: ${goal}`,
      action: {
        type: "llm_call",
        prompt: goal,
        model: selectModelForTask(analysis.taskType),
        systemPrompt: "You are a helpful AI assistant. Provide thorough, accurate responses.",
      },
      requiredTools: [],
      expectedOutput: "Task completion result",
      dependsOn: [steps[0].id],
      maxRetries: 2,
      timeoutMs: 60000,
      status: "pending",
    });
  }
  
  // Final step: Synthesize results (for multi-step plans)
  if (steps.length > 2) {
    steps.push({
      id: generateStepId(),
      index: stepIndex++,
      description: "Synthesize results and provide final answer",
      action: {
        type: "llm_call",
        prompt: `Based on the previous steps, provide a comprehensive final answer for: ${goal}`,
        model: selectModelForTask("reasoning"),
        systemPrompt: "You are a synthesis assistant. Combine information from multiple steps into a clear, comprehensive final answer.",
      },
      requiredTools: [],
      expectedOutput: "Final synthesized answer",
      dependsOn: steps.slice(1, -1).map((s) => s.id),
      maxRetries: 1,
      timeoutMs: 30000,
      status: "pending",
    });
  }
  
  // Limit steps
  return steps.slice(0, maxSteps);
}

/** Select best model for a task type */
function selectModelForTask(taskType: string): string {
  const modelMap: Record<string, string[]> = {
    code: ["phi4:latest", "llama3.1:8b", "deepseek-r1:8b", "llama3.2:3b"],
    reasoning: ["deepseek-r1:latest", "gpt-oss:20b", "qwen2.5:14b", "mistral-nemo:custom"],
    creative: ["mistral-nemo:custom", "qwen2.5:14b", "mistral:latest"],
    research: ["qwen2.5:14b", "mistral:latest", "llama3.2:3b"],
    general: ["llama3.2:3b", "mistral:latest", "gemma2:9b"],
    fast: ["smollm2:135m", "llama3.2:1b", "llama3.2:3b"],
  };
  
  const candidates = modelMap[taskType] || modelMap.general;
  return candidates[0]; // First available
}

/** Extract search query from goal */
function extractSearchQuery(goal: string): string {
  // Remove common question prefixes
  let query = goal
    .replace(/^(what is|what are|who is|when|where|how|why|can you|please|tell me about)\s*/i, "")
    .trim();
  // Limit length
  if (query.length > 100) query = query.slice(0, 100);
  return query;
}

/** Get plan statistics */
export function getPlanStats(plan: AgentPlan): {
  totalSteps: number;
  pendingSteps: number;
  completedSteps: number;
  failedSteps: number;
  stepsWithTools: number;
  estimatedDurationMs: number;
} {
  return {
    totalSteps: plan.steps.length,
    pendingSteps: plan.steps.filter((s) => s.status === "pending").length,
    completedSteps: plan.steps.filter((s) => s.status === "completed").length,
    failedSteps: plan.steps.filter((s) => s.status === "failed").length,
    stepsWithTools: plan.steps.filter((s) => s.requiredTools.length > 0).length,
    estimatedDurationMs: plan.steps.reduce((sum, s) => sum + s.timeoutMs, 0),
  };
}
