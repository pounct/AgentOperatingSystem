/**
 * Phoenix Provider Adapter — Index v2
 *
 * Central export point for all provider adapters.
 * Currently: OllamaFreeAPI only.
 * Future: OpenRouter, Local Ollama, vLLM, etc.
 *
 * Architecture:
 *   Gateway = providers abstraction only
 *   Phoenix = orchestration brain
 *
 * v2 Exports:
 *   - Circuit breaker & scoring
 *   - Health cache (30s TTL)
 *   - Model router (task-based)
 *   - Retry with fallback chain
 *   - Request metrics
 */

export {
  // OllamaFreeAPI provider
  providerEndpoints,
  AVAILABLE_MODELS,
  gatewayStartTime,

  // Constants
  CIRCUIT_BREAKER_THRESHOLD,
  CIRCUIT_BREAKER_RESET_MS,
  HEALTH_CHECK_TIMEOUT_MS,
  REQUEST_TIMEOUT_MS,
  HEALTH_CACHE_TTL_MS,
  MAX_RETRY_ATTEMPTS,

  // Circuit breaker
  recordSuccess,
  recordFailure,
  findBestProvider,
  getFallbackChain,

  // Health probing (with cache)
  probeProvider,
  probeAllProviders,
  getHealthCacheEntry,
  setHealthCacheEntry,
  getHealthCacheStats,
  invalidateHealthCache,

  // Model routing
  selectModelForTask,
  detectTaskFromPrompt,
  smartRoute,

  // Retry with fallback
  withRetry,

  // Request metrics
  recordRequest,
  getRequestMetrics,

  // Helpers
  getModelsByProvider,
  getOpenAIModelsResponse,
} from "./ollama-free";

export type {
  ProviderEndpoint,
  ProviderModel,
  OpenAIModelsResponse,
  OpenAIModel,
  ModelsResponse,
  ProvidersStatusResponse,
  HealthResponse,
  UsageResponse,
  CircuitState,
  TaskType,
  SmartRouteResult,
  RetryResult,
  HealthCacheStats,
  RequestMetrics,
} from "./types";
