/**
 * Phoenix Provider Adapter — Index v3
 *
 * Central export point for all provider adapters.
 * Currently: OllamaFreeAPI only.
 * Future: OpenRouter, Local Ollama, vLLM, etc.
 *
 * v3 Exports:
 *   - globalThis singleton for metrics + state (survives hot reload)
 *   - Dynamic provider scoring (composite formula)
 *   - Health cache with auto-probe
 *   - Exponential backoff on retry
 *   - Model router (task-based)
 *   - Circuit breaker with proper state transitions
 */

export {
  // Direct state accessors (globalThis-backed)
  getProviders,
  getGatewayStartTime,

  // Backward-compatible (Proxy-backed)
  providerEndpoints,

  // Constants
  CIRCUIT_BREAKER_THRESHOLD,
  CIRCUIT_BREAKER_RESET_MS,
  HEALTH_CHECK_TIMEOUT_MS,
  REQUEST_TIMEOUT_MS,
  HEALTH_CACHE_TTL_MS,
  MAX_RETRY_ATTEMPTS,
  BACKOFF_BASE_MS,

  // Static model registry
  AVAILABLE_MODELS,

  // Circuit breaker
  recordSuccess,
  recordFailure,
  findBestProvider,
  getFallbackChain,

  // Health probing (with cache + auto-probe)
  probeProvider,
  probeAllProviders,
  ensureProvidersProbed,
  getHealthCacheEntry,
  setHealthCacheEntry,
  getHealthCacheStats,
  invalidateHealthCache,

  // Model routing
  selectModelForTask,
  detectTaskFromPrompt,
  smartRoute,

  // Retry with fallback + exponential backoff
  withRetry,

  // Request metrics (globalThis singleton)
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
