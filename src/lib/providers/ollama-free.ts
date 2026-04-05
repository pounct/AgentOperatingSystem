/**
 * Phoenix Provider Adapter — OllamaFreeAPI v2
 *
 * Abstracts the OllamaFreeAPI provider behind a unified interface.
 * Handles: circuit breaker, scoring, health caching, model routing, retry with fallback.
 *
 * Architecture:
 *   Gateway = providers abstraction only
 *   Phoenix = orchestration brain
 *
 * v2 Additions:
 *   - Health cache (30s TTL) — avoids ping on every request
 *   - Model router — task-based routing to optimal model
 *   - Retry with fallback chain — automatic failover across providers
 *   - Per-provider timeout configuration
 *   - Request metrics tracking
 */

import type { ProviderEndpoint, ProviderModel, TaskType } from "./types";

// ============================================================
// Constants
// ============================================================

export const CIRCUIT_BREAKER_THRESHOLD = 3;
export const CIRCUIT_BREAKER_RESET_MS = 30000;
export const HEALTH_CHECK_TIMEOUT_MS = 4000;
export const REQUEST_TIMEOUT_MS = 60000;
export const HEALTH_CACHE_TTL_MS = 30000; // 30s TTL for health cache
export const MAX_RETRY_ATTEMPTS = 3; // Max providers to try before failing

// ============================================================
// Provider Endpoints — mutable module-level state (server-only)
// ============================================================

export const providerEndpoints: ProviderEndpoint[] = [
  {
    id: "vercel-free",
    name: "Vercel Free",
    url: "https://ollama-free-api.vercel.app",
    circuitState: "closed",
    failureCount: 0,
    lastFailureAt: 0,
    successCount: 0,
    avgLatencyMs: 0,
    score: 100,
    timeoutMs: 30000, // Vercel: 30s timeout (edge, usually fast)
  },
  {
    id: "fly-2",
    name: "Fly.io #2",
    url: "https://ollamafreeapi-2.fly.dev",
    circuitState: "closed",
    failureCount: 0,
    lastFailureAt: 0,
    successCount: 0,
    avgLatencyMs: 0,
    score: 90,
    timeoutMs: 60000, // Fly.io: 60s timeout (cold starts possible)
  },
  {
    id: "fly-1",
    name: "Fly.io #1",
    url: "https://ollamafreeapi.fly.dev",
    circuitState: "closed",
    failureCount: 0,
    lastFailureAt: 0,
    successCount: 0,
    avgLatencyMs: 0,
    score: 80,
    timeoutMs: 60000, // Fly.io: 60s timeout (cold starts possible)
  },
];

// ============================================================
// Model Registry — 14 free models
// ============================================================

