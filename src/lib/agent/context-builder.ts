// ============================================================
// Phoenix Agent OS v7 — Context Builder
// Assembles context from 7 sources with priority-based token budgeting.
// Sources: goal(10), system(9), step_result(8), memory(7),
//          tool_output(6), compressed_history(5), reflection(4)
// ============================================================

import type {
  AgentSession, AgentStep, MemorySnapshot, MemoryEntry,
  ContextSection, BuiltContext, ContextBuilderConfig,
} from "./types";
import { DEFAULT_CONTEXT_BUILDER_CONFIG } from "./types";

// ── Token estimation & keyword extraction ───────────────────

const CHARS_PER_TOKEN = 4;

const STOP_WORDS = new Set(
  "a an the is are was were be been being have has had do does did will would could should may might shall can need dare ought used to of in for on with at by from as into through during before after above below between out off over under again further then once here there when where why how all each every both few more most other some such no nor not only own same so than too very just because but and or if while that this these those it its we they them their our".split(" "),
);

/** Estimate token count for a string (chars / 4). */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / CHARS_PER_TOKEN);
}

/** Extract searchable keywords from text, filtering stop words. */
function extractKeywords(text: string): string[] {
  return text.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter((w) => w.length > 2 && !STOP_WORDS.has(w));
}

/** Compute relevance score (0-1) between keywords and a memory entry's tags. */
function computeMemoryRelevance(keywords: string[], entry: MemoryEntry): number {
  const tagSet = new Set(entry.tags.map((t) => t.toLowerCase()));
  const matchCount = keywords.filter((kw) => tagSet.has(kw)).length;
  if (matchCount === 0) return 0;
  return entry.importance * 0.4 + (matchCount / Math.max(keywords.length, 1)) * 0.6;
}

// ── Section collectors ─────────────────────────────────────

/** (Priority 10) Session goal and plan strategy. */
function collectGoalContext(session: AgentSession): ContextSection {
  const parts = [`Goal: ${session.goal}`];
  if (session.plan) {
    const { steps, strategy } = session.plan;
    parts.push(`Strategy: ${strategy}`, `Total steps: ${steps.length}`, `Current step: ${session.currentStepIndex + 1}/${steps.length}`);
  }
  const content = parts.join("\n");
  return { type: "goal", content, priority: 10, estimatedTokens: estimateTokens(content), source: "session.goal", createdAt: Date.now() };
}

/** (Priority 9) Execution status, step counts, token totals. */
function collectSystemContext(session: AgentSession): ContextSection {
  const completed = session.steps.filter((s) => s.status === "completed").length;
  const failed = session.steps.filter((s) => s.status === "failed").length;
  const tokens = session.steps.reduce((sum, s) => sum + s.tokensUsed.input + s.tokensUsed.output, 0);
  const parts = [
    `Session status: ${session.status}`, `Session age: ${Date.now() - session.createdAt}ms`,
    `Steps completed: ${completed}`, `Steps failed: ${failed}`, `Total steps: ${session.steps.length}`,
    `Total tokens used: ${tokens}`, `Memory entries: ${session.memory.totalEntries}`,
    `Reflection history: ${session.reflectionHistory.length} entries`,
  ];
  if (session.error) parts.push(`Last error: ${session.error}`);
  const content = parts.join("\n");
  return { type: "system", content, priority: 9, estimatedTokens: estimateTokens(content), source: "session.status", createdAt: Date.now() };
}

/** (Priority 8) Last N step outputs from completed steps. */
function collectStepResults(session: AgentSession, config: ContextBuilderConfig): ContextSection[] {
  return session.steps
    .filter((s) => s.status === "completed" && s.output.length > 0)
    .slice(-config.maxStepResults)
    .map((r) => {
      const content = `Step ${r.stepIndex}: ${r.stepId}\nOutput: ${r.output}${r.error ? `\nError: ${r.error}` : ""}`;
      return { type: "step_result" as const, content, priority: 8, estimatedTokens: estimateTokens(content), source: `step.${r.stepId}`, createdAt: r.completedAt };
    });
}

/** (Priority 7) Memories whose tags match current step keywords. */
function collectRelevantMemories(step: AgentStep, memorySnapshot: MemorySnapshot, config: ContextBuilderConfig): ContextSection[] {
  const allEntries = [...memorySnapshot.working, ...memorySnapshot.shortTerm, ...memorySnapshot.longTerm];
  const keywords = extractKeywords(`${step.description} ${step.action.prompt ?? ""} ${step.action.toolName ?? ""}`);
  if (keywords.length === 0 || allEntries.length === 0) return [];

  return allEntries
    .map((entry) => ({ entry, score: computeMemoryRelevance(keywords, entry) }))
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, config.maxMemoryEntries)
    .map(({ entry, score }) => {
      const content = `[${entry.type}] (relevance: ${score.toFixed(2)}) ${entry.content}`;
      return { type: "memory" as const, content, priority: 7, estimatedTokens: estimateTokens(content), source: `memory.${entry.id}`, createdAt: entry.accessedAt };
    });
}

