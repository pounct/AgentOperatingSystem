/**
 * Phoenix LLM Gateway — Shared Model Registry, Provider Endpoints & Circuit Breaker
 *
 * This module holds all in-memory state for the gateway.
 * Uses mutable module-scope state (server-side only, safe in Node.js).
 */

// ============================================================
// Types
// ============================================================

export interface ProviderEndpoint {
  url: string;
  name: string;
  circuitState: "closed" | "open" | "half_open";
  failureCount: number;
  lastFailureAt: number;
  successCount: number;
  avgLatencyMs: number;
  score: number;
}

export interface ModelInfo {
  name: string;
  family: string;
  size: string;
  capabilities: string[];
  specialty: string;
  pricing: { input: number; output: number };
}

// ============================================================
// Constants
// ============================================================

export const CIRCUIT_BREAKER_THRESHOLD = 3;
export const CIRCUIT_BREAKER_RESET_MS = 30000; // 30s cooldown
export const HEALTH_CHECK_TIMEOUT_MS = 4000;
export const REQUEST_TIMEOUT_MS = 60000;

// ============================================================
// Provider Registry — mutable module-level state
// ============================================================

export const providerEndpoints: ProviderEndpoint[] = [
  {
    url: "https://ollama-free-api.vercel.app",
    name: "Vercel Free",
    circuitState: "closed",
    failureCount: 0,
    lastFailureAt: 0,
    successCount: 0,
    avgLatencyMs: 0,
    score: 100,
  },
  {
    url: "https://ollamafreeapi-2.fly.dev",
    name: "Fly.io #2",
    circuitState: "closed",
    failureCount: 0,
    lastFailureAt: 0,
    successCount: 0,
    avgLatencyMs: 0,
    score: 90,
  },
  {
    url: "https://ollamafreeapi.fly.dev",
    name: "Fly.io #1",
    circuitState: "closed",
    failureCount: 0,
    lastFailureAt: 0,
    successCount: 0,
    avgLatencyMs: 0,
    score: 80,
  },
];

// ============================================================
// Model Registry
// ============================================================

export const AVAILABLE_MODELS: Record<string, ModelInfo> = {
  "llama3.2:3b": {
    name: "LLaMA 3.2 3B",
    family: "llama",
    size: "3B",
    capabilities: ["chat", "code", "fast", "json"],
    specialty: "fast",
    pricing: { input: 0, output: 0 },
  },
  "llama3.2:1b": {
    name: "LLaMA 3.2 1B",
    family: "llama",
    size: "1B",
    capabilities: ["chat", "fast", "json"],
    specialty: "fast",
    pricing: { input: 0, output: 0 },
  },
  "deepseek-r1:latest": {
    name: "DeepSeek R1",
    family: "qwen",
    size: "7B",
    capabilities: ["reasoning", "chat", "code"],
    specialty: "reasoning",
    pricing: { input: 0, output: 0 },
  },
  "deepseek-r1:8b": {
    name: "DeepSeek R1 8B",
    family: "qwen",
    size: "8B",
    capabilities: ["reasoning", "chat", "code"],
    specialty: "reasoning",
    pricing: { input: 0, output: 0 },
  },
  "gpt-oss:20b": {
    name: "GPT-OSS 20B",
    family: "gemma",
    size: "20B",
    capabilities: ["chat", "code", "reasoning"],
    specialty: "reasoning",
    pricing: { input: 0, output: 0 },
  },
  "mistral:latest": {
    name: "Mistral Latest",
    family: "mistral",
    size: "7B",
    capabilities: ["chat", "code", "fast"],
    specialty: "balanced",
    pricing: { input: 0, output: 0 },
  },
  "mistral:7b": {
    name: "Mistral 7B",
    family: "mistral",
    size: "7B",
    capabilities: ["chat", "code", "fast"],
    specialty: "balanced",
    pricing: { input: 0, output: 0 },
  },
  "mistral-nemo:custom": {
    name: "Mistral Nemo 12B",
    family: "mistral",
    size: "12.2B",
    capabilities: ["chat", "code", "reasoning"],
    specialty: "balanced",
    pricing: { input: 0, output: 0 },
  },
  "gemma2:9b": {
    name: "Gemma 2 9B",
    family: "gemma",
    size: "9B",
    capabilities: ["chat", "code"],
    specialty: "balanced",
    pricing: { input: 0, output: 0 },
  },
  "qwen2.5:14b": {
    name: "Qwen 2.5 14B",
    family: "qwen",
    size: "14B",
    capabilities: ["chat", "code", "reasoning", "multilingual"],
    specialty: "reasoning",
    pricing: { input: 0, output: 0 },
  },
  "smollm2:135m": {
    name: "SmolLM2 135M",
    family: "smollm",
    size: "135M",
    capabilities: ["chat", "fast"],
    specialty: "fast",
    pricing: { input: 0, output: 0 },
  },
  "bakllava:latest": {
    name: "BakLLaVA",
    family: "llava",
    size: "7B",
    capabilities: ["vision", "chat"],
    specialty: "vision",
    pricing: { input: 0, output: 0 },
  },
  "phi4:latest": {
    name: "Phi-4",
    family: "phi",
    size: "14B",
    capabilities: ["reasoning", "code", "chat"],
    specialty: "code",
    pricing: { input: 0, output: 0 },
  },
  "llama3.1:8b": {
    name: "LLaMA 3.1 8B",
    family: "llama",
    size: "8B",
    capabilities: ["chat", "code", "tools", "json"],
    specialty: "code",
    pricing: { input: 0, output: 0 },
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

  // Transition from open → half_open after cooldown
  if (p.circuitState === "open") {
    if (Date.now() - p.lastFailureAt > CIRCUIT_BREAKER_RESET_MS) {
      p.circuitState = "half_open";
    }
  }

  // Transition to open if threshold exceeded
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
    // Try half_open providers as last resort
    const halfOpen = providerEndpoints.filter(
      (p) => p.circuitState === "half_open"
    );
    if (halfOpen.length > 0) return halfOpen[0];
    return null;
  }
  available.sort((a, b) => b.score - a.score);
  return available[0];
}
