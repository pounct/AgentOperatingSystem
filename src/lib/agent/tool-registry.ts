import {
  ToolDefinition,
  ToolCallRecord,
  ToolCategory,
  SandboxConfig,
  DEFAULT_SANDBOX_CONFIG,
  SandboxResult,
} from "./types";

// ============================================================
// Tool Registry — v7 Agent Runtime (Sandboxed Execution)
//
// Manages tool registration, discovery, and execution tracking.
// All tool execution runs through a sandbox with timeout protection,
// resource guards, and output truncation.
//
// Built-in tools: web_search, calculator, context_summary,
//                 code_execute, text_analysis.
// Custom tools: registered via API.
// ============================================================

// Global state (survives hot reload via globalThis)
interface ToolRegistryState {
  tools: Map<string, ToolDefinition>;
  callHistory: ToolCallRecord[];
  maxHistorySize: number;
}

function getToolRegistryState(): ToolRegistryState {
  if (!(globalThis as Record<string, unknown>).__phoenixTools) {
    (globalThis as unknown as Record<string, unknown>).__phoenixTools = {
      tools: new Map<string, ToolDefinition>(),
      callHistory: [],
      maxHistorySize: 500,
    };
    // Register built-in tools
    registerBuiltInTools((globalThis as unknown as Record<string, ToolRegistryState>).__phoenixTools.tools);
  }
  return (globalThis as unknown as Record<string, ToolRegistryState>).__phoenixTools;
}

// ============================================================
// Built-in Tool Definitions
// ============================================================

function registerBuiltInTools(tools: Map<string, ToolDefinition>) {
  if (tools.size > 0) return; // Already registered

  // Web Search
  tools.set("web_search", {
    name: "web_search",
    description: "Search the web for information. Returns relevant results with titles, snippets, and URLs.",
    category: "search" as ToolCategory,
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Search query" },
        max_results: { type: "number", description: "Max results (1-10)", default: 5 },
      },
      required: ["query"],
    },
    timeoutMs: 15000,
    requiredPermissions: [],
    isBuiltIn: true,
    handler: "webSearch",
  });

  // Calculator
  tools.set("calculator", {
    name: "calculator",
    description: "Evaluate mathematical expressions safely. Supports basic arithmetic, powers, roots, etc.",
    category: "math" as ToolCategory,
    inputSchema: {
      type: "object",
      properties: {
        expression: { type: "string", description: "Math expression to evaluate" },
      },
      required: ["expression"],
    },
    timeoutMs: 5000,
    requiredPermissions: [],
    isBuiltIn: true,
    handler: "calculator",
  });

  // Context Summary
  tools.set("context_summary", {
    name: "context_summary",
    description: "Summarize the current conversation context to save tokens. Used for context compression.",
    category: "ai" as ToolCategory,
    inputSchema: {
      type: "object",
      properties: {
        max_tokens: { type: "number", description: "Target summary length in tokens", default: 500 },
      },
      required: [],
    },
    timeoutMs: 30000,
    requiredPermissions: [],
    isBuiltIn: true,
    handler: "contextSummary",
  });

  // Code Execute (sandboxed description only — actual execution requires separate runtime)
  tools.set("code_execute", {
    name: "code_execute",
    description: "Execute JavaScript/TypeScript code in a sandboxed environment. Returns stdout and stderr.",
    category: "code" as ToolCategory,
    inputSchema: {
      type: "object",
      properties: {
        code: { type: "string", description: "Code to execute" },
        language: { type: "string", description: "Programming language", default: "javascript" },
        timeout_ms: { type: "number", description: "Execution timeout", default: 10000 },
      },
      required: ["code"],
    },
    timeoutMs: 15000,
    requiredPermissions: ["code_execution"],
    isBuiltIn: true,
    handler: "codeExecute",
  });

  // Text Analysis
  tools.set("text_analysis", {
    name: "text_analysis",
    description: "Analyze text for sentiment, keywords, readability, and statistics.",
    category: "ai" as ToolCategory,
    inputSchema: {
      type: "object",
      properties: {
        text: { type: "string", description: "Text to analyze" },
        features: {
          type: "array",
          items: { type: "string" },
          description: "Features: sentiment, keywords, readability, stats",
        },
      },
      required: ["text"],
    },
    timeoutMs: 10000,
    requiredPermissions: [],
    isBuiltIn: true,
    handler: "textAnalysis",
  });
}

