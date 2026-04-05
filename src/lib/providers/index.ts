/**
 * Phoenix Provider Adapter — Index v4
 *
 * Central export point for all provider adapters.
 * Currently: OllamaFreeAPI only.
 * Future: OpenRouter, Local Ollama, vLLM, etc.
 *
 * v4 Exports:
 *   - Full circuit breaker state machine (CLOSED ↔ OPEN ↔ HALF_OPEN)
 *   - Provider tier system (free/cheap/premium/local)
 *   - Confidence score (self-optimizing composite)
 *   - Background health recovery loop
 *   - Latency measurement with performance.now()
 *   - Last resort provider support
 *   - Circuit breaker history tracking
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
  RECOVERY_LOOP_INTERVAL_MS,
  MAX_RECENT_LATENCIES,
  TIER_PRIORITY,

  // Static model registry
  AVAILABLE_MODELS,

  // Circuit breaker (full state machine)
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

  // Background recovery loop (v4)
  startRecoveryLoop,
  stopRecoveryLoop,
  getRecoveryState,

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
  ProviderTier,
  ConfidenceScore,
  CircuitBreakerHistory,
  TaskType,
  SmartRouteResult,
  RetryResult,
  HealthCacheStats,
  RequestMetrics,
  RecoveryState,
} from "./types";
