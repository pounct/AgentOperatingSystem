/**
 * Phoenix Provider Adapter — OllamaFreeAPI v3
 *
 * Abstracts the OllamaFreeAPI provider behind a unified interface.
 * Handles: circuit breaker, dynamic scoring, health caching, model routing, retry with fallback.
 *
 * Architecture:
 *   Gateway = providers abstraction only
 *   Phoenix = orchestration brain
 *
 * v3 Fixes (architecture review):
 *   - BUG FIX: Metrics persistence via globalThis singleton (survives hot reload)
 *   - BUG FIX: Health cache auto-populated on first route access (was never written)
 *   - FIX: Dynamic provider scoring (composite formula, not static)
 *   - FIX: Exponential backoff between retry attempts (100ms → 300ms → 900ms)
 *   - FIX: Circuit breaker properly skips open providers in retry chain
 */

import type { ProviderEndpoint, ProviderModel } from "./types";

// ============================================================
// Constants
// ============================================================

export const CIRCUIT_BREAKER_THRESHOLD = 3;
export const CIRCUIT_BREAKER_RESET_MS = 30000;
export const HEALTH_CHECK_TIMEOUT_MS = 4000;
export const REQUEST_TIMEOUT_MS = 60000;
export const HEALTH_CACHE_TTL_MS = 30000; // 30s TTL for health cache
export const MAX_RETRY_ATTEMPTS = 3;
export const BACKOFF_BASE_MS = 100; // Exponential backoff: 100ms, 300ms, 900ms

// ============================================================
// Global State Singleton — survives Next.js hot reloads
//
// CRITICAL: Next.js dev mode re-evaluates modules on every change.
// Module-level variables get RESET. globalThis persists across reloads.
// ============================================================

interface PhoenixGlobalState {
  providerEndpoints: ProviderEndpoint[];
  requestMetrics: {
    totalRequests: number;
    successfulRequests: number;
    failedRequests: number;
    totalLatencyMs: number;
    lastRequestAt: number;
  };
  healthCache: Map<string, HealthCacheEntry>;
  gatewayStartTime: number;
  probeRunning: boolean;
}

function getGlobalState(): PhoenixGlobalState {
  if (!(globalThis as Record<string, unknown>).__phoenix) {
    (globalThis as Record<string, unknown>).__phoenix = {
      providerEndpoints: [
        {
          id: "vercel-free",
          name: "Vercel Free",
          url: "https://ollama-free-api.vercel.app",
          circuitState: "closed" as const,
          failureCount: 0,
          lastFailureAt: 0,
          successCount: 0,
          avgLatencyMs: 0,
          score: 100,
          timeoutMs: 30000,
        },
        {
          id: "fly-2",
          name: "Fly.io #2",
          url: "https://ollamafreeapi-2.fly.dev",
          circuitState: "closed" as const,
          failureCount: 0,
          lastFailureAt: 0,
          successCount: 0,
          avgLatencyMs: 0,
          score: 90,
          timeoutMs: 60000,
        },
        {
          id: "fly-1",
          name: "Fly.io #1",
          url: "https://ollamafreeapi.fly.dev",
          circuitState: "closed" as const,
          failureCount: 0,
          lastFailureAt: 0,
          successCount: 0,
          avgLatencyMs: 0,
          score: 80,
          timeoutMs: 60000,
        },
      ],
      requestMetrics: {
        totalRequests: 0,
        successfulRequests: 0,
        failedRequests: 0,
        totalLatencyMs: 0,
        lastRequestAt: 0,
      },
      healthCache: new Map(),
      gatewayStartTime: Date.now(),
      probeRunning: false,
    };
    console.log("[PHOENIX] Global state initialized (fresh start)");
  }
  return (globalThis as Record<string, PhoenixGlobalState>).__phoenix;
}

// ============================================================
// Public Accessors — always read from globalThis
// ============================================================

/** Get the live provider endpoints array (globalThis-backed) */
export function getProviders(): ProviderEndpoint[] {
  return getGlobalState().providerEndpoints;
}