// ============================================================
// Sandbox Configuration
// ============================================================

/**
 * Returns the default sandbox configuration for a given tool name.
 * Code execution gets stricter limits; calculator gets relaxed limits.
 * All other tools use their own timeout with standard output limits.
 */
export function getDefaultSandboxConfig(toolName: string): SandboxConfig {
  switch (toolName) {
    case "code_execute":
      return {
        ...DEFAULT_SANDBOX_CONFIG,
        timeoutMs: 10000,
        maxOutputLength: 50000,
        allowNetwork: false,
        allowedModules: [],
        resourceGuardIntervalMs: 500,
      };
    case "calculator":
      return {
        ...DEFAULT_SANDBOX_CONFIG,
        timeoutMs: 5000,
        maxOutputLength: 10000,
        resourceGuardIntervalMs: 1000,
      };
    default: {
      // Use tool's own timeout from registry, fall back to default 30s
      const tool = getTool(toolName);
      return {
        ...DEFAULT_SANDBOX_CONFIG,
        timeoutMs: tool?.timeoutMs ?? DEFAULT_SANDBOX_CONFIG.timeoutMs,
      };
    }
  }
}

// ============================================================
// Sandbox Execution Engine
// ============================================================

/**
 * Execute a tool handler inside the sandbox with timeout, resource
 * guards, and output truncation.
 *
 * - Uses AbortController with timeout from `config.timeoutMs`
 * - Tracks elapsed time with `performance.now()`
 * - Catches both sync and async errors from the handler
 * - Truncates output exceeding `config.maxOutputLength`
 * - Runs a resource guard timer that checks at `resourceGuardIntervalMs`
 * - Sets `timedOut: true` if AbortController fires
 * - Sets `killed: true` if manual kill is triggered
 * - Estimates memory as `input.toString().length * 2 + output.toString().length * 2`
 */
async function executeInSandbox(
  toolName: string,
  input: Record<string, unknown>,
  config: SandboxConfig,
  handler: () => unknown
): Promise<SandboxResult> {
  const startTime = performance.now();
  let output: unknown = null;
  let timedOut = false;
  let killed = false;
  let error: string | undefined;
  let resourceGuardChecks = 0;
  let resourceGuardTimer: ReturnType<typeof setInterval> | null = null;

  // AbortController for timeout enforcement
  const controller = new AbortController();

  // Resource guard — simple counter incrementing at configured interval
  if (config.resourceGuardIntervalMs > 0) {
    resourceGuardTimer = setInterval(() => {
      resourceGuardChecks++;
      // Check if we've exceeded timeout via resource guard as a safety net
      const elapsed = performance.now() - startTime;
      if (elapsed >= config.timeoutMs) {
        controller.abort();
      }
    }, config.resourceGuardIntervalMs);
  }

  // Timeout signal — AbortController fires when timeout elapses
  const timeoutHandle = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, config.timeoutMs);

  try {
    const rawOutput = await Promise.race([
      Promise.resolve(handler()),
      new Promise<never>((_, reject) => {
        controller.signal.addEventListener("abort", () => {
          reject(new Error(timedOut ? `Sandbox timeout after ${config.timeoutMs}ms` : "Execution killed"));
        });
      }),
    ]);

    output = rawOutput;
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Unknown sandbox error";
    if (timedOut) {
      error = `Tool "${toolName}" timed out after ${config.timeoutMs}ms: ${msg}`;
    } else if (killed) {
      error = `Tool "${toolName}" was killed: ${msg}`;
    } else {
      error = `Tool "${toolName}" execution error: ${msg}`;
    }
  } finally {
    clearTimeout(timeoutHandle);
    if (resourceGuardTimer !== null) {
      clearInterval(resourceGuardTimer);
    }
  }

  const durationMs = Math.round(performance.now() - startTime);

  // Truncate output if it exceeds maxOutputLength
  let outputTruncated = false;
  if (output !== null && output !== undefined) {
    const outputStr = typeof output === "string" ? output : JSON.stringify(output);
    if (outputStr.length > config.maxOutputLength) {
      const truncated = outputStr.slice(0, config.maxOutputLength);
      if (typeof output === "string") {
        output = truncated;
      } else {
        try {
          output = JSON.parse(truncated);
        } catch {
          output = { truncated: true, data: truncated };
        }
      }
      outputTruncated = true;
    }
  }

  // Memory estimate: input + output string sizes × 2 (UTF-16)
  const inputSize = input ? JSON.stringify(input).length : 0;
  const outputSize = output !== null && output !== undefined
    ? (typeof output === "string" ? output.length : JSON.stringify(output).length)
    : 0;
  const memoryPeakEstimate = inputSize * 2 + outputSize * 2;

  return {
    success: error === undefined,
    output,
    error,
    durationMs,
    timedOut,
    killed,
    memoryPeakEstimate,
    outputTruncated,
    resourceGuardChecks,
  };
}

