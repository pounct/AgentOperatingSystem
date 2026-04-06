/**
 * Phoenix LLM Gateway API Service
 *
 * All API calls route through the built-in Next.js gateway at /api/gateway/*
 * The gateway uses the provider adapter layer for all data.
 *
 * Architecture:
 *   Client (phoenix-api.ts) → Next.js API Routes → Provider Adapter → External Providers
 */

// ============================================================
// Types — must match API route responses exactly
// ============================================================

export interface HealthResponse {
  status: string;
  provider: string;
  version: string;
  uptime_seconds: number;
  providers: ProviderHealthDTO[];
  summary: {
    total_providers: number;
    alive_providers: number;
    total_models: number;
  };
  metrics?: {
    total_requests: number;
    success_rate: string;
    avg_latency_ms: number;
    health_cache: {
      size: number;
      ttl_ms: number;
    };
    recovery_loop?: {
      active: boolean;
      interval_ms: number;
      last_run: number;
      open_providers_recovered: number;
      jitter_ms: number;
    };
    request_queue?: {
      maxConcurrency: number;
      activeRequests: number;
      queuedRequests: number;
      totalProcessed: number;
      totalQueued: number;
      peakQueue: number;
    };
  };
}

export interface ProviderHealthDTO {
  name: string;
  url?: string;
  available: boolean;
  latency_ms?: number;
  circuit_state?: "open" | "closed" | "half_open";
  score?: number;
  confidence?: number;
  tier?: string;
  models_available?: number;
}

export function isProviderDTO(provider: unknown): provider is ProviderHealthDTO {
  return typeof provider === "object" && provider !== null && "name" in provider;
}

export interface Provider {
  name: string;
  description: string;
  models_count: number;
  available: boolean;
  latency: number;
  score?: number;
  confidence?: {
    score: number;
    recent_success_rate: string;
    global_success_rate: string;
    latency_stability: string;
    uptime: string;
  };
  circuit_state?: string;
  circuit_history?: {
    open_count: number;
    recovery_count: number;
    total_open_time_ms: number;
  };
  tier?: string;
  health_cached?: boolean;
  is_last_resort?: boolean;
}

export interface ProvidersStatusResponse {
  providers: Provider[];
  active_provider: string | null;
  fallback_chain: string[];
  total_models: number;
  recovery?: {
    active: boolean;
    interval_ms: number;
    last_run: number;
    providers_recovered: number;
    total_attempts: number;
    jitter_ms: number;
  };
  request_queue?: {
    maxConcurrency: number;
    activeRequests: number;
    queuedRequests: number;
    totalProcessed: number;
    totalQueued: number;
    peakQueue: number;
  };
  metrics?: {
    total_requests: number;
    success_rate: string;
    avg_latency_ms: number;
  };
}

export interface ModelInfo {
  id?: string;
  name: string;
  family: string;
  size: string;
  capabilities: string[];
  specialty: string;
  pricing: { input: number; output: number };
  providerId?: string;
}

export interface ModelsResponse {
  models: Record<string, string[]>;
  model_info?: Record<string, ModelInfo>;
  fallback_order: string[];
  total?: number;
}

export interface UsageByModel {
  input_tokens: number;
  output_tokens: number;
  cost: number;
  requests: number;
}

export interface UsageResponse {
  user: string;
  budget_limit: number;
  current_spend: number;
  remaining_budget: number;
  usage_by_model: Record<string, UsageByModel>;
  tier?: string;
  rate_limit?: string;
}

export interface GenerateResponse {
  response: string;
  latency_ms: number;
  cached: boolean;
  model: string;
  provider: string;
  request_id: string;
  usage: {
    input_tokens: number;
    output_tokens: number;
  };
  cost: number;
}

export interface ErrorResponse {
  error: {
    code: string;
    message: string;
    details: unknown;
    request_id: string;
  };
}

// ============================================================
// API Fetch Wrapper
// ============================================================

async function phoenixFetch<T>(
  endpoint: string,
  options: RequestInit = {}
): Promise<{ data: T | null; error: ErrorResponse | null }> {
  try {
    const gatewayUrl = `/api/gateway${endpoint}`;
    const response = await fetch(gatewayUrl, {
      ...options,
      headers: {
        "Content-Type": "application/json",
        ...options.headers,
      },
    });

    const data = await response.json();

    if (!response.ok) {
      return { data: null, error: data as ErrorResponse };
    }

    return { data: data as T, error: null };
  } catch (err) {
    return {
      data: null,
      error: {
        error: {
          code: "NETWORK_ERROR",
          message: err instanceof Error ? err.message : "Network error",
          details: null,
          request_id: `err_${Date.now()}`,
        },
      },
    };
  }
}