/** Backward-compatible alias */
export const providerEndpoints = new Proxy<ProviderEndpoint[]>([] as ProviderEndpoint[], {
  get(_, prop, receiver) {
    const arr = getGlobalState().providerEndpoints;
    const val = Reflect.get(arr, prop, receiver);
    if (typeof val === "function") return val.bind(arr);
    return val;
  },
  ownKeys() {
    return Reflect.ownKeys(getGlobalState().providerEndpoints);
  },
  getOwnPropertyDescriptor(_, prop) {
    return Reflect.getOwnPropertyDescriptor(getGlobalState().providerEndpoints, prop);
  },
  getPrototypeOf() {
    return Array.prototype;
  },
});

export function getGatewayStartTime(): number {
  return getGlobalState().gatewayStartTime;
}

// ============================================================
// Model Registry — 14 free models (immutable, no need for globalThis)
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
// Health Cache — lives on globalThis, survives hot reloads
// ============================================================

interface HealthCacheEntry {
  alive: boolean;
  latencyMs: number;
  probedAt: number;
  error?: string;
}

function _healthCache(): Map<string, HealthCacheEntry> {
  return getGlobalState().healthCache;
}

export function getHealthCacheEntry(providerId: string): HealthCacheEntry | null {
  const cache = _healthCache();
  const cached = cache.get(providerId);
  if (!cached) return null;
  if (Date.now() - cached.probedAt > HEALTH_CACHE_TTL_MS) {
    cache.delete(providerId);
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
  _healthCache().set(providerId, { alive, latencyMs, probedAt: Date.now(), error });
}

export function getHealthCacheStats() {
  const cache = _healthCache();
  return {
    size: cache.size,
    ttlMs: HEALTH_CACHE_TTL_MS,
    entries: Array.from(cache.entries()).map(([id, entry]) => ({
      providerId: id,
      alive: entry.alive,
      latencyMs: entry.latencyMs,
      ageMs: Date.now() - entry.probedAt,
      stale: Date.now() - entry.probedAt > HEALTH_CACHE_TTL_MS,
    })),
  };
}

export function invalidateHealthCache() {
  _healthCache().clear();
}

// ============================================================
// Request Metrics — lives on globalThis, survives hot reloads
// ============================================================

function _metrics() {
  return getGlobalState().requestMetrics;
}

export function recordRequest(success: boolean, latencyMs: number) {
  const m = _metrics();
  m.totalRequests++;
  m.lastRequestAt = Date.now();
  if (success) {
    m.successfulRequests++;
  } else {
    m.failedRequests++;
  }
  m.totalLatencyMs += latencyMs;
}

export function getRequestMetrics() {
  const m = _metrics();
  return {
    totalRequests: m.totalRequests,
    successfulRequests: m.successfulRequests,
    failedRequests: m.failedRequests,
    totalLatencyMs: m.totalLatencyMs,
    lastRequestAt: m.lastRequestAt,
    avgLatencyMs: m.successfulRequests > 0
      ? Math.round(m.totalLatencyMs / m.successfulRequests)
      : 0,
    successRate: m.totalRequests > 0
      ? ((m.successfulRequests / m.totalRequests) * 100).toFixed(1)
      : "0.0",
  };
}

// ============================================================
// Dynamic Provider Scoring
//
// Formula (composite, not static):
//   score = (success_rate * 50) + (availability * 30) + (latency_factor * 20) - (failures_penalty * 10)
//
// Where:
//   success_rate = successes / (successes + failures) → 0..1
//   availability = 1 if closed, 0.5 if half_open, 0 if open
//   latency_factor = max(0, 1 - avgLatencyMs/10000) → fast=1, slow=0
//   failures_penalty = recent failures count
// ============================================================

function computeDynamicScore(p: ProviderEndpoint): number {
  const total = p.successCount + p.failureCount;

  // Success rate component (0–50 points)
  const successRate = total > 0 ? p.successCount / total : 1; // Default: 100% if no data
  const successScore = successRate * 50;

  // Availability component (0–30 points)
  const availabilityMap: Record<string, number> = {
    closed: 30,
    half_open: 15,
    open: 0,
  };
  const availabilityScore = availabilityMap[p.circuitState] ?? 30;

  // Latency component (0–20 points) — penalize slow providers
  const latencyFactor = Math.max(0, 1 - (p.avgLatencyMs / 10000));
  const latencyScore = latencyFactor * 20;

  // Failure penalty (up to 10 points deduction)
  const failuresPenalty = Math.min(p.failureCount * 3, 10);

  return Math.max(0, Math.min(100, Math.round(
    successScore + availabilityScore + latencyScore - failuresPenalty
  )));
}

// ============================================================
// Circuit Breaker Logic
// ============================================================

function updateCircuitBreaker(p: ProviderEndpoint) {
  // Check if open circuit should transition to half_open
  if (p.circuitState === "open") {
    if (Date.now() - p.lastFailureAt > CIRCUIT_BREAKER_RESET_MS) {
      p.circuitState = "half_open";
      console.log(`[CIRCUIT] ${p.name} → HALF_OPEN (cooldown elapsed)`);
    }
  }

  // Open circuit if threshold reached
  if (p.failureCount >= CIRCUIT_BREAKER_THRESHOLD && p.circuitState !== "open") {
    p.circuitState = "open";
    p.lastFailureAt = Date.now();
    console.warn(`[CIRCUIT] ${p.name} → OPEN (failures: ${p.failureCount})`);
  }

  // Update dynamic score
  p.score = computeDynamicScore(p);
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
  updateCircuitBreaker(p);
}

export function recordFailure(p: ProviderEndpoint) {
  p.failureCount++;
  updateCircuitBreaker(p);
}

/**
 * Find best available provider (dynamically scored, circuit-breaker-aware).
 * Skips OPEN providers. If all open, tries HALF_OPEN.
 */
export function findBestProvider(): ProviderEndpoint | null {
  const providers = getProviders();

  // First: try closed providers, sorted by dynamic score
  const closed = providers
    .filter((p) => p.circuitState === "closed")
    .sort((a, b) => b.score - a.score);

  if (closed.length > 0) return closed[0];

  // Fallback: try half_open providers
  const halfOpen = providers
    .filter((p) => p.circuitState === "half_open")
    .sort((a, b) => b.score - a.score);

  if (halfOpen.length > 0) return halfOpen[0];

  return null;
}

/**
 * Get ordered fallback chain (scored, excluding open circuits).
 * Used by retry logic.
 */
export function getFallbackChain(): ProviderEndpoint[] {
  return getProviders()
    .filter((p) => p.circuitState !== "open")
    .sort((a, b) => b.score - a.score);
}

// ============================================================
// Provider Health Prober (with cache + auto-probe)
//
// BUG FIX: Previously probeProvider was only called from probeAllProviders()
// which was never invoked from any route. Cache was always empty.
//
// FIX: ensureProvidersProbed() is called lazily from route handlers.
// ============================================================

export async function probeProvider(p: ProviderEndpoint): Promise<boolean> {
  // Check cache first
  const cached = getHealthCacheEntry(p.id);
  if (cached !== null) {
    console.log(`[PROBE] ${p.name} → cache hit (alive: ${cached.alive}, age: ${Date.now() - cached.probedAt}ms)`);
    return cached.alive;
  }

  console.log(`[PROBE] ${p.name} → cache miss, probing...`);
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
    getProviders().map((p) => probeProvider(p))
  );
  const alive = results.filter((r) => r.status === "fulfilled" && r.value).length;
  console.log(`[PROBE] ${alive}/${getProviders().length} providers alive`);
  return { alive, total: getProviders().length };
}

