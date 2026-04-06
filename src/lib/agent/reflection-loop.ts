import { ReflectionRecord, ReflectionEvaluation, ReflectionAction, AgentStepResult } from "./types";

// ============================================================
// Reflection Loop — v6 Agent Runtime
//
// After each step execution, evaluate the result:
//   1. Check if output meets expectations
//   2. Score quality (0-1)
//   3. Decide next action (continue/retry/alternative/abort)
//
// Max 3 reflection iterations per step.
// ============================================================

const MAX_REFLECTION_ITERATIONS = 3;
const QUALITY_THRESHOLD_SATISFACTORY = 0.7;
const QUALITY_THRESHOLD_PARTIAL = 0.4;

/** Evaluate a step result and determine next action */
export function reflect(
  step: AgentStepResult,
  expectedOutput: string,
  iteration: number = 0,
  previousReflections: ReflectionRecord[] = []
): ReflectionRecord {
  const issues: string[] = [];
  let qualityScore = evaluateQuality(step, expectedOutput);
  
  // Check for common issues
  if (!step.output || step.output.trim().length === 0) {
    issues.push("Step produced no output");
    qualityScore *= 0.1;
  }
  
  if (step.error) {
    issues.push(`Step error: ${step.error}`);
    qualityScore *= 0.3;
  }
  
  if (step.output && step.output.length < 10) {
    issues.push("Output is very short — may be incomplete");
    qualityScore *= 0.5;
  }
  
  if (step.output && step.output.length > 5000) {
    issues.push("Output is very long — may need summarization");
    qualityScore *= 0.9;
  }
  
  // Check if output contains error indicators
  const errorPatterns = /\b(error|failed|exception|timeout|refused|denied|invalid|not found|404|500|503)\b/i;
  if (step.output && errorPatterns.test(step.output) && !expectedOutput.toLowerCase().includes("error")) {
    issues.push("Output contains error indicators");
    qualityScore *= 0.6;
  }
  
  // Check previous reflections to detect loops
  if (previousReflections.length > 0) {
    const lastReflection = previousReflections[previousReflections.length - 1];
    if (lastReflection.qualityScore < 0.3 && lastReflection.evaluation === "error") {
      issues.push("Previous reflection also detected error — may be systemic");
      qualityScore *= 0.8;
    }
  }
  
  // Determine evaluation
  let evaluation: ReflectionEvaluation;
  if (qualityScore >= QUALITY_THRESHOLD_SATISFACTORY) {
    evaluation = "satisfactory";
  } else if (qualityScore >= QUALITY_THRESHOLD_PARTIAL) {
    evaluation = "partial";
  } else if (step.error || qualityScore < 0.1) {
    evaluation = "error";
  } else {
    evaluation = "insufficient";
  }
  
  // Determine action
  let action: ReflectionAction;
  let suggestedFix = "";
  
  if (evaluation === "satisfactory") {
    action = "continue";
    suggestedFix = "No fix needed — result is acceptable";
  } else if (evaluation === "partial") {
    if (iteration >= MAX_REFLECTION_ITERATIONS) {
      action = "continue"; // Accept partial results after max iterations
      suggestedFix = "Max iterations reached — accepting partial result";
    } else {
      action = "continue";
      suggestedFix = "Result is partial but acceptable — proceeding";
    }
  } else if (evaluation === "error") {
    if (iteration >= MAX_REFLECTION_ITERATIONS) {
      action = "escalate";
      suggestedFix = "Max iterations reached with errors — needs human intervention";
    } else if (previousReflections.length > 1 && previousReflections[previousReflections.length - 1].evaluation === "error") {
      action = "alternative";
      suggestedFix = "Same error repeated — try alternative approach";
    } else {
      action = "retry";
      suggestedFix = "Error detected — retry with same approach";
    }
  } else {
    // insufficient
    if (iteration >= MAX_REFLECTION_ITERATIONS) {
      action = "continue";
      suggestedFix = "Max iterations reached — accepting insufficient result";
    } else if (iteration >= 1) {
      action = "alternative";
      suggestedFix = "Previous attempt was insufficient — try alternative approach";
    } else {
      action = "retry";
      suggestedFix = "Result is insufficient — retry with more detail";
    }
  }
  
  // Clamp quality score
  qualityScore = Math.max(0, Math.min(1, qualityScore));
  
  return {
    stepId: step.stepId,
    iteration,
    evaluation,
    qualityScore,
    issues,
    suggestedFix,
    action,
    timestamp: Date.now(),
  };
}

/** Evaluate output quality (0-1) */
function evaluateQuality(step: AgentStepResult, expectedOutput: string): number {
  if (!step.output) return 0;
  
  let score = 1.0;
  const output = step.output.trim();
  
  // Length check — prefer outputs that are reasonable length
  const expectedLen = expectedOutput.length;
  const actualLen = output.length;
  
  if (actualLen < 5) {
    score *= 0.1; // Almost empty
  } else if (actualLen < 20) {
    score *= 0.5; // Very short
  } else if (actualLen > 10000) {
    score *= 0.8; // Extremely long
  }
  
  // Check if output seems to address the expected topic
  const expectedWords = expectedOutput.toLowerCase().split(/\s+/).filter((w) => w.length > 3);
  const outputLower = output.toLowerCase();
  if (expectedWords.length > 0) {
    const matchCount = expectedWords.filter((w) => outputLower.includes(w)).length;
    const relevance = matchCount / expectedWords.length;
    score *= 0.5 + relevance * 0.5; // Relevance factor
  }
  
  // Check for structured content (markdown, code blocks, lists)
  const hasStructure = /[#*_`>\-]/.test(output) || /\n{2,}/.test(output);
  if (hasStructure) score *= 1.1; // Bonus for structured output
  
  return Math.min(1, score);
}

/** Get reflection summary statistics */
export function getReflectionStats(reflections: ReflectionRecord[]): {
  totalReflections: number;
  averageQuality: number;
  satisfactoryCount: number;
  partialCount: number;
  insufficientCount: number;
  errorCount: number;
  continueActions: number;
  retryActions: number;
  alternativeActions: number;
} {
  if (reflections.length === 0) {
    return {
      totalReflections: 0,
      averageQuality: 0,
      satisfactoryCount: 0,
      partialCount: 0,
      insufficientCount: 0,
      errorCount: 0,
      continueActions: 0,
      retryActions: 0,
      alternativeActions: 0,
    };
  }
  
  return {
    totalReflections: reflections.length,
    averageQuality: Math.round((reflections.reduce((sum, r) => sum + r.qualityScore, 0) / reflections.length) * 100) / 100,
    satisfactoryCount: reflections.filter((r) => r.evaluation === "satisfactory").length,
    partialCount: reflections.filter((r) => r.evaluation === "partial").length,
    insufficientCount: reflections.filter((r) => r.evaluation === "insufficient").length,
    errorCount: reflections.filter((r) => r.evaluation === "error").length,
    continueActions: reflections.filter((r) => r.action === "continue").length,
    retryActions: reflections.filter((r) => r.action === "retry").length,
    alternativeActions: reflections.filter((r) => r.action === "alternative").length,
  };
}
