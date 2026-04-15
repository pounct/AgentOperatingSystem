/**
 * Phoenix Signal Layer — Types
 *
 * Unified signal taxonomy for the entire platform.
 * Every observable event passes through this layer.
 *
 * Signal Hierarchy:
 *   OPERATIONAL → expected runtime states (all providers down, cooldown active)
 *   WARN        → anomalies (degraded performance, near-threshold)
 *   ERROR       → system bugs (unexpected failures, crashes)
 *   CRITICAL    → escalated (persistent warnings that became critical)
 *
 * v1.0 — TTL dedup, health correlation, progressive escalation
 */

// ─── Severity ──────────────────────────────────────────────────

/** Signal severity levels — ordered from least to most severe */
export type SignalSeverity = "operational" | "warn" | "error" | "critical";

/** Numeric mapping for severity comparison */
export const SEVERITY_RANK: Record<SignalSeverity, number> = {
  operational: 0,
  warn: 1,
  error: 2,
  critical: 3,
};

// ─── Category ──────────────────────────────────────────────────

/** Signal origin category */
export type SignalCategory =
  | "semantic"      // API contract / data validation
  | "health"        // System health score / provider status
  | "policy"        // Adaptive policy decisions
  | "recovery"      // Circuit breaker / recovery loop
  | "execution"     // Agent execution lifecycle
  | "infrastructure" // Kernel, scheduler, supervisor
  | "external";     // Third-party / network issues

// ─── Escalation ────────────────────────────────────────────────

/** How a signal can escalate over time */
export interface EscalationRule {
  /** Time in ms before severity bumps one level */
  escalateAfterMs: number;
  /** Maximum severity this rule can reach */
  maxSeverity: SignalSeverity;
  /** Custom message when escalated (optional) */
  escalatedMessage?: string;
}

/** Per-rule escalation configuration */
export interface EscalationConfig {
  /** Whether escalation is enabled */
  enabled: boolean;
  /** Rules keyed by signal dedup key (contract/rule) */
  rules: Record<string, EscalationRule>;
  /** Default escalation for unconfigured signals */
  defaultRule: EscalationRule;
}

// ─── TTL Deduplication ─────────────────────────────────────────

/** TTL deduplication entry */
export interface DedupEntry {
  /** First seen timestamp */
  firstSeenAt: number;
  /** Last logged timestamp */
  lastLoggedAt: number;
  /** How many times this signal has been seen (suppressed) */
  occurrenceCount: number;
  /** Current escalation level */
  currentSeverity: SignalSeverity;
  /** Whether this signal has been resolved */
  resolved: boolean;
}

// ─── System Event ──────────────────────────────────────────────

/** The core signal emitted through the unified signal layer */
export interface SystemEvent {
  /** Unique event ID */
  id: string;
  /** When the event was created */
  timestamp: number;
  /** Signal category */
  category: SignalCategory;
  /** Contract/source name (e.g. "HealthResponse", "CircuitBreaker") */
  source: string;
  /** Rule/trigger name (e.g. "all_providers_dead", "backoff_threshold") */
  rule: string;
  /** Human-readable message */
  message: string;
  /** Current severity (may have been escalated) */
  severity: SignalSeverity;
  /** Original severity before escalation */
  baseSeverity: SignalSeverity;
  /** System health score at time of event (0-100) */
  healthScore: number;
  /** Additional context (provider name, duration, count, etc.) */
  context?: Record<string, unknown>;
  /** Number of times this signal was suppressed before this emission */
  suppressedCount: number;
  /** How long the signal has been active (ms), 0 on first occurrence */
  activeDurationMs: number;
  /** Whether this signal resolved a previous one */
  isResolution: boolean;
}

// ─── Signal Bus State ──────────────────────────────────────────

/** Snapshot of the signal bus for API / dashboard */
export interface SignalBusSnapshot {
  /** Total events emitted */
  totalEventsEmitted: number;
  /** Total events suppressed by dedup */
  totalEventsSuppressed: number;
  /** Currently active (unresolved) signals */
  activeSignals: number;
  /** Signal ring buffer size */
  bufferSize: number;
  /** Dedup cache entries */
  dedupEntries: number;
  /** Top active signals by occurrence */
  topActiveSignals: Array<{
    source: string;
    rule: string;
    severity: SignalSeverity;
    occurrenceCount: number;
    activeDurationMs: number;
  }>;
}

// ─── Signal Bus Config ─────────────────────────────────────────

export interface SignalBusConfig {
  /** Ring buffer capacity (default: 200) */
  maxBufferSize: number;
  /** TTL in ms for dedup — re-log after this (default: 60_000 = 1 min) */
  dedupTtlMs: number;
  /** Maximum dedup entries (default: 100) */
  maxDedupEntries: number;
  /** Escalation configuration */
  escalation: EscalationConfig;
  /** Whether to output to console (default: true) */
  consoleOutput: boolean;
}

/** Default configuration */
export const DEFAULT_SIGNAL_BUS_CONFIG: SignalBusConfig = {
  maxBufferSize: 200,
  dedupTtlMs: 60_000,
  maxDedupEntries: 100,
  escalation: {
    enabled: true,
    rules: {
      // all_providers_dead: warn → critical after 2 minutes
      "HealthResponse/all_providers_dead": {
        escalateAfterMs: 120_000,
        maxSeverity: "critical",
        escalatedMessage: "EXTENDED OUTAGE — all providers dead for over 2 minutes",
      },
      // single_provider_down: operational → warn after 5 minutes
      "HealthResponse/single_provider_down": {
        escalateAfterMs: 300_000,
        maxSeverity: "warn",
      },
      // high_latency: operational → warn after 3 minutes
      "Performance/high_latency": {
        escalateAfterMs: 180_000,
        maxSeverity: "warn",
      },
      // recovery_loop_error: warn → error after 5 minutes
      "Recovery/loop_error": {
        escalateAfterMs: 300_000,
        maxSeverity: "error",
      },
    },
    defaultRule: {
      escalateAfterMs: 300_000, // 5 minutes
      maxSeverity: "warn",
    },
  },
  consoleOutput: true,
};

// ─── Emit Options ──────────────────────────────────────────────

export interface SignalEmitOptions {
  /** Override the category (default: derived from source) */
  category?: SignalCategory;
  /** Override severity (default: derived from rule) */
  severity?: SignalSeverity;
  /** Health score at time of event (0-100) */
  healthScore?: number;
  /** Additional context data */
  context?: Record<string, unknown>;
  /** Mark this as a resolution event */
  isResolution?: boolean;
}
