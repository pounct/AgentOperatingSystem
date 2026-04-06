/**
 * Phoenix Provider Adapter Layer — Unified Types v4.2
 *
 * Architecture:
 *   Gateway (provider abstraction only) → Phoenix (orchestration brain) → UI
 *
 * v4.2 Traffic Control Additions:
 *   - RequestQueueStats: concurrency limiter metrics
 *   - RecoveryState: now includes jitter tracking
 *
 * v4 Additions:
 *   - ProviderTier: free/cheap/premium/local routing
 *   - ConfidenceScore: self-optimizing provider scoring
 *   - RecoveryState: background health recovery tracking
 *   - CircuitBreakerHistory: per-provider circuit state transitions
 */

// ============================================================
// Provider Types
// ============================================================

export type CircuitState = "closed" | "open" | "half_open";

export type ProviderTier = "free" | "cheap" | "premium" | "local";

export type TierPriority = Record<ProviderTier, number>;

export interface ConfidenceScore {
  /** Composite confidence 0-100 */
  score: number;
  /** Recent success rate (last 10 requests) */
  recentSuccessRate: number;
  /** Global historical success rate */
  globalSuccessRate: number;
  /** Latency stability (standard deviation of recent latencies) */
  latencyStability: number;
  /** Uptime percentage */
  uptime: number;
  /** Weighted components for debugging */
  breakdown: {
    recentWeight: number;   // 0-40 points
    globalWeight: number;   // 0-30 points
    stabilityWeight: number; // 0-20 points
    uptimeWeight: number;   // 0-10 points
  };
}

export interface CircuitBreakerHistory {
  /** Timestamp of last state transition */
  lastTransitionAt: number;
  /** Previous state */
  previousState: CircuitState;
  /** Total times this provider has been opened */
  openCount: number;
  /** Total times this provider has recovered */
  recoveryCount: number;
  /** Total time spent in OPEN state (ms) */
  totalOpenTimeMs: number;
}

export interface ProviderEndpoint {
  id: string;
  name: string;
  url: string;
  tier: ProviderTier;
  circuitState: CircuitState;
  failureCount: number;
  lastFailureAt: number;
  successCount: number;
  avgLatencyMs: number;
  score: number;
  timeoutMs?: number;
  confidence: ConfidenceScore;
  circuitHistory: CircuitBreakerHistory;
  /** Recent latency samples for stability calculation (ring buffer) */
  recentLatencies: number[];
  /** Whether this is a last resort provider */
  isLastResort?: boolean;
}

// ============================================================
// Task Types — for intelligent model routing
// ============================================================

export type TaskType =
  | "reasoning"      // Complex logic, math, analysis
  | "code"           // Programming, debugging
  | "vision"         // Image understanding
  | "chat"           // General conversation
  | "fast"           // Quick responses, simple queries
  | "creative";      // Writing, brainstorming

// ============================================================
// Model Types (OpenAI-compatible)
// ============================================================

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
    confidence: ConfidenceScore;
    circuit_state: CircuitState;
    tier: ProviderTier;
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
    confidence: number;
    tier: ProviderTier;
    models_available: number;
  }>;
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
    recovery_loop: {
      active: boolean;
      interval_ms: number;
      last_run: number;
      open_providers_recovered: number;
    };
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

// ============================================================
// Routing & Retry Types
// ============================================================

export interface SmartRouteResult {
  model: string;
  task: string;
  confidence: string;
}

export interface RetryResult<T> {
  success: boolean;
  data: T | null;
  provider: ProviderEndpoint | null;
  attempts: number;
  errors: Array<{ provider: string; error: string }>;
  latencyMs: number;
}

export interface HealthCacheStats {
  size: number;
  ttlMs: number;
  entries: Array<{
    providerId: string;
    alive: boolean;
    latencyMs: number;
    ageMs: number;
    stale: boolean;
  }>;
}

export interface RequestMetrics {
  totalRequests: number;
  successfulRequests: number;
  failedRequests: number;
  totalLatencyMs: number;
  lastRequestAt: number;
  avgLatencyMs: number;
  successRate: string;
}

// ============================================================
// Recovery Types (v4 — background health recovery)
// ============================================================

export interface RecoveryState {
  /** Whether the recovery loop is running */
  active: boolean;
  /** Recovery interval in ms */
  intervalMs: number;
  /** Timestamp of last recovery check */
  lastRunAt: number;
  /** Number of providers recovered from OPEN → CLOSED */
  providersRecovered: number;
  /** Total recovery attempts */
  totalAttempts: number;
  /** Last probe jitter delay in ms (0-5000) */
  jitterMs: number;
}

// ============================================================
// Request Queue Types (v4.2 — Traffic Control)
// ============================================================

export interface RequestQueueStats {
  /** Maximum concurrent requests */
  maxConcurrency: number;
  /** Currently active (in-flight) requests */
  activeRequests: number;
  /** Currently queued (waiting) requests */
  queuedRequests: number;
  /** Total requests processed through the queue */
  totalProcessed: number;
  /** Total requests that had to wait in queue */
  totalQueued: number;
  /** Peak queue depth ever observed */
  peakQueue: number;
}
