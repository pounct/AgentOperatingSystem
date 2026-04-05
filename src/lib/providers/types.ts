/**
 * Phoenix Provider Adapter Layer — Unified Types
 *
 * Architecture:
 *   Gateway (provider abstraction only) → Phoenix (orchestration brain) → UI
 *
 * All providers expose the same interface through these types.
 */

// ============================================================
// Provider Types
// ============================================================

export type CircuitState = "closed" | "open" | "half_open";

export interface ProviderEndpoint {
  id: string;
  name: string;
  url: string;
  circuitState: CircuitState;
  failureCount: number;
  lastFailureAt: number;
  successCount: number;
  avgLatencyMs: number;
  score: number;
}

// ============================================================
// Model Types (OpenAI-compatible)
// ============================================================

export interface ModelCapabilities {
  chat: boolean;
  code: boolean;
  reasoning: boolean;
  vision: boolean;
  fast: boolean;
  json: boolean;
  tools: boolean;
  multilingual: boolean;
  [key: string]: boolean;
}

export interface ProviderModel {
  id: string;
  name: string;
  family: string;
  size: string;
  capabilities: string[];
  specialty: string;
  pricing: { input: number; output: number };
  providerId: string;
}

/**
 * OpenAI-compatible model list response
 * Format: { object: "list", data: [...] }
 */
export interface OpenAIModelsResponse {
  object: "list";
  data: OpenAIModel[];
}

export interface OpenAIModel {
  id: string;
  object: "model";
  owned_by: string;
  permission: unknown[];
  created?: number;
}

// ============================================================
// Unified API Response Types (Gateway → Phoenix)
// ============================================================

/**
 * GET /models response — used by Phoenix frontend
 */
export interface ModelsResponse {
  models: Record<string, string[]>;
  model_info: Record<string, ProviderModel>;
  fallback_order: string[];
  total: number;
}

/**
 * GET /providers/status response
 */
export interface ProvidersStatusResponse {
  providers: Array<{
    name: string;
    description: string;
    models_count: number;
    available: boolean;
    latency: number;
    score: number;
    circuit_state: CircuitState;
  }>;
  active_provider: string | null;
  fallback_chain: string[];
  total_models: number;
}

/**
 * GET /health response
 */
export interface HealthResponse {
  status: string;
  provider: string;
  version: string;
  uptime_seconds: number;
  providers: Array<{
    name: string;
    url: string;
    available: boolean;
    latency_ms: number;
    circuit_state: CircuitState;
    score: number;
    models_available: number;
  }>;
  summary: {
    total_providers: number;
    alive_providers: number;
    total_models: number;
  };
}

/**
 * GET /usage response
 */
export interface UsageResponse {
  user: string;
  budget_limit: number;
  current_spend: number;
  remaining_budget: number;
  usage_by_model: Record<string, {
    input_tokens: number;
    output_tokens: number;
    cost: number;
    requests: number;
  }>;
  tier: string;
  rate_limit: string;
}
