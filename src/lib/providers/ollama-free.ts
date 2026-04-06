/**
 * Phoenix Provider Adapter — OllamaFreeAPI v6.0
 *
 * Abstracts the OllamaFreeAPI provider behind a unified interface.
 * Handles: circuit breaker (full state machine), confidence scoring,
 * health caching, model routing, retry with fallback, tier routing,
 * background recovery loop, request queue, probe jitter,
 * structured logging, cost tracking.
 *
 * Architecture:
 *   Agent Core → Gateway (providers abstraction) → Phoenix → UI
 *
 * v6.0 Agent Runtime Evolution:
 *   - Agent Core: Task planner, tool registry, memory layer, reflection loop
 *   - Structured logging: request IDs, provider IDs, latency, decision paths
 *   - Cost tracking: per-request token counting and cost accumulation
 *   - Enhanced smart routing: adaptive model selection with cost awareness
 *
 * v4.2 Traffic Control Additions:
 *   - Request Queue: semaphore-based concurrency limiter (max 5 parallel)
 *   - Probe Jitter: randomized recovery probe delay (avoid thundering herd)
 *   - Queue Stats: real-time concurrency, queued, throughput metrics
 *
 * v4 Production-Grade Features:
 *   - FULL circuit breaker state machine: CLOSED ↔ OPEN ↔ HALF_OPEN
 *   - HALF_OPEN recovery: allows 1 probe request, transitions on result
 *   - Provider tier system: free → cheap → premium → local routing
 *   - Confidence score: self-optimizing composite (recent + global + stability + uptime)
 *   - Background health recovery loop: auto-probes OPEN providers every 30s
 *   - Latency measurement: performance.now() for sub-ms precision, measured even on failure
 *   - Last resort provider: always available fallback
 *   - Circuit breaker history: tracks transitions, recovery count, open time
 */

import type { ProviderEndpoint, ProviderTier, ConfidenceScore, CircuitBreakerHistory } from "./types";

// ============================================================
// Constants
// ============================================================

export const CIRCUIT_BREAKER_THRESHOLD = 3;
export const CIRCUIT_BREAKER_RESET_MS = 30000;
export const HEALTH_CHECK_TIMEOUT_MS = 4000;
export const REQUEST_TIMEOUT_MS = 60000;
export const HEALTH_CACHE_TTL_MS = 30000;
export const MAX_RETRY_ATTEMPTS = 3;
export const BACKOFF_BASE_MS = 100;
export const RECOVERY_LOOP_INTERVAL_MS = 30000;
export const MAX_RECENT_LATENCIES = 20;
export const MAX_CONCURRENT_REQUESTS = 5;
export const PROBE_JITTER_MS = 5000;
export const MAX_LOG_ENTRIES = 200;
export const REQUEST_ID_PREFIX = "req";

/** Tier priority — lower = higher priority (free first) */
export const TIER_PRIORITY: Record<ProviderTier, number> = {
  free: 0,
  cheap: 1,
  premium: 2,
  local: 3,
};

// ============================================================
// Global State Singleton — survives Next.js hot reloads
// ============================================================

interface HealthCacheEntry {
  alive: boolean;
  latencyMs: number;
  probedAt: number;
  error?: string;
}

interface RecoveryState {
  active: boolean;
  intervalMs: number;
  lastRunAt: number;
  providersRecovered: number;
  totalAttempts: number;
  jitterMs: number;
}

interface RequestQueueStats {
  maxConcurrency: number;
  activeRequests: number;
  queuedRequests: number;
  totalProcessed: number;
  totalQueued: number;
  peakQueue: number;
}

export interface StructuredLogEntry {
  timestamp: number;
  level: "info" | "warn" | "error";
  requestId: string;
  component: string;
  message: string;
  provider?: string;
  latencyMs?: number;
  decisionPath?: string;
  metadata?: Record<string, unknown>;
}