export const AVAILABLE_MODELS: Record<string, ProviderModel> = {
  "llama3.2:3b": {
    id: "llama3.2:3b",
    name: "LLaMA 3.2 3B",
    family: "llama",
    size: "3B",
    capabilities: ["chat", "code", "fast", "json"],
    specialty: "fast",
    pricing: { input: 0, output: 0 },
    providerId: "ollama-free",
  },
  "llama3.2:1b": {
    id: "llama3.2:1b",
    name: "LLaMA 3.2 1B",
    family: "llama",
    size: "1B",
    capabilities: ["chat", "fast", "json"],
    specialty: "fast",
    pricing: { input: 0, output: 0 },
    providerId: "ollama-free",
  },
  "deepseek-r1:latest": {
    id: "deepseek-r1:latest",
    name: "DeepSeek R1",
    family: "qwen",
    size: "7B",
    capabilities: ["reasoning", "chat", "code"],
    specialty: "reasoning",
    pricing: { input: 0, output: 0 },
    providerId: "ollama-free",
  },
  "deepseek-r1:8b": {
    id: "deepseek-r1:8b",
    name: "DeepSeek R1 8B",
    family: "qwen",
    size: "8B",
    capabilities: ["reasoning", "chat", "code"],
    specialty: "reasoning",
    pricing: { input: 0, output: 0 },
    providerId: "ollama-free",
  },
  "gpt-oss:20b": {
    id: "gpt-oss:20b",
    name: "GPT-OSS 20B",
    family: "gemma",
    size: "20B",
    capabilities: ["chat", "code", "reasoning"],
    specialty: "reasoning",
    pricing: { input: 0, output: 0 },
    providerId: "ollama-free",
  },
  "mistral:latest": {
    id: "mistral:latest",
    name: "Mistral Latest",
    family: "mistral",
    size: "7B",
    capabilities: ["chat", "code", "fast"],
    specialty: "balanced",
    pricing: { input: 0, output: 0 },
    providerId: "ollama-free",
  },
  "mistral:7b": {
    id: "mistral:7b",
    name: "Mistral 7B",
    family: "mistral",
    size: "7B",
    capabilities: ["chat", "code", "fast"],
    specialty: "balanced",
    pricing: { input: 0, output: 0 },
    providerId: "ollama-free",
  },
  "mistral-nemo:custom": {
    id: "mistral-nemo:custom",
    name: "Mistral Nemo 12B",
    family: "mistral",
    size: "12.2B",
    capabilities: ["chat", "code", "reasoning"],
    specialty: "balanced",
    pricing: { input: 0, output: 0 },
    providerId: "ollama-free",
  },
  "gemma2:9b": {
    id: "gemma2:9b",
    name: "Gemma 2 9B",
    family: "gemma",
    size: "9B",
    capabilities: ["chat", "code"],
    specialty: "balanced",
    pricing: { input: 0, output: 0 },
    providerId: "ollama-free",
  },
  "qwen2.5:14b": {
    id: "qwen2.5:14b",
    name: "Qwen 2.5 14B",
    family: "qwen",
    size: "14B",
    capabilities: ["chat", "code", "reasoning", "multilingual"],
    specialty: "reasoning",
    pricing: { input: 0, output: 0 },
    providerId: "ollama-free",
  },
  "smollm2:135m": {
    id: "smollm2:135m",
    name: "SmolLM2 135M",
    family: "smollm",
    size: "135M",
    capabilities: ["chat", "fast"],
    specialty: "fast",
    pricing: { input: 0, output: 0 },
    providerId: "ollama-free",
  },
  "bakllava:latest": {
    id: "bakllava:latest",
    name: "BakLLaVA",
    family: "llava",
    size: "7B",
    capabilities: ["vision", "chat"],
    specialty: "vision",
    pricing: { input: 0, output: 0 },
    providerId: "ollama-free",
  },
  "phi4:latest": {
    id: "phi4:latest",
    name: "Phi-4",
    family: "phi",
    size: "14B",
    capabilities: ["reasoning", "code", "chat"],
    specialty: "code",
    pricing: { input: 0, output: 0 },
    providerId: "ollama-free",
  },
  "llama3.1:8b": {
    id: "llama3.1:8b",
    name: "LLaMA 3.1 8B",
    family: "llama",
    size: "8B",
    capabilities: ["chat", "code", "tools", "json"],
    specialty: "code",
    pricing: { input: 0, output: 0 },
    providerId: "ollama-free",
  },
};

// ============================================================
// Gateway start time
// ============================================================

export const gatewayStartTime = Date.now();

// ============================================================
// Health Cache — avoids pinging providers on every request
// ============================================================

interface HealthCacheEntry {
  alive: boolean;
  latencyMs: number;
  probedAt: number;
  error?: string;
}

const healthCache: Map<string, HealthCacheEntry> = new Map();

export function getHealthCacheEntry(providerId: string): HealthCacheEntry | null {
  const cached = healthCache.get(providerId);
  if (!cached) return null;
  if (Date.now() - cached.probedAt > HEALTH_CACHE_TTL_MS) {
    healthCache.delete(providerId);
    return null;
  }
  return cached;
}

export function setHealthCacheEntry(
  providerId: string,
  alive: boolean,
  latencyMs: number,
  error?: string
) {
  healthCache.set(providerId, { alive, latencyMs, probedAt: Date.now(), error });
}

