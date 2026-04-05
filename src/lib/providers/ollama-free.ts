/**
 * Phoenix Provider Adapter — OllamaFreeAPI
 *
 * Abstracts the OllamaFreeAPI provider behind a unified interface.
 * Handles: circuit breaker, scoring, health probing, model registry.
 *
 * Port: 8010 (mini-service, optional — Phoenix uses in-memory fallback)
 */

import type { ProviderEndpoint, ProviderModel } from "./types";

// ============================================================
// Circuit Breaker Constants
// ============================================================

export const CIRCUIT_BREAKER_THRESHOLD = 3;
export const CIRCUIT_BREAKER_RESET_MS = 30000;
export const HEALTH_CHECK_TIMEOUT_MS = 4000;
export const REQUEST_TIMEOUT_MS = 60000;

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

// ============================================================
// Provider Health Prober
// ============================================================

export async function probeProvider(p: ProviderEndpoint): Promise<boolean> {
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), HEALTH_CHECK_TIMEOUT_MS);
    const start = Date.now();
    const res = await fetch(`${p.url}/api/tags`, { signal: controller.signal });
    clearTimeout(timeout);
    const latency = Date.now() - start;
    if (res.ok) {
      recordSuccess(p, latency);
      return true;
    }
    recordFailure(p);
    return false;
  } catch {
    recordFailure(p);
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
