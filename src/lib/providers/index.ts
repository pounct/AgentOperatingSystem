/**
 * Phoenix Provider Adapter — Index v6.0
 *
 * Central export point for all provider adapters.
 * Currently: OllamaFreeAPI only.
 * Future: OpenRouter, Local Ollama, vLLM, etc.
 *
 * v6.0 Agent Runtime Exports:
 *   - Structured logging with request IDs and decision paths
 *   - Cost tracking (per-model, per-provider token accumulation)
 *   - Enhanced smart routing with cost awareness
 *
 * v4.2 Traffic Control Exports:
 *   - Request queue (semaphore-based concurrency limiter)
 *   - Probe jitter (thundering herd prevention)
 *   - Queue stats (real-time concurrency metrics)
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
  MAX_CONCURRENT_REQUESTS,
  PROBE_JITTER_MS,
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

  // Request queue / traffic control (v4.2)
  withQueue,
  getQueueStats,

  // Structured logging (v5)
  generateRequestId,
  logStructured,
  getStructuredLog,
  clearStructuredLog,

  // Cost tracking (v5)
  recordCost,
  getCostTracker,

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
  RequestQueueStats,
} from "./types";

// Re-export types defined in ollama-free.ts (not types.ts)
export type { StructuredLogEntry, CostTracker } from "./ollama-free";