/**
 * Ensure all providers have been probed at least once.
 * Runs in background, non-blocking. Safe to call on every request.
 * Returns immediately if a probe is already running.
 */
export async function ensureProvidersProbed(): Promise<void> {
  const state = getGlobalState();
  if (state.probeRunning) return;

  // Check if any provider lacks a cache entry
  const needsProbe = getProviders().some(
    (p) => getHealthCacheEntry(p.id) === null
  );
  if (!needsProbe) return;

  state.probeRunning = true;
  // Fire and forget — don't block the request
  probeAllProviders().finally(() => {
    state.probeRunning = false;
  });
}

// ============================================================
// Model Router — Task-based intelligent routing
// ============================================================

export type ModelRoutingTask =
  | "reasoning"
  | "code"
  | "vision"
  | "chat"
  | "fast"
  | "creative";

const TASK_MODEL_MAP: Record<ModelRoutingTask, string[]> = {
  reasoning: ["deepseek-r1:latest", "gpt-oss:20b", "qwen2.5:14b", "mistral-nemo:custom", "phi4:latest"],
  code:      ["phi4:latest", "llama3.1:8b", "deepseek-r1:8b", "qwen2.5:14b", "llama3.2:3b"],
  vision:    ["bakllava:latest"],
  chat:      ["mistral:latest", "llama3.2:3b", "gemma2:9b", "qwen2.5:14b"],
  fast:      ["smollm2:135m", "llama3.2:1b", "llama3.2:3b"],
  creative:  ["mistral-nemo:custom", "qwen2.5:14b", "mistral:latest", "llama3.2:3b"],
};