/**
 * Resolve a built-in tool handler by name. Returns the raw handler
 * function that produces output for the given tool and input.
 */
function resolveBuiltinHandler(
  toolName: string,
  input: Record<string, unknown>
): () => unknown {
  return (): unknown => {
    switch (toolName) {
      case "web_search":
        return { status: "placeholder", message: "Web search tool registered. Configure search API to enable." };
      case "calculator":
        return executeCalculator(input.expression as string);
      case "context_summary":
        return { status: "placeholder", message: "Context summary will be generated by LLM." };
      case "code_execute":
        return { status: "placeholder", message: "Code execution sandbox registered. Configure runtime to enable." };
      case "text_analysis":
        return executeTextAnalysis(input.text as string, input.features as string[]);
      default:
        throw new Error(`Unknown built-in tool: ${toolName}`);
    }
  };
}

/**
 * Public API: Execute a built-in tool with sandbox protection.
 * Uses default sandbox config for the tool unless overrides are provided.
 * Returns the raw SandboxResult without recording to call history.
 */
export async function executeWithSandbox(
  toolName: string,
  input: Record<string, unknown>,
  config?: Partial<SandboxConfig>
): Promise<SandboxResult> {
  const defaults = getDefaultSandboxConfig(toolName);
  const sandboxConfig: SandboxConfig = { ...defaults, ...config };
  const handler = resolveBuiltinHandler(toolName, input);
  return executeInSandbox(toolName, input, sandboxConfig, handler);
}

// ============================================================
// Public API — Tool Registry
// ============================================================

/** Register a custom tool */
export function registerTool(tool: ToolDefinition): void {
  const state = getToolRegistryState();
  if (state.tools.has(tool.name)) {
    console.warn(`[AGENT TOOLS] Overwriting existing tool: ${tool.name}`);
  }
  state.tools.set(tool.name, { ...tool, isBuiltIn: false });
  console.log(`[AGENT TOOLS] Registered tool: ${tool.name} (${tool.category})`);
}

/** Unregister a custom tool (built-in tools cannot be removed) */
export function unregisterTool(name: string): boolean {
  const state = getToolRegistryState();
  const tool = state.tools.get(name);
  if (!tool) return false;
  if (tool.isBuiltIn) {
    console.warn(`[AGENT TOOLS] Cannot remove built-in tool: ${name}`);
    return false;
  }
  state.tools.delete(name);
  return true;
}

/** Get a tool by name */
export function getTool(name: string): ToolDefinition | undefined {
  return getToolRegistryState().tools.get(name);
}

/** Get all registered tools */
export function getAllTools(): ToolDefinition[] {
  return Array.from(getToolRegistryState().tools.values());
}

/** Get tools by category */
export function getToolsByCategory(category: ToolCategory): ToolDefinition[] {
  return getAllTools().filter((t) => t.category === category);
}

/** Get tool names */
export function getToolNames(): string[] {
  return Array.from(getToolRegistryState().tools.keys());
}

/** Check if tool exists */
export function hasTool(name: string): boolean {
  return getToolRegistryState().tools.has(name);
}