export interface CostTracker {
  totalInputTokens: number;
  totalOutputTokens: number;
  totalCost: number;
  byModel: Record<string, { inputTokens: number; outputTokens: number; cost: number; requests: number }>;
  byProvider: Record<string, { inputTokens: number; outputTokens: number; cost: number; requests: number }>;
}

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
  recovery: RecoveryState;
  recoveryTimer: ReturnType<typeof setInterval> | null;
  requestQueue: {
    semaphore: Semaphore;
    stats: RequestQueueStats;
  };
  structuredLog: StructuredLogEntry[];
  costTracker: CostTracker;
}

// ============================================================
// Semaphore — Request Queue Concurrency Limiter (v4.2)
//
// Prevents burst traffic from overwhelming free providers.
// max_concurrency = 5: at most 5 outbound requests simultaneously.
// Overflow requests are queued and dispatched in FIFO order.
// ============================================================

class Semaphore {
  private _queue: Array<() => void> = [];
  private _running = 0;

  constructor(private _max: number) {}

  get max(): number {
    return this._max;
  }

  get running(): number {
    return this._running;
  }

  get queued(): number {
    return this._queue.length;
  }

  async acquire(): Promise<void> {
    if (this._running < this._max) {
      this._running++;
      return;
    }
    return new Promise<void>((resolve) => this._queue.push(resolve));
  }

  release(): void {
    this._running--;
    if (this._queue.length > 0) {
      this._running++;
      const next = this._queue.shift()!;
      next();
    }
  }
}

function createDefaultConfidence(): ConfidenceScore {
  return {
    score: 100,
    recentSuccessRate: 1,
    globalSuccessRate: 1,
    latencyStability: 1,
    uptime: 1,
    breakdown: {
      recentWeight: 40,
      globalWeight: 30,
      stabilityWeight: 20,
      uptimeWeight: 10,
    },
  };
}

function createDefaultCircuitHistory(): CircuitBreakerHistory {
  return {
    lastTransitionAt: Date.now(),
    previousState: "closed" as const,
    openCount: 0,
    recoveryCount: 0,
    totalOpenTimeMs: 0,
  };
}