/** (Priority 6) Recent tool call outputs across all steps. */
function collectToolOutputs(session: AgentSession, config: ContextBuilderConfig): ContextSection[] {
  return session.steps
    .flatMap((s) => s.toolCalls)
    .filter((tc) => tc.status === "success" || tc.status === "error")
    .slice(-config.maxToolOutputs)
    .map((tc) => {
      const out = typeof tc.output === "string" ? tc.output : JSON.stringify(tc.output);
      const content = `Tool: ${tc.toolName} (${tc.status}, ${tc.durationMs}ms)\nInput: ${JSON.stringify(tc.input)}${tc.error ? `\nError: ${tc.error}` : `\nOutput: ${out}`}`;
      return { type: "tool_output" as const, content, priority: 6, estimatedTokens: estimateTokens(content), source: `tool.${tc.id}`, createdAt: tc.timestamp };
    });
}

/** (Priority 5) Summary of older step results beyond the recent window. */
function collectCompressedHistory(session: AgentSession, config: ContextBuilderConfig): ContextSection | null {
  if (!config.includeCompressedHistory) return null;
  const allCompleted = session.steps.filter((s) => s.status === "completed" && s.output.length > 0);
  const older = allCompleted.slice(0, Math.max(0, allCompleted.length - config.maxStepResults));
  if (older.length === 0) return null;
  const summaries = older.map((s) => {
    const t = s.output.length > 120 ? `${s.output.slice(0, 120)}…` : s.output;
    return `Step ${s.stepIndex}: ${t}`;
  });
  const content = `Compressed history (${older.length} older steps):\n${summaries.join("\n")}`;
  return { type: "compressed_history", content, priority: 5, estimatedTokens: estimateTokens(content), source: "session.compressed_history", createdAt: Date.now() };
}

/** (Priority 4) Latest reflection evaluation and suggested fix. */
function collectReflectionInsight(session: AgentSession, config: ContextBuilderConfig): ContextSection | null {
  if (!config.includeReflectionHistory || session.reflectionHistory.length === 0) return null;
  const last = session.reflectionHistory[session.reflectionHistory.length - 1];
  const parts = [
    `Evaluation: ${last.evaluation} (score: ${last.qualityScore.toFixed(2)})`,
    `Issues: ${last.issues.length > 0 ? last.issues.join("; ") : "None"}`,
    `Suggested fix: ${last.suggestedFix || "None"}`, `Action decided: ${last.action}`,
  ];
  if (last.iteration > 1) parts.push(`Iteration: ${last.iteration}`);
  const content = parts.join("\n");
  return { type: "reflection", content, priority: 4, estimatedTokens: estimateTokens(content), source: `reflection.${last.stepId}`, createdAt: last.timestamp };
}

// ── Token budget manager ───────────────────────────────────

/**
 * Apply token budget: include highest-priority sections first.
 * High-priority sections (≥8) are truncated rather than dropped entirely.
 */
function applyTokenBudget(
  sections: ContextSection[], maxTokens: number,
): { included: ContextSection[]; truncated: boolean; compressedSections: number } {
  const sorted = [...sections].sort((a, b) => b.priority !== a.priority ? b.priority - a.priority : b.createdAt - a.createdAt);
  let usedTokens = 0;
  const included: ContextSection[] = [];
  let compressedSections = 0;

  for (const section of sorted) {
    if (usedTokens + section.estimatedTokens <= maxTokens) {
      included.push(section);
      usedTokens += section.estimatedTokens;
    } else if (section.priority >= 8) {
      // Truncate high-priority sections to fit
      const remaining = maxTokens - usedTokens;
      if (remaining > 20) {
        included.push({ ...section, content: section.content.slice(0, remaining * CHARS_PER_TOKEN) + "\n[...truncated...]", estimatedTokens: remaining });
        usedTokens = maxTokens;
        compressedSections++;
      }
    } else {
      compressedSections++;
    }
  }

  included.sort((a, b) => b.priority - a.priority);
  return { included, truncated: compressedSections > 0, compressedSections };
}

// ── Public API ─────────────────────────────────────────────

const SECTION_LABELS: Record<ContextSection["type"], string> = {
  goal: "GOAL", system: "SYSTEM", step_result: "STEP RESULT",
  memory: "MEMORY", tool_output: "TOOL OUTPUT",
  compressed_history: "COMPRESSED HISTORY", reflection: "REFLECTION",
};