export function selectModelForTask(task: ModelRoutingTask): string {
  const candidates = TASK_MODEL_MAP[task];
  for (const modelId of candidates) {
    if (AVAILABLE_MODELS[modelId]) {
      return modelId;
    }
  }
  return "llama3.2:3b";
}

export function detectTaskFromPrompt(prompt: string): ModelRoutingTask {
  const lower = prompt.toLowerCase();
  const len = prompt.length;

  // Vision
  if (lower.includes("image") && (lower.includes("describe") || lower.includes("what") || lower.includes("analyze"))) {
    return "vision";
  }

  // Code
  if (/\b(code|function|class|debug|bug|error|compile|typescript|javascript|python|rust|api|endpoint|sql|html|css|algorithm|data structure)\b/i.test(prompt)) {
    return "code";
  }

  // Reasoning
  if (/\b(explain|why|how does|analyze|compare|evaluate|prove|derive|calculate|math|logic|reason|think|step by step)\b/i.test(prompt)) {
    return "reasoning";
  }
  if (/\b(pourquoi|comment|explique|analyse|raisonne|démontre|calcule)\b/i.test(prompt)) {
    return "reasoning";
  }

  // Creative
  if (/\b(write|story|poem|creative|imagine|brainstorm|draft|essay|article|blog|narrative)\b/i.test(prompt)) {
    return "creative";
  }
  if (/\b(écris|histoire|poème|imagine|crée|rédige|article)\b/i.test(prompt)) {
    return "creative";
  }

  // Fast — short prompts
  if (len < 30) {
    return "fast";
  }

  return "chat";
}

export function smartRoute(prompt: string): { model: string; task: ModelRoutingTask; confidence: string } {
  const task = detectTaskFromPrompt(prompt);
  const model = selectModelForTask(task);
  return { model, task, confidence: "heuristic" };
}

// ============================================================
// Retry with Fallback + Exponential Backoff
//
// Pattern:
//   Attempt 1 → Provider A (no delay)
//   Attempt 2 → Provider B (wait 100ms)
//   Attempt 3 → Provider C (wait 300ms)
//
// This prevents thundering herd on a failing provider.
// ============================================================

export interface RetryResult<T> {
  success: boolean;
  data: T | null;
  provider: ProviderEndpoint | null;
  attempts: number;
  errors: Array<{ provider: string; error: string }>;
  latencyMs: number;
}

function backoffMs(attemptIndex: number): number {
  // 100ms, 300ms, 900ms (3^i * 100)
  return Math.round(BACKOFF_BASE_MS * Math.pow(3, attemptIndex));
}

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

    // Exponential backoff before retry (skip on first attempt)
    if (i > 0) {
      const delay = backoffMs(i - 1);
      console.log(`[RETRY] Backoff ${delay}ms before attempt ${i + 1}...`);
      await new Promise((resolve) => setTimeout(resolve, delay));
    }

    try {
      console.log(`[RETRY] Attempt ${i + 1}/${attempts} → ${provider.name} (score: ${Math.round(provider.score)})`);
      const result = await requestFn(provider);
      const latency = Date.now() - startTime;
      recordSuccess(provider, latency);
      recordRequest(true, latency);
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
  recordRequest(false, latency);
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
// Helpers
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