export function getHealthCacheStats() {
  return {
    size: healthCache.size,
    ttlMs: HEALTH_CACHE_TTL_MS,
    entries: Array.from(healthCache.entries()).map(([id, entry]) => ({
      providerId: id,
      alive: entry.alive,
      latencyMs: entry.latencyMs,
      ageMs: Date.now() - entry.probedAt,
      stale: Date.now() - entry.probedAt > HEALTH_CACHE_TTL_MS,
    })),
  };
}

export function invalidateHealthCache() {
  healthCache.clear();
}

// ============================================================
// Circuit Breaker Logic
// ============================================================

function updateProviderScore(p: ProviderEndpoint) {
  const latencyPenalty = Math.min(p.avgLatencyMs / 100, 30);
  const failurePenalty = p.failureCount * 20;
  const successBonus = p.successCount * 5;
  p.score = Math.max(0, 100 - failurePenalty + successBonus - latencyPenalty);

  if (p.circuitState === "open") {
    if (Date.now() - p.lastFailureAt > CIRCUIT_BREAKER_RESET_MS) {
      p.circuitState = "half_open";
    }
  }

  if (p.failureCount >= CIRCUIT_BREAKER_THRESHOLD && p.circuitState !== "open") {
    p.circuitState = "open";
    p.lastFailureAt = Date.now();
    console.warn(`[CIRCUIT] ${p.name} → OPEN (failures: ${p.failureCount})`);
  }
}

export function recordSuccess(p: ProviderEndpoint, latencyMs: number) {
  p.successCount++;
  p.failureCount = 0;
  p.avgLatencyMs =
    p.avgLatencyMs === 0
      ? latencyMs
      : p.avgLatencyMs * 0.7 + latencyMs * 0.3;
  if (p.circuitState === "half_open") {
    p.circuitState = "closed";
    console.log(`[CIRCUIT] ${p.name} → CLOSED (recovered)`);
  }
  updateProviderScore(p);
}

export function recordFailure(p: ProviderEndpoint) {
  p.failureCount++;
  updateProviderScore(p);
}

/**
 * Find best available provider (scored, circuit-breaker-aware)
 */
export function findBestProvider(): ProviderEndpoint | null {
  const available = providerEndpoints.filter((p) => p.circuitState !== "open");
  if (available.length === 0) {
    const halfOpen = providerEndpoints.filter((p) => p.circuitState === "half_open");
    if (halfOpen.length > 0) return halfOpen[0];
    return null;
  }
  available.sort((a, b) => b.score - a.score);
  return available[0];
}

/**
 * Get ordered fallback chain (scored, excluding open circuits)
 * Used by retry logic to iterate through providers
 */
export function getFallbackChain(): ProviderEndpoint[] {
  return providerEndpoints
    .filter((p) => p.circuitState !== "open")
    .sort((a, b) => b.score - a.score);
}

// ============================================================
// Provider Health Prober (with caching)
// ============================================================

export async function probeProvider(p: ProviderEndpoint): Promise<boolean> {
  // Check cache first
  const cached = getHealthCacheEntry(p.id);
  if (cached !== null) {
    console.log(`[PROBE] ${p.name} → cache hit (alive: ${cached.alive}, age: ${Date.now() - cached.probedAt}ms)`);
    return cached.alive;
  }

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), HEALTH_CHECK_TIMEOUT_MS);
    const start = Date.now();
    const res = await fetch(`${p.url}/api/tags`, { signal: controller.signal });
    clearTimeout(timeout);
    const latency = Date.now() - start;

    if (res.ok) {
      recordSuccess(p, latency);
      setHealthCacheEntry(p.id, true, latency);
      console.log(`[PROBE] ${p.name} → ALIVE (${latency}ms)`);
      return true;
    }
    recordFailure(p);
    setHealthCacheEntry(p.id, false, 0, `HTTP ${res.status}`);
    console.log(`[PROBE] ${p.name} → DEAD (HTTP ${res.status})`);
    return false;
  } catch (err) {
    recordFailure(p);
    const errMsg = err instanceof Error ? err.message : "Unknown error";
    setHealthCacheEntry(p.id, false, 0, errMsg);
    console.log(`[PROBE] ${p.name} → DEAD (${errMsg})`);
    return false;
  }
}

