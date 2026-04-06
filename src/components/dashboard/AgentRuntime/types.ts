// ============================================================
// Agent Runtime Types
// ============================================================

export interface AgentSession {
  id: string;
  goal: string;
  status: string;
  plan: AgentPlan | null;
  steps: StepResult[];
  reflectionHistory: ReflectionRecord[];
  createdAt: number;
  completedAt: number | null;
  error: string | null;
}

export interface AgentPlan {
  id: string;
  goal: string;
  steps: PlanStep[];
  strategy: string;
}

export interface PlanStep {
  id: string;
  index: number;
  description: string;
  action: { type: string; prompt?: string; toolName?: string };
  status: string;
}

export interface StepResult {
  stepId: string;
  stepIndex: number;
  status: string;
  output: string;
  durationMs: number;
  reflection: ReflectionRecord | null;
  error: string | null;
  tokensUsed: { input: number; output: number };
}

export interface ReflectionRecord {
  stepId: string;
  evaluation: string;
  qualityScore: number;
  issues: string[];
  suggestedFix: string;
  action: string;
}

export interface RuntimeStatus {
  version: string;
  architecture?: string;
  sessions: { active: number; maxSessions: number };
  stats: {
    totalSessions: number;
    completedSessions: number;
    failedSessions: number;
    totalStepsExecuted: number;
    totalToolCalls: number;
    totalReflections: number;
    totalTokensUsed: { input: number; output: number };
    averageStepsPerSession: number;
    averageReflectionScore: number;
    dagExecutions?: number;
    parallelStepsExecuted?: number;
    averageDAGDepth?: number;
  };
  memory: {
    workingCount: number;
    shortTermCount: number;
    longTermCount: number;
    totalCount: number;
    contextTokens: number;
    maxContextTokens: number;
    needsCompression: boolean;
    persistence?: { adapter: string; persisted?: number; recovered?: number };
  };
  tools: {
    totalTools: number;
    builtInTools: number;
    customTools: number;
    byCategory: Record<string, number>;
    totalCalls: number;
    successRate: string;
  };
  capabilities?: Record<string, boolean>;
  scheduler?: {
    queueSize: number;
    activeTasks: number;
    completedTasks: number;
    failedTasks: number;
    rateLimitRemaining: number;
    isPaused: boolean;
  };
}

export interface SessionListItem {
  id: string;
  goal: string;
  status: string;
  stepsCompleted: number;
  stepsTotal: number;
  createdAt: number;
  durationMs: number;
}
