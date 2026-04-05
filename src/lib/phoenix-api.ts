/**
 * Phoenix LLM Gateway API Service
 * All API calls route through the built-in Next.js gateway at /api/gateway/*
 * No external port needed — the gateway runs as Next.js API routes.
 */

// Types
export interface HealthResponse {
  status: string;
  providers: string[] | ProviderHealthDTO[];
  version: string;
}

/**
 * Provider Health DTO - Clean separation between runtime and UI
 */
export interface ProviderHealthDTO {
  name: string;
  available: boolean;
  latency_ms?: number;
  circuit_state?: "open" | "closed" | "half_open";
  last_check?: string;
  models_available?: number;
}

/**
 * Type guard to check if provider is a DTO object
 */
export function isProviderDTO(provider: string | ProviderHealthDTO): provider is ProviderHealthDTO {
  return typeof provider === "object" && provider !== null;
}

/**
 * Get provider name from either string or DTO
 */
export function getProviderName(provider: string | ProviderHealthDTO): string {
  return isProviderDTO(provider) ? provider.name : provider;
}

export interface Provider {
  name: string;
  description: string;
  models_count: number;
  available: boolean;
  latency: number;
}

export interface ProvidersStatusResponse {
  providers: Provider[];
  fallback_chain: string[];
}

export interface ModelInfo {
  name: string;
  family: string;
  size: string;
  capabilities: string[];
  specialty: string;
  pricing: { input: number; output: number };
  provider?: string;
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
    details: unknown | null;
    request_id: string;
  };
}

/**
 * Phoenix API fetch wrapper
 * Routes through the built-in Next.js gateway at /api/gateway/*
 */
async function phoenixFetch<T>(
  endpoint: string,
  options: RequestInit = {}
): Promise<{ data: T | null; error: ErrorResponse | null }> {
  try {
    // Map the original endpoint paths to /api/gateway/* routes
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
          message: err instanceof Error ? err.message : "Network error occurred",
          details: null,
          request_id: `err_${Date.now()}`,
        },
      },
    };
  }
}

/**
 * Get API health status
 */
export async function getHealth(): Promise<{
  data: HealthResponse | null;
  error: ErrorResponse | null;
}> {
  return phoenixFetch<HealthResponse>("/health");
}

/**
 * Get all providers status
 */
export async function getProvidersStatus(): Promise<{
  data: ProvidersStatusResponse | null;
  error: ErrorResponse | null;
}> {
  return phoenixFetch<ProvidersStatusResponse>("/providers/status");
}

/**
 * Get all available models
 */
export async function getModels(): Promise<{
  data: ModelsResponse | null;
  error: ErrorResponse | null;
}> {
  return phoenixFetch<ModelsResponse>("/models");
}

/**
 * Get usage statistics for an API key
 */
export async function getUsage(
  apiKey: string
): Promise<{ data: UsageResponse | null; error: ErrorResponse | null }> {
  return phoenixFetch<UsageResponse>("/usage", {
    headers: {
      "X-API-Key": apiKey,
    },
  });
}

/**
 * Generate text using the Phoenix API
 */
export async function generateText(
  apiKey: string,
  prompt: string,
  model: string = "llama3.2:latest"
): Promise<{ data: GenerateResponse | null; error: ErrorResponse | null }> {
  return phoenixFetch<GenerateResponse>("/generate", {
    method: "POST",
    headers: {
      "X-API-Key": apiKey,
    },
    body: JSON.stringify({ prompt, model }),
  });
}

/**
 * Demo API keys with their budget limits
 */
export const DEMO_API_KEYS = [
  { key: "free", name: "Free Tier (OllamaFreeAPI)", budget: 0 },
  { key: "demo_pro", name: "Demo Pro", budget: 50 },
  { key: "demo_enterprise", name: "Demo Enterprise", budget: 500 },
];

// Model pricing per 1K tokens
// Includes all free OllamaFreeAPI models + premium demo models
export const MODEL_PRICING: Record<string, { input: number; output: number; capabilities: string[]; specialty?: string }> = {
  // === FREE OllamaFreeAPI Models ===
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
  // === Premium Demo Models ===
  "gpt-4o": { input: 0.005, output: 0.015, capabilities: ["chat", "vision", "function-calling"] },
  "gpt-4-turbo": { input: 0.01, output: 0.03, capabilities: ["chat", "vision", "function-calling"] },
  "gpt-3.5-turbo": { input: 0.0005, output: 0.0015, capabilities: ["chat", "function-calling"] },
  "gpt-4o-mini": { input: 0.00015, output: 0.0006, capabilities: ["chat", "vision", "function-calling"] },
  "llama3.2:latest": { input: 0.0001, output: 0.0001, capabilities: ["chat", "code"] },
  "llama3.1:70b": { input: 0.0008, output: 0.0008, capabilities: ["chat", "code", "reasoning"] },
  "codellama:34b": { input: 0.0004, output: 0.0004, capabilities: ["code"] },
  "codellama:7b": { input: 0.0001, output: 0.0001, capabilities: ["code"] },
  "deepseek-coder:6.7b": { input: 0.0001, output: 0.0001, capabilities: ["code"] },
  "deepseek-coder:33b": { input: 0.0003, output: 0.0003, capabilities: ["code"] },
  "phi3:mini": { input: 0.0001, output: 0.0001, capabilities: ["chat", "code"] },
  "phi3:medium": { input: 0.0002, output: 0.0002, capabilities: ["chat", "code"] },
  "gemma2:27b": { input: 0.0003, output: 0.0003, capabilities: ["chat", "reasoning"] },
  "qwen2:7b": { input: 0.0001, output: 0.0001, capabilities: ["chat", "multilingual"] },
  "qwen2:72b": { input: 0.0006, output: 0.0006, capabilities: ["chat", "reasoning", "multilingual"] },
  "mixtral:8x7b": { input: 0.0006, output: 0.0006, capabilities: ["chat", "code", "reasoning"] },
  "mixtral:8x22b": { input: 0.0012, output: 0.0012, capabilities: ["chat", "code", "reasoning"] },
};