/**
 * Build context from multiple sources into an optimized prompt context.
 *
 * Collects sections from 7 context sources, applies priority-based
 * token budgeting, and returns a ready-to-format context object.
 *
 * @param session - The current agent session with history and state
 * @param currentStep - The step being executed right now
 * @param memorySnapshot - Current memory layer snapshot
 * @param config - Optional overrides for context builder configuration
 * @returns Assembled context with token metrics
 */
export function buildContext(
  session: AgentSession, currentStep: AgentStep,
  memorySnapshot: MemorySnapshot, config?: Partial<ContextBuilderConfig>,
): BuiltContext {
  const cfg: ContextBuilderConfig = { ...DEFAULT_CONTEXT_BUILDER_CONFIG, ...config };
  const sections: ContextSection[] = [
    collectGoalContext(session),
    collectSystemContext(session),
    ...collectStepResults(session, cfg),
    ...collectRelevantMemories(currentStep, memorySnapshot, cfg),
    ...collectToolOutputs(session, cfg),
  ];

  const compressed = collectCompressedHistory(session, cfg);
  if (compressed) sections.push(compressed);
  const reflection = collectReflectionInsight(session, cfg);
  if (reflection) sections.push(reflection);

  const { included, truncated, compressedSections } = applyTokenBudget(sections, cfg.maxTokens);
  const totalTokens = included.reduce((sum, s) => sum + s.estimatedTokens, 0);

  return {
    sections: included, totalTokens, maxTokens: cfg.maxTokens,
    tokenUtilization: cfg.maxTokens > 0 ? totalTokens / cfg.maxTokens : 0,
    truncated, compressedSections,
  };
}

/**
 * Format a built context into a clean prompt string.
 *
 * Sections are separated by `\n---\n` and prefixed with type labels
 * like `[GOAL]`, `[STEP RESULT]`, `[MEMORY]`, etc.
 *
 * @param context - The built context to format
 * @returns Formatted prompt string ready for LLM consumption
 */
export function formatContextAsPrompt(context: BuiltContext): string {
  return context.sections
    .map((s) => `[${SECTION_LABELS[s.type] ?? s.type.toUpperCase()}]\n${s.content}`)
    .join("\n---\n");
}

/**
 * Analyze the quality of a built context and produce actionable feedback.
 *
 * Evaluates presence of critical sections, context relevance,
 * token utilization, and returns a quality score from 0 to 1
 * along with identified issues and improvement suggestions.
 *
 * @param context - The built context to analyze
 * @returns Quality score (0-1), identified issues, and improvement suggestions
 */
export function analyzeContextQuality(context: BuiltContext): {
  score: number; issues: string[]; suggestions: string[];
} {
  const issues: string[] = [];
  const suggestions: string[] = [];
  let score = 1.0;
  const types = new Set(context.sections.map((s) => s.type));

  // Critical section checks
  if (!types.has("goal")) { issues.push("Goal context is missing — the LLM lacks direction"); score -= 0.3; }
  if (!types.has("system")) { issues.push("System context is missing — execution status unavailable to LLM"); score -= 0.1; }

  // Step result coverage
  const stepResults = context.sections.filter((s) => s.type === "step_result");
  if (stepResults.length === 0 && types.has("compressed_history")) {
    suggestions.push("Only compressed history available; recent step results may improve relevance");
    score -= 0.1;
  } else if (stepResults.length === 0) {
    issues.push("No step results available — the LLM has no prior execution context");
    score -= 0.25;
  }

  // Memory relevance
  const memories = context.sections.filter((s) => s.type === "memory");
  if (memories.length === 0) {
    suggestions.push("No relevant memories found — consider enriching memory tags for future steps");
  } else if (memories.length <= 2) {
    suggestions.push("Few memory entries matched — adding more descriptive tags could improve recall");
  }

  // Token utilization
  if (context.tokenUtilization < 0.3 && context.maxTokens > 1000) {
    suggestions.push("Context utilization is low — consider increasing maxStepResults or maxMemoryEntries");
  }
  if (context.tokenUtilization > 0.95 && context.truncated) {
    issues.push("Context nearly full with truncation — some information is lost");
    suggestions.push("Increase maxTokens or reduce maxStepResults/maxToolOutputs to fit the budget");
    score -= 0.15;
  }

  // Reflection presence
  if (!types.has("reflection")) {
    suggestions.push("No reflection insights included — enabling them can improve error recovery");
  }

  return { score: Math.max(0, Math.min(1, score)), issues, suggestions };
}