export async function probeAllProviders() {
  const results = await Promise.allSettled(
    providerEndpoints.map((p) => probeProvider(p))
  );
  const alive = results.filter((r) => r.status === "fulfilled" && r.value).length;
  console.log(`[PROBE] ${alive}/${providerEndpoints.length} providers alive`);
  return { alive, total: providerEndpoints.length };
}

// ============================================================
// Model Router — Task-based intelligent routing
// ============================================================

/**
 * Task types for intelligent model routing.
 * Routes user intent to the optimal model automatically.
 */
export type ModelRoutingTask =
  | "reasoning"      // Complex logic, math, analysis
  | "code"           // Programming, debugging
  | "vision"         // Image understanding
  | "chat"           // General conversation
  | "fast"           // Quick responses, simple queries
  | "creative";      // Writing, brainstorming

// Task → specialty mapping with fallback chain
const TASK_MODEL_MAP: Record<ModelRoutingTask, string[]> = {
  reasoning: ["deepseek-r1:latest", "gpt-oss:20b", "qwen2.5:14b", "mistral-nemo:custom", "phi4:latest"],
  code:      ["phi4:latest", "llama3.1:8b", "deepseek-r1:8b", "qwen2.5:14b", "llama3.2:3b"],
  vision:    ["bakllava:latest"],
  chat:      ["mistral:latest", "llama3.2:3b", "gemma2:9b", "qwen2.5:14b"],
  fast:      ["smollm2:135m", "llama3.2:1b", "llama3.2:3b"],
  creative:  ["mistral-nemo:custom", "qwen2.5:14b", "mistral:latest", "llama3.2:3b"],
};

/**
 * Select the best model for a given task type.
 * Falls back through the task-specific model list, then to a general model.
 */
export function selectModelForTask(task: ModelRoutingTask): string {
  const candidates = TASK_MODEL_MAP[task];
  for (const modelId of candidates) {
    if (AVAILABLE_MODELS[modelId]) {
      return modelId;
    }
  }
  // Ultimate fallback
  return "llama3.2:3b";
}

/**
 * Auto-detect task type from a prompt using keyword matching.
 * This enables "smart routing" where the user doesn't need to specify the model.
 */
export function detectTaskFromPrompt(prompt: string): ModelRoutingTask {
  const lower = prompt.toLowerCase();
  const len = prompt.length;

  // Vision task
  if (lower.includes("image") && (lower.includes("describe") || lower.includes("what") || lower.includes("analyze"))) {
    return "vision";
  }
  if (lower.includes("voir") || lower.includes("image")) {
    return "vision";
  }

  // Code task
  if (/\b(code|function|class|debug|bug|error|compile|typescript|javascript|python|rust|api|endpoint|sql|html|css|algorithm|data structure)\b/i.test(prompt)) {
    return "code";
  }

  // Reasoning task
  if (/\b(explain|why|how does|analyze|compare|evaluate|prove|derive|calculate|math|logic|reason|think|step by step)\b/i.test(prompt)) {
    return "reasoning";
  }
  if (/\b(pourquoi|comment|explique|analyse|raisonne|démontre|calcule)\b/i.test(prompt)) {
    return "reasoning";
  }

  // Creative task
  if (/\b(write|story|poem|creative|imagine|brainstorm|draft|essay|article|blog|narrative)\b/i.test(prompt)) {
    return "creative";
  }
  if (/\b(écris|histoire|poème|imagine|crée|rédige|article)\b/i.test(prompt)) {
    return "creative";
  }

  // Fast task — short prompts
  if (len < 30) {
    return "fast";
  }

  // Default: chat
  return "chat";
}

/**
 * Smart route: detect task from prompt and select optimal model.
 * This is the main entry point for intelligent routing.
 */
export function smartRoute(prompt: string): { model: string; task: ModelRoutingTask; confidence: string } {
  const task = detectTaskFromPrompt(prompt);
  const model = selectModelForTask(task);
  return { model, task, confidence: "heuristic" };
}

// ============================================================
// Retry with Fallback — automatic failover across providers
// ============================================================