// ============================================================
// API Methods
// ============================================================

export async function getHealth() {
  return phoenixFetch<HealthResponse>("/health");
}

export async function getProvidersStatus() {
  return phoenixFetch<ProvidersStatusResponse>("/providers/status");
}

export async function getModels() {
  return phoenixFetch<ModelsResponse>("/models");
}

export async function getUsage(apiKey: string) {
  return phoenixFetch<UsageResponse>("/usage", {
    headers: { "X-API-Key": apiKey },
  });
}

export async function generateText(
  apiKey: string,
  prompt: string,
  model: string = "llama3.2:3b"
) {
  return phoenixFetch<GenerateResponse>("/generate", {
    method: "POST",
    headers: { "X-API-Key": apiKey },
    body: JSON.stringify({ prompt, model }),
  });
}

// ============================================================
// Demo Configuration
// ============================================================

export const DEMO_API_KEYS = [
  { key: "free", name: "Free Tier (OllamaFreeAPI)", budget: 0 },
  { key: "demo_pro", name: "Demo Pro", budget: 50 },
  { key: "demo_enterprise", name: "Demo Enterprise", budget: 500 },
];

export const MODEL_PRICING: Record<string, { input: number; output: number; capabilities: string[]; specialty?: string }> = {
  // Free OllamaFreeAPI Models
  "llama3.2:3b": { input: 0, output: 0, capabilities: ["chat", "code", "fast", "json"], specialty: "fast" },
  "llama3.2:1b": { input: 0, output: 0, capabilities: ["chat", "fast", "json"], specialty: "fast" },
  "llama3.1:8b": { input: 0, output: 0, capabilities: ["chat", "code", "tools", "json"], specialty: "code" },
  "deepseek-r1:latest": { input: 0, output: 0, capabilities: ["reasoning", "chat", "code"], specialty: "reasoning" },
  "deepseek-r1:8b": { input: 0, output: 0, capabilities: ["reasoning", "chat", "code"], specialty: "reasoning" },
  "gpt-oss:20b": { input: 0, output: 0, capabilities: ["chat", "code", "reasoning"], specialty: "reasoning" },
  "mistral:latest": { input: 0, output: 0, capabilities: ["chat", "code", "fast"], specialty: "balanced" },
  "mistral:7b": { input: 0, output: 0, capabilities: ["chat", "code", "fast"], specialty: "balanced" },
  "mistral-nemo:custom": { input: 0, output: 0, capabilities: ["chat", "code", "reasoning"], specialty: "balanced" },
  "gemma2:9b": { input: 0, output: 0, capabilities: ["chat", "code"], specialty: "balanced" },
  "qwen2.5:14b": { input: 0, output: 0, capabilities: ["chat", "code", "reasoning", "multilingual"], specialty: "reasoning" },
  "smollm2:135m": { input: 0, output: 0, capabilities: ["chat", "fast"], specialty: "fast" },
  "bakllava:latest": { input: 0, output: 0, capabilities: ["vision", "chat"], specialty: "vision" },
  "phi4:latest": { input: 0, output: 0, capabilities: ["reasoning", "code", "chat"], specialty: "code" },
  // Premium Demo Models
  "gpt-4o": { input: 0.005, output: 0.015, capabilities: ["chat", "vision", "function-calling"] },
  "gpt-4-turbo": { input: 0.01, output: 0.03, capabilities: ["chat", "vision", "function-calling"] },
  "gpt-3.5-turbo": { input: 0.0005, output: 0.0015, capabilities: ["chat", "function-calling"] },
  "gpt-4o-mini": { input: 0.00015, output: 0.0006, capabilities: ["chat", "vision", "function-calling"] },
  "llama3.2:latest": { input: 0.0001, output: 0.0001, capabilities: ["chat", "code"] },
  "llama3.1:70b": { input: 0.0008, output: 0.0008, capabilities: ["chat", "code", "reasoning"] },
  "codellama:34b": { input: 0.0004, output: 0.0004, capabilities: ["code"] },
  "deepseek-coder:6.7b": { input: 0.0001, output: 0.0001, capabilities: ["code"] },
  "mixtral:8x7b": { input: 0.0006, output: 0.0006, capabilities: ["chat", "code", "reasoning"] },
};