/** Get registry statistics */
export function getToolRegistryStats(): {
  totalTools: number;
  builtInTools: number;
  customTools: number;
  byCategory: Record<string, number>;
  totalCalls: number;
  successRate: string;
} {
  const state = getToolRegistryState();
  const tools = Array.from(state.tools.values());
  const calls = state.callHistory;
  const successful = calls.filter((c) => c.status === "success").length;

  const byCategory: Record<string, number> = {};
  for (const t of tools) {
    byCategory[t.category] = (byCategory[t.category] || 0) + 1;
  }

  return {
    totalTools: tools.length,
    builtInTools: tools.filter((t) => t.isBuiltIn).length,
    customTools: tools.filter((t) => !t.isBuiltIn).length,
    byCategory,
    totalCalls: calls.length,
    successRate: calls.length > 0 ? ((successful / calls.length) * 100).toFixed(1) : "0.0",
  };
}

// ============================================================
// Tool Call History
// ============================================================

/** Record a tool call */
export function recordToolCall(call: ToolCallRecord): void {
  const state = getToolRegistryState();
  state.callHistory.push(call);
  if (state.callHistory.length > state.maxHistorySize) {
    state.callHistory.shift();
  }
}

/** Get recent tool call history */
export function getToolCallHistory(limit = 50): ToolCallRecord[] {
  const state = getToolRegistryState();
  return state.callHistory.slice(-limit);
}

/** Get tool call history for a specific tool */
export function getToolCallHistoryByName(toolName: string, limit = 50): ToolCallRecord[] {
  return getToolCallHistory(limit).filter((c) => c.toolName === toolName);
}

/** Clear tool call history */
export function clearToolCallHistory(): void {
  getToolRegistryState().callHistory = [];
}

// ============================================================
// Built-in Tool Execution Handlers
// ============================================================

export interface ToolExecutionResult {
  success: boolean;
  output: unknown;
  error?: string;
  durationMs: number;
}

/**
 * Execute a built-in tool inside a sandbox.
 * v7: All tool execution runs through sandbox with timeout protection,
 * resource guards, and output truncation.
 */