export interface RetryResult<T> {
  success: boolean;
  data: T | null;
  provider: ProviderEndpoint | null;
  attempts: number;
  errors: Array<{ provider: string; error: string }>;
  latencyMs: number;
}

/**
 * Execute a request with automatic retry across the fallback chain.
 * If provider A fails, try provider B, then C, up to MAX_RETRY_ATTEMPTS.
 */
export async function withRetry<T>(
  requestFn: (provider: ProviderEndpoint) => Promise<T>,
  options?: { maxAttempts?: number; skipProviders?: string[] }
): Promise<RetryResult<T>> {
  const maxAttempts = options?.maxAttempts ?? MAX_RETRY_ATTEMPTS;
  const skipProviders = new Set(options?.skipProviders ?? []);

  const chain = getFallbackChain().filter((p) => !skipProviders.has(p.id));
  const attempts = Math.min(maxAttempts, chain.length);

  const errors: Array<{ provider: string; error: string }> = [];
  const startTime = Date.now();

  for (let i = 0; i < attempts; i++) {
    const provider = chain[i];
    if (!provider) break;

    try {
      console.log(`[RETRY] Attempt ${i + 1}/${attempts} → ${provider.name} (score: ${Math.round(provider.score)})`);
      const result = await requestFn(provider);
      const latency = Date.now() - startTime;
      recordSuccess(provider, latency);
      console.log(`[RETRY] Success on ${provider.name} (${latency}ms, attempt ${i + 1})`);
      return {
        success: true,
        data: result,
        provider,
        attempts: i + 1,
        errors,
        latencyMs: latency,
      };
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : "Unknown error";
      recordFailure(provider);
      console.warn(`[RETRY] Failed on ${provider.name}: ${errMsg}`);
      errors.push({ provider: provider.name, error: errMsg });
    }
  }

  const latency = Date.now() - startTime;
  console.error(`[RETRY] All ${attempts} attempts exhausted (${latency}ms)`);
  return {
    success: false,
    data: null,
    provider: null,
    attempts,
    errors,
    latencyMs: latency,
  };
}

// ============================================================
// Request Metrics — track request counts and performance
// ============================================================

interface RequestMetrics {
  totalRequests: number;
  successfulRequests: number;
  failedRequests: number;
  totalLatencyMs: number;
  lastRequestAt: number;
}

const requestMetrics: RequestMetrics = {
  totalRequests: 0,
  successfulRequests: 0,
  failedRequests: 0,
  totalLatencyMs: 0,
  lastRequestAt: 0,
};

export function recordRequest(success: boolean, latencyMs: number) {
  requestMetrics.totalRequests++;
  requestMetrics.lastRequestAt = Date.now();
  if (success) {
    requestMetrics.successfulRequests++;
  } else {
    requestMetrics.failedRequests++;
  }
  requestMetrics.totalLatencyMs += latencyMs;
}

export function getRequestMetrics() {
  return {
    ...requestMetrics,
    avgLatencyMs: requestMetrics.successfulRequests > 0
      ? Math.round(requestMetrics.totalLatencyMs / requestMetrics.successfulRequests)
      : 0,
    successRate: requestMetrics.totalRequests > 0
      ? ((requestMetrics.successfulRequests / requestMetrics.totalRequests) * 100).toFixed(1)
      : "0.0",
  };
}

// ============================================================
// Helper: get all model names grouped by provider
// ============================================================

export function getModelsByProvider(): Record<string, string[]> {
  const modelsByProvider: Record<string, string[]> = {};
  for (const model of Object.values(AVAILABLE_MODELS)) {
    const providerId = model.providerId || "unknown";
    if (!modelsByProvider[providerId]) {
      modelsByProvider[providerId] = [];
    }
    modelsByProvider[providerId].push(model.id);
  }
  return modelsByProvider;
}

/**
 * Generate OpenAI-compatible models response
 */
export function getOpenAIModelsResponse() {
  const models = Object.values(AVAILABLE_MODELS);
  return {
    object: "list" as const,
    data: models.map((m) => ({
      id: m.id,
      object: "model" as const,
      owned_by: m.providerId,
      permission: [],
    })),
  };
}