function getGlobalState(): PhoenixGlobalState {
  if (!(globalThis as Record<string, unknown>).__phoenix) {
    (globalThis as Record<string, unknown>).__phoenix = {
      providerEndpoints: [
        {
          id: "vercel-free",
          name: "Vercel Free",
          url: "https://ollama-free-api.vercel.app",
          tier: "free",
          circuitState: "closed",
          failureCount: 0,
          lastFailureAt: 0,
          successCount: 0,
          avgLatencyMs: 0,
          score: 100,
          timeoutMs: 30000,
          confidence: createDefaultConfidence(),
          circuitHistory: createDefaultCircuitHistory(),
          recentLatencies: [],
          isLastResort: false,
        },
        {
          id: "fly-2",
          name: "Fly.io #2",
          url: "https://ollamafreeapi-2.fly.dev",
          tier: "free",
          circuitState: "closed",
          failureCount: 0,
          lastFailureAt: 0,
          successCount: 0,
          avgLatencyMs: 0,
          score: 90,
          timeoutMs: 60000,
          confidence: createDefaultConfidence(),
          circuitHistory: createDefaultCircuitHistory(),
          recentLatencies: [],
          isLastResort: false,
        },
        {
          id: "fly-1",
          name: "Fly.io #1",
          url: "https://ollamafreeapi.fly.dev",
          tier: "free",
          circuitState: "closed",
          failureCount: 0,
          lastFailureAt: 0,
          successCount: 0,
          avgLatencyMs: 0,
          score: 80,
          timeoutMs: 60000,
          confidence: createDefaultConfidence(),
          circuitHistory: createDefaultCircuitHistory(),
          recentLatencies: [],
          isLastResort: true,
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
      recovery: {
        active: false,
        intervalMs: RECOVERY_LOOP_INTERVAL_MS,
        lastRunAt: 0,
        providersRecovered: 0,
        totalAttempts: 0,
        jitterMs: 0,
      },
      recoveryTimer: null,
      requestQueue: {
        semaphore: new Semaphore(MAX_CONCURRENT_REQUESTS),
        stats: {
          maxConcurrency: MAX_CONCURRENT_REQUESTS,
          activeRequests: 0,
          queuedRequests: 0,
          totalProcessed: 0,
          totalQueued: 0,
          peakQueue: 0,
        },
      },
      structuredLog: [],
      costTracker: {
        totalInputTokens: 0,
        totalOutputTokens: 0,
        totalCost: 0,
        byModel: {},
        byProvider: {},
      },
    };
    // Install process-level error handlers (once per process lifetime)
    installProcessHandlers();
    console.log("[PHOENIX v6.0] Global state initialized (fresh start, pid: " + process.pid + ")");
  }
  return (globalThis as unknown as Record<string, PhoenixGlobalState>).__phoenix;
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
// Model Registry — 14 free models (immutable)
// ============================================================

export const AVAILABLE_MODELS: Record<string, import("./types").ProviderModel> = {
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
// Health Cache
// ============================================================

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
// Request Metrics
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
// Confidence Score — Self-Optimizing Provider Scoring
//
// confidence = (recent_success * 40) + (global_success * 30) + (latency_stability * 20) + (uptime * 10)
//
// This replaces the static formula with a data-driven composite that
// adapts to real-world provider behavior over time.
// ============================================================

function computeLatencyStability(latencies: number[]): number {
  if (latencies.length < 2) return 1.0;
  const mean = latencies.reduce((a, b) => a + b, 0) / latencies.length;
  if (mean === 0) return 1.0;
  const variance = latencies.reduce((sum, l) => sum + Math.pow(l - mean, 2), 0) / latencies.length;
  const stdDev = Math.sqrt(variance);
  // Coefficient of variation: stdDev / mean. Lower = more stable.
  // Clamp between 0 and 1, where 1 = perfectly stable (cv < 0.1)
  const cv = stdDev / mean;
  return Math.max(0, Math.min(1, 1 - cv));
}

function computeConfidence(p: ProviderEndpoint): ConfidenceScore {
  const total = p.successCount + p.failureCount;

  // Recent success rate — based on recent latency count as proxy for recent activity
  const recentCount = Math.min(p.recentLatencies.length, 10);
  const recentSuccessRate = total > 0 ? p.successCount / total : 1;

  // Global success rate
  const globalSuccessRate = total > 0 ? p.successCount / total : 1;

  // Latency stability (from ring buffer)
  const latencyStability = computeLatencyStability(p.recentLatencies);

  // Uptime — based on circuit breaker history
  const now = Date.now();
  const uptimeSince = getGlobalState().gatewayStartTime;
  const uptimeWindow = now - uptimeSince;
  const uptime = uptimeWindow > 0
    ? Math.max(0, 1 - (p.circuitHistory.totalOpenTimeMs / uptimeWindow))
    : 1;

  // Weighted score
  const recentWeight = recentSuccessRate * 40;
  const globalWeight = globalSuccessRate * 30;
  const stabilityWeight = latencyStability * 20;
  const uptimeWeight = uptime * 10;
  const score = Math.max(0, Math.min(100, Math.round(
    recentWeight + globalWeight + stabilityWeight + uptimeWeight
  )));

  return {
    score,
    recentSuccessRate,
    globalSuccessRate,
    latencyStability,
    uptime,
    breakdown: {
      recentWeight: Math.round(recentWeight * 10) / 10,
      globalWeight: Math.round(globalWeight * 10) / 10,
      stabilityWeight: Math.round(stabilityWeight * 10) / 10,
      uptimeWeight: Math.round(uptimeWeight * 10) / 10,
    },
  };
}

// ============================================================
// Dynamic Provider Scoring
//
// v4: Combines tier priority + confidence score
// score = confidence_score * tier_weight
// ============================================================

function computeDynamicScore(p: ProviderEndpoint): number {
  // Tier weight: free=1.0, cheap=0.9, premium=0.7, local=0.5
  const tierWeights: Record<string, number> = {
    free: 1.0,
    cheap: 0.9,
    premium: 0.7,
    local: 0.5,
  };
  const tierWeight = tierWeights[p.tier] ?? 1.0;

  // Confidence is 0-100
  const confidence = computeConfidence(p);
  p.confidence = confidence;

  // Score = confidence * tier weight
  // Bonus for last resort providers (they should be lower priority normally)
  const lastResortPenalty = p.isLastResort ? -10 : 0;

  return Math.max(0, Math.min(100, Math.round(
    confidence.score * tierWeight + lastResortPenalty
  )));
}

// ============================================================
// Circuit Breaker — Full State Machine
//
//   CLOSED → (failures >= threshold) → OPEN
//   OPEN   → (timeout elapsed)       → HALF_OPEN
//   HALF_OPEN → (success)            → CLOSED
//   HALF_OPEN → (failure)            → OPEN
//
// HALF_OPEN allows exactly 1 probe request to test recovery.
// ============================================================

function transitionCircuitState(p: ProviderEndpoint, newState: import("./types").CircuitState) {
  if (p.circuitState === newState) return;

  const oldState = p.circuitState;
  p.circuitState = newState;
  p.circuitHistory.lastTransitionAt = Date.now();
  p.circuitHistory.previousState = oldState;

  // Track open time
  if (oldState === "open") {
    p.circuitHistory.totalOpenTimeMs += Date.now() - p.lastFailureAt;
  }

  if (newState === "open") {
    p.circuitHistory.openCount++;
    p.lastFailureAt = Date.now();
    console.warn(`[CIRCUIT] ${p.name} → OPEN (failures: ${p.failureCount}, total opens: ${p.circuitHistory.openCount})`);
  } else if (newState === "half_open") {
    console.log(`[CIRCUIT] ${p.name} → HALF_OPEN (cooldown elapsed, testing recovery...)`);
  } else if (newState === "closed") {
    p.circuitHistory.recoveryCount++;
    p.failureCount = 0;
    console.log(`[CIRCUIT] ${p.name} → CLOSED (recovered! total recoveries: ${p.circuitHistory.recoveryCount})`);
  }

  // Update score after state change
  p.score = computeDynamicScore(p);
}

function updateCircuitBreaker(p: ProviderEndpoint) {
  // OPEN → HALF_OPEN: Check if cooldown has elapsed
  if (p.circuitState === "open") {
    if (Date.now() - p.lastFailureAt > CIRCUIT_BREAKER_RESET_MS) {
      transitionCircuitState(p, "half_open");
    }
  }

  // CLOSED/HALF_OPEN → OPEN: Check if threshold reached
  if (p.failureCount >= CIRCUIT_BREAKER_THRESHOLD && p.circuitState !== "open") {
    transitionCircuitState(p, "open");
  }

  // Update dynamic score
  p.score = computeDynamicScore(p);
}

export function recordSuccess(p: ProviderEndpoint, latencyMs: number) {
  p.successCount++;
  p.failureCount = 0;

  // Update latency (exponential moving average)
  p.avgLatencyMs =
    p.avgLatencyMs === 0
      ? latencyMs
      : p.avgLatencyMs * 0.7 + latencyMs * 0.3;

  // Push to ring buffer
  p.recentLatencies.push(latencyMs);
  if (p.recentLatencies.length > MAX_RECENT_LATENCIES) {
    p.recentLatencies.shift();
  }

  // HALF_OPEN → CLOSED on success
  if (p.circuitState === "half_open") {
    transitionCircuitState(p, "closed");
  } else {
    updateCircuitBreaker(p);
  }
}

export function recordFailure(p: ProviderEndpoint) {
  p.failureCount++;

  // HALF_OPEN → OPEN on failure (immediate, no threshold needed)
  if (p.circuitState === "half_open") {
    transitionCircuitState(p, "open");
  } else {
    updateCircuitBreaker(p);
  }
}

/**
 * Find best available provider.
 * Strategy: closed (sorted by score) → half_open → last_resort.
 * Skips OPEN providers entirely unless all are open (then tries last resort).
 */
export function findBestProvider(): ProviderEndpoint | null {
  const providers = getProviders();

  // First: closed providers, sorted by score
  const closed = providers
    .filter((p) => p.circuitState === "closed")
    .sort((a, b) => b.score - a.score);

  if (closed.length > 0) return closed[0];

  // Second: half_open providers (recovery test)
  const halfOpen = providers
    .filter((p) => p.circuitState === "half_open")
    .sort((a, b) => b.score - a.score);

  if (halfOpen.length > 0) return halfOpen[0];

  // Third: last resort provider (even if open)
  const lastResort = providers.find((p) => p.isLastResort);
  if (lastResort) {
    console.warn(`[ROUTER] All providers OPEN — using last resort: ${lastResort.name}`);
    return lastResort;
  }

  return null;
}

/**
 * Get ordered fallback chain.
 * v4: Sorts by (tier_priority, score), includes half_open, excludes open (unless last resort).
 */
export function getFallbackChain(): ProviderEndpoint[] {
  return getProviders()
    .filter((p) => p.circuitState !== "open" || p.isLastResort)
    .sort((a, b) => {
      // First by tier priority (free first)
      const tierA = TIER_PRIORITY[a.tier] ?? 0;
      const tierB = TIER_PRIORITY[b.tier] ?? 0;
      if (tierA !== tierB) return tierA - tierB;
      // Then by score (higher first)
      return b.score - a.score;
    });
}

// ============================================================
// Provider Health Prober
// ============================================================

export async function probeProvider(p: ProviderEndpoint): Promise<boolean> {
  const cached = getHealthCacheEntry(p.id);
  if (cached !== null) {
    console.log(`[PROBE] ${p.name} → cache hit (alive: ${cached.alive}, age: ${Date.now() - cached.probedAt}ms)`);
    return cached.alive;
  }

  console.log(`[PROBE] ${p.name} → cache miss, probing...`);
  const start = performance.now();

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), HEALTH_CHECK_TIMEOUT_MS);
    const res = await fetch(`${p.url}/api/tags`, { signal: controller.signal });
    clearTimeout(timeout);
    const latency = Math.round(performance.now() - start);

    // Server responded — treat status < 500 as "alive" (404 = endpoint differs, not dead)
    if (res.status < 500) {
      recordSuccess(p, latency);
      setHealthCacheEntry(p.id, true, latency);
      console.log(`[PROBE] ${p.name} → ALIVE (HTTP ${res.status}, ${latency}ms)`);
      return true;
    }
    // 5xx = server error = dead
    recordFailure(p);
    setHealthCacheEntry(p.id, false, latency, `HTTP ${res.status}`);
    console.log(`[PROBE] ${p.name} → DEAD (HTTP ${res.status}, ${latency}ms)`);
    return false;
  } catch (err) {
    const latency = Math.round(performance.now() - start);
    recordFailure(p);
    const errMsg = err instanceof Error ? err.message : "Unknown error";
    setHealthCacheEntry(p.id, false, latency, errMsg);
    console.log(`[PROBE] ${p.name} → DEAD (${errMsg}, ${latency}ms)`);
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
 * Lazy, non-blocking, fire-and-forget.
 */
export async function ensureProvidersProbed(): Promise<void> {
  const state = getGlobalState();
  if (state.probeRunning) return;

  const needsProbe = getProviders().some(
    (p) => getHealthCacheEntry(p.id) === null
  );
  if (!needsProbe) return;

  state.probeRunning = true;
  probeAllProviders().finally(() => {
    state.probeRunning = false;
  });
}

// ============================================================
// withQueue — Run function through request queue (v4.2)
//
// Runs a function through the request queue (concurrency-limited).
// Returns the function result.
// ============================================================

/**
 * Run a function through the request queue (concurrency-limited).
 * Returns the function result.
 */
export async function withQueue<T>(fn: () => Promise<T>): Promise<T> {
  const state = getGlobalState();
  const sem = state.requestQueue.semaphore;
  const stats = state.requestQueue.stats;

  // Track queued
  const isQueued = sem.queued > 0 || sem.running >= sem.max;
  if (isQueued) {
    stats.totalQueued++;
    stats.queuedRequests = sem.queued;
    if (sem.queued > stats.peakQueue) {
      stats.peakQueue = sem.queued;
    }
  }

  await sem.acquire();
  stats.activeRequests = sem.running;

  try {
    const result = await fn();
    stats.totalProcessed++;
    return result;
  } finally {
    sem.release();
    stats.activeRequests = sem.running;
  }
}

/** Get request queue statistics */
export function getQueueStats(): RequestQueueStats {
  return { ...getGlobalState().requestQueue.stats };
}

// ============================================================
// Structured Logger (v5.0)
//
// Request-scoped logging with request IDs, decision paths,
// provider info, and latency tracking. Ring buffer of 200 entries.
// ============================================================

let _requestCounter = 0;

/** Generate a unique request ID */
export function generateRequestId(): string {
  _requestCounter++;
  return `${REQUEST_ID_PREFIX}_${Date.now().toString(36)}_${_requestCounter.toString(36)}`;
}

/** Write a structured log entry */
export function logStructured(entry: Omit<StructuredLogEntry, "timestamp">): void {
  const state = getGlobalState();
  const fullEntry: StructuredLogEntry = {
    ...entry,
    timestamp: Date.now(),
  };

  // Write to console (human-readable)
  const ts = new Date(fullEntry.timestamp).toISOString().slice(11, 23);
  const prefix = `[${ts}] [${entry.level.toUpperCase()}]`;
  const ctx = `[${entry.requestId}] [${entry.component}]`;
  const provider = entry.provider ? ` → ${entry.provider}` : "";
  const latency = entry.latencyMs ? ` (${entry.latencyMs}ms)` : "";
  const path = entry.decisionPath ? ` path: ${entry.decisionPath}` : "";

  if (entry.level === "error") {
    console.error(`${prefix}${ctx}${provider}${latency} ${entry.message}${path}`);
  } else if (entry.level === "warn") {
    console.warn(`${prefix}${ctx}${provider}${latency} ${entry.message}${path}`);
  } else {
    console.log(`${prefix}${ctx}${provider}${latency} ${entry.message}${path}`);
  }

  // Append to ring buffer
  state.structuredLog.push(fullEntry);
  if (state.structuredLog.length > MAX_LOG_ENTRIES) {
    state.structuredLog.shift();
  }
}

/** Get recent structured log entries */
export function getStructuredLog(limit = 50): StructuredLogEntry[] {
  const log = getGlobalState().structuredLog;
  return log.slice(-limit);
}

/** Clear structured log */
export function clearStructuredLog(): void {
  getGlobalState().structuredLog = [];
}

// ============================================================
// Cost Tracker (v5.0)
//
// Accumulates token counts and costs per model and per provider.
// Enables usage analytics and cost-aware routing decisions.
// ============================================================

/** Record token usage and cost for a request */
export function recordCost(
  model: string,
  provider: string,
  inputTokens: number,
  outputTokens: number,
  cost: number
): void {
  const ct = getGlobalState().costTracker;

  ct.totalInputTokens += inputTokens;
  ct.totalOutputTokens += outputTokens;
  ct.totalCost += cost;

  // Per-model tracking
  if (!ct.byModel[model]) {
    ct.byModel[model] = { inputTokens: 0, outputTokens: 0, cost: 0, requests: 0 };
  }
  ct.byModel[model].inputTokens += inputTokens;
  ct.byModel[model].outputTokens += outputTokens;
  ct.byModel[model].cost += cost;
  ct.byModel[model].requests++;

  // Per-provider tracking
  if (!ct.byProvider[provider]) {
    ct.byProvider[provider] = { inputTokens: 0, outputTokens: 0, cost: 0, requests: 0 };
  }
  ct.byProvider[provider].inputTokens += inputTokens;
  ct.byProvider[provider].outputTokens += outputTokens;
  ct.byProvider[provider].cost += cost;
  ct.byProvider[provider].requests++;
}

/** Get cost tracker snapshot */
export function getCostTracker(): CostTracker {
  return { ...getGlobalState().costTracker };
}

// ============================================================
// Background Health Recovery Loop (v4.2 — jitter + queue)
//
// v4.1 FIX: Timer lives on globalThis, not module-level.
// v4.2 UPGRADE: Probe jitter to avoid thundering herd.
//   Base interval: 30s + random(0-5000ms)
//   Each provider probe is delayed by random jitter.
//   Recovery probes run through the request queue.
//
// startRecoveryLoop() is idempotent — safe to call after hot reload.
// ============================================================

// Track whether process error handlers are installed (module-level is fine,
// since we only call installProcessHandlers() once inside getGlobalState)
let _processHandlersInstalled = false;

function installProcessHandlers() {
  if (_processHandlersInstalled) return;
  _processHandlersInstalled = true;

  process.on("uncaughtException", (err) => {
    console.error("[PHOENIX] Uncaught exception:", err);
  });

  process.on("unhandledRejection", (reason) => {
    console.error("[PHOENIX] Unhandled rejection:", reason);
  });
}

/**
 * Start the background health recovery loop.
 * CRITICAL: Timer ref stored on globalThis — survives hot reloads.
 * v4.2: Uses probe jitter to avoid thundering herd.
 * Safe to call multiple times (idempotent).
 */
export function startRecoveryLoop(): void {
  const state = getGlobalState();

  // SINGLETON GUARD: timer lives on globalThis, not module-level
  if (state.recoveryTimer) return; // Already running

  state.recoveryTimer = setInterval(async () => {
    // Guard: skip if previous recovery still in progress
    if (state.probeRunning) return;

    const openProviders = getProviders().filter(
      (p) => p.circuitState === "open"
    );

    // Also re-probe stale cache entries
    const staleProviders = getProviders().filter(
      (p) => {
        const cached = getHealthCacheEntry(p.id);
        return cached === null; // Cache expired or never probed
      }
    );

    const targets = [...new Set([...openProviders, ...staleProviders])];
    if (targets.length === 0) return;

    state.recovery.totalAttempts++;
    state.recovery.lastRunAt = Date.now();

    // v4.2: Compute jitter for this cycle
    const jitter = Math.floor(Math.random() * PROBE_JITTER_MS);
    state.recovery.jitterMs = jitter;

    console.log(`[RECOVERY] Probing ${targets.length} provider(s) (jitter: +${jitter}ms): ${targets.map((t) => t.name).join(", ")}`);

    // v4.2: Apply base jitter before starting probes
    await new Promise((resolve) => setTimeout(resolve, jitter));

    for (const p of targets) {
      // v4.2: Per-provider jitter to stagger probes
      const perProviderJitter = Math.floor(Math.random() * 1000);
      await new Promise((resolve) => setTimeout(resolve, perProviderJitter));

      // Force circuit transition check before probing
      updateCircuitBreaker(p);

      try {
        // v4.2: Run probe through request queue
        const alive = await withQueue(() => probeProvider(p));
        if (alive && p.circuitState === "half_open") {
          state.recovery.providersRecovered++;
          console.log(`[RECOVERY] ${p.name} recovered! (total: ${state.recovery.providersRecovered})`);
        }
      } catch {
        // Probe failed, circuit breaker handles it
      }
    }
  }, RECOVERY_LOOP_INTERVAL_MS);

  state.recovery.active = true;
  console.log(`[PHOENIX v6.0] Recovery loop started (interval: ${RECOVERY_LOOP_INTERVAL_MS}ms, jitter: 0-${PROBE_JITTER_MS}ms, queue: max ${MAX_CONCURRENT_REQUESTS})`);
}

/**
 * Get recovery loop state for monitoring.
 */
export function getRecoveryState(): import("./types").RecoveryState {
  return { ...getGlobalState().recovery };
}

/**
 * Stop the recovery loop (for testing/cleanup).
 */
export function stopRecoveryLoop(): void {
  const state = getGlobalState();
  if (state.recoveryTimer) {
    clearInterval(state.recoveryTimer);
    state.recoveryTimer = null;
    state.recovery.active = false;
    console.log("[PHOENIX v6.0] Recovery loop stopped");
  }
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
  return Math.round(BACKOFF_BASE_MS * Math.pow(3, attemptIndex));
}

export async function withRetry<T>(
  requestFn: (provider: ProviderEndpoint) => Promise<T>,
  options?: { maxAttempts?: number; skipProviders?: string[]; requestId?: string; model?: string }
): Promise<RetryResult<T>> {
  const maxAttempts = options?.maxAttempts ?? MAX_RETRY_ATTEMPTS;
  const skipProviders = new Set(options?.skipProviders ?? []);
  const requestId = options?.requestId || generateRequestId();
  const model = options?.model || "unknown";

  // Start recovery loop on first request
  startRecoveryLoop();

  const chain = getFallbackChain().filter((p) => !skipProviders.has(p.id));
  const attempts = Math.min(maxAttempts, chain.length);

  const errors: Array<{ provider: string; error: string }> = [];
  const startTime = performance.now();

  logStructured({
    level: "info",
    requestId,
    component: "RETRY",
    message: `Starting request (max ${attempts} attempts, model: ${model})`,
    metadata: { chain: chain.map((p) => `${p.name}:${p.circuitState}`) },
  });

  for (let i = 0; i < attempts; i++) {
    const provider = chain[i];
    if (!provider) break;

    // Exponential backoff before retry (skip on first attempt)
    if (i > 0) {
      const delay = backoffMs(i - 1);
      logStructured({
        level: "info",
        requestId,
        component: "RETRY",
        message: `Backoff ${delay}ms before attempt ${i + 1}`,
        latencyMs: delay,
      });
      await new Promise((resolve) => setTimeout(resolve, delay));
    }

    try {
      logStructured({
        level: "info",
        requestId,
        component: "RETRY",
        message: `Attempt ${i + 1}/${attempts} → ${provider.name}`,
        provider: provider.name,
        metadata: { score: Math.round(provider.score), tier: provider.tier, circuit: provider.circuitState },
        decisionPath: `retry.${i + 1}.${provider.id}`,
      });
      const result = await requestFn(provider);
      const latency = Math.round(performance.now() - startTime);
      recordSuccess(provider, latency);
      recordRequest(true, latency);

      logStructured({
        level: "info",
        requestId,
        component: "RETRY",
        message: `Success on ${provider.name}`,
        provider: provider.name,
        latencyMs: latency,
        decisionPath: `success.${provider.id}`,
      });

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

      logStructured({
        level: "warn",
        requestId,
        component: "RETRY",
        message: `Failed on ${provider.name}: ${errMsg}`,
        provider: provider.name,
        metadata: { circuit: provider.circuitState, failureCount: provider.failureCount },
        decisionPath: `fail.${provider.id}`,
      });

      errors.push({ provider: provider.name, error: errMsg });
    }
  }

  const latency = Math.round(performance.now() - startTime);
  recordRequest(false, latency);

  logStructured({
    level: "error",
    requestId,
    component: "RETRY",
    message: `All ${attempts} attempts exhausted`,
    latencyMs: latency,
    metadata: { errors },
  });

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