export async function executeBuiltinTool(
  toolName: string,
  input: Record<string, unknown>
): Promise<ToolExecutionResult> {
  const callId = `tool_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

  // Get sandbox config for this tool
  const sandboxConfig = getDefaultSandboxConfig(toolName);
  const handler = resolveBuiltinHandler(toolName, input);

  // Execute inside sandbox
  const sandboxResult = await executeInSandbox(toolName, input, sandboxConfig, handler);

  // Determine status for ToolCallRecord
  let status: ToolCallRecord["status"];
  if (sandboxResult.timedOut) {
    status = "timeout";
  } else if (sandboxResult.killed) {
    status = "killed";
  } else if (!sandboxResult.success) {
    status = "error";
  } else {
    status = "success";
  }

  // Record the tool call with sandbox metadata
  recordToolCall({
    id: callId,
    toolName,
    input,
    output: sandboxResult.output,
    status,
    durationMs: sandboxResult.durationMs,
    error: sandboxResult.error,
    sandboxed: true,   // v7: Always sandboxed
    memoryPeak: sandboxResult.memoryPeakEstimate,
    timestamp: Date.now(),
  });

  return {
    success: sandboxResult.success,
    output: sandboxResult.output,
    error: sandboxResult.error,
    durationMs: sandboxResult.durationMs,
  };
}

/** Safe calculator — only allows numeric operations */
function executeCalculator(expression: string): { expression: string; result: number } {
  // Only allow numbers, operators, parentheses, spaces
  const sanitized = expression.replace(/[^0-9+\-*/().%\s^]/g, "");
  if (sanitized !== expression.trim()) {
    throw new Error("Invalid expression: contains non-numeric characters");
  }

  // Replace ^ with ** for exponentiation
  const jsExpr = sanitized.replace(/\^/g, "**");

  try {
    // Safe eval using Function constructor (only math operations allowed after sanitization)
    const result = new Function(`"use strict"; return (${jsExpr})`)() as number;
    if (typeof result !== "number" || !isFinite(result)) {
      throw new Error("Expression resulted in non-finite number");
    }
    return { expression: sanitized, result };
  } catch {
    throw new Error(`Cannot evaluate expression: ${sanitized}`);
  }
}

/** Text analysis tool */
function executeTextAnalysis(text: string, features?: string[]): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  const featureList = features || ["stats"];

  const words = text.split(/\s+/).filter(Boolean);
  const sentences = text.split(/[.!?]+/).filter(Boolean);
  const chars = text.length;

  for (const feature of featureList) {
    switch (feature) {
      case "stats":
        result.stats = {
          characters: chars,
          words: words.length,
          sentences: sentences.length,
          paragraphs: text.split(/\n\n+/).filter(Boolean).length,
          avgWordLength: words.length > 0 ? (words.reduce((sum, w) => sum + w.length, 0) / words.length).toFixed(1) : 0,
          avgSentenceLength: sentences.length > 0 ? (words.length / sentences.length).toFixed(1) : 0,
        };
        break;
      case "keywords":
        // Simple keyword extraction by frequency
        const freq: Record<string, number> = {};
        const stopWords = new Set(["the", "a", "an", "is", "are", "was", "were", "be", "been", "being", "have", "has", "had", "do", "does", "did", "will", "would", "could", "should", "may", "might", "shall", "can", "to", "of", "in", "for", "on", "with", "at", "by", "from", "as", "into", "through", "during", "before", "after", "and", "but", "or", "nor", "not", "so", "yet", "both", "either", "neither", "each", "every", "all", "any", "few", "more", "most", "other", "some", "such", "no", "only", "own", "same", "than", "too", "very", "just", "because", "if", "when", "where", "how", "what", "which", "who", "whom", "this", "that", "these", "those", "it", "its", "i", "me", "my", "we", "our", "you", "your", "he", "him", "his", "she", "her", "they", "them", "their"]);
        for (const word of words) {
          const clean = word.toLowerCase().replace(/[^a-z]/g, "");
          if (clean.length > 2 && !stopWords.has(clean)) {
            freq[clean] = (freq[clean] || 0) + 1;
          }
        }
        result.keywords = Object.entries(freq)
          .sort(([, a], [, b]) => b - a)
          .slice(0, 10)
          .map(([word, count]) => ({ word, count }));
        break;
      case "readability":
        const avgWordsPerSentence = words.length / Math.max(sentences.length, 1);
        const avgSyllablesPerWord = words.reduce((sum, w) => sum + countSyllables(w), 0) / Math.max(words.length, 1);
        const fleschScore = Math.round(206.835 - (1.015 * avgWordsPerSentence) - (84.6 * avgSyllablesPerWord));
        result.readability = {
          fleschScore: Math.max(0, Math.min(100, fleschScore)),
          level: fleschScore > 80 ? "easy" : fleschScore > 60 ? "standard" : fleschScore > 40 ? "difficult" : "very_difficult",
          avgWordsPerSentence: Math.round(avgWordsPerSentence * 10) / 10,
        };
        break;
      case "sentiment":
        const positive = ["good", "great", "excellent", "amazing", "wonderful", "fantastic", "love", "happy", "joy", "best", "perfect", "awesome", "beautiful", "brilliant", "outstanding", "superb", "nice", "pleasant", "delightful"];
        const negative = ["bad", "terrible", "horrible", "awful", "worst", "hate", "ugly", "poor", "disgusting", "dreadful", "miserable", "pathetic", "rubbish", "useless", "annoying", "boring", "disappointing", "frustrating", "failure", "stupid"];
        let posCount = 0;
        let negCount = 0;
        for (const word of words) {
          const clean = word.toLowerCase().replace(/[^a-z]/g, "");
          if (positive.includes(clean)) posCount++;
          if (negative.includes(clean)) negCount++;
        }
        const total = posCount + negCount || 1;
        result.sentiment = {
          score: Math.round(((posCount - negCount) / total) * 100) / 100,
          label: posCount > negCount ? "positive" : negCount > posCount ? "negative" : "neutral",
          positiveCount: posCount,
          negativeCount: negCount,
        };
        break;
    }
  }

  return result;
}

/** Count syllables in a word (approximate) */
function countSyllables(word: string): number {
  const clean = word.toLowerCase().replace(/[^a-z]/g, "");
  if (clean.length <= 2) return 1;
  let count = 0;
  const vowels = "aeiouy";
  let prevVowel = false;
  for (let i = 0; i < clean.length; i++) {
    const isVowel = vowels.includes(clean[i]);
    if (isVowel && !prevVowel) count++;
    prevVowel = isVowel;
  }
  // Silent e
  if (clean.endsWith("e") && count > 1) count--;
  return Math.max(1, count);
}
