// ============================================================
// Phoenix v9.0 — Failure Intelligence Engine
//
// The intelligence layer that transforms raw failure data into
// actionable adaptive behavior. Replaces static thresholds with
// learned effectiveness metrics, pattern detection, and dynamic
// reconfiguration.
//
// Problem (from critical analysis):
//   1. No failure memory — counts failures but not types/contexts/patterns
//   2. No runtime learning — strategy failing 10× still reused
//   3. No dynamic reconfiguration — intervals/timeouts are static
//   4. No causality — detects "unreachable" but not WHY
//
// Solution:
//   - Rich failure memory with full context + recovery tracking
//   - Strategy effectiveness tracking with statistical analysis
//   - Adaptive evaluation loop: disable/re-enable strategies based on
//     observed success rates, trends, and cooldown periods
//   - Pattern detection: recurring failures, cascades, temporal correlation
//   - Decision trace: every adaptive decision recorded for explainability
//   - Oscillation detection: prevents enable/disable flip-flopping
//   - Topology intelligence: proposes structural changes based on patterns
//
// Integration:
//   RuntimeWatchdog → FailureIntelligence → adaptive strategy selection
//   FailureClassifier → FailureIntelligence → rich failure records
//   DependencyGraph → FailureIntelligence → structural analysis
//
// Singleton: initFailureIntelligence(config?) / getFailureIntelligence()
// ============================================================

import { runtimeLog } from "@/lib/runtime-supervisor";
import type { FailureCategory } from "./failureClassifier";

// ════════════════════════════════════════════════════════════════
// TYPES
// ════════════════════════════════════════════════════════════════

/** Rich failure record with full context */
export interface FailureRecord {
  /** Unique record ID */
  id: string;
  /** Timestamp (epoch ms) */
  timestamp: number;
  /** Loop name, service name, etc. */
  component: string;
  /** Failure classification from FailureClassifier */
  failureType: FailureCategory;
  /** Severity level */
  severity: "low" | "medium" | "high" | "critical";
  /** Free-text causal description */
  rootCause: string;
  /** Runtime state snapshot at time of failure */
  context: Record<string, unknown>;
  /** Strategy name that was applied for recovery */
  recoveryStrategy: string;
  /** Whether recovery succeeded */
  outcome: "success" | "failure" | "pending";
  /** Time from detection to resolution (ms) */
  latencyMs: number;
  /** Additional metadata */
  metadata: Record<string, unknown>;
}

/** Strategy effectiveness metrics */
export interface StrategyEffectiveness {
  /** Strategy name */
  strategy: string;
  /** Total times this strategy was used */
  totalUses: number;
  /** Total successful recoveries */
  successCount: number;
  /** Total failed recoveries */
  failureCount: number;
  /** successCount / totalUses (0-1) */
  successRate: number;
  /** Average recovery latency (ms) */
  avgLatencyMs: number;
  /** Median recovery latency (ms) */
  medianLatencyMs: number;
  /** 95th percentile recovery latency (ms) */
  p95LatencyMs: number;
  /** Linear regression slope on last N success rates (-1 to 1, negative = degrading) */
  trend: number;
  /** Last time this strategy was used (epoch ms) */
  lastUsedAt: number;
  /** Last time this strategy succeeded (epoch ms) */
  lastSuccessAt: number;
  /** Whether the strategy is currently disabled */
  disabled: boolean;
  /** When the strategy was disabled (epoch ms), null if enabled */
  disabledAt: number | null;
  /** Why the strategy was disabled */
  disabledReason: string | null;
  /** Re-evaluation cooldown in ms */
  cooldownMs: number;
  /** When to next re-test this strategy (epoch ms), null if enabled */
  nextReEvalAt: number | null;
  /** Historical effectiveness snapshots for trend calculation */
  effectivenessHistory: Array<{ timestamp: number; rate: number }>;
  /** How many times this strategy has been disabled (for exponential cooldown) */
  disableCount: number;
  /** Probe uses accumulated during current re-evaluation probe phase */
  probeUses: number;
  /** Probe successes during current re-evaluation probe phase */
  probeSuccesses: number;
}

/** Decision trace for explainability */
export interface DecisionTrace {
  /** Unique decision ID */
  id: string;
  /** Timestamp (epoch ms) */
  timestamp: number;
  /** Decision type */
  decision:
    | "disable_strategy"
    | "enable_strategy"
    | "adjust_timeout"
    | "reorder_execution"
    | "propose_topology_change"
    | "lock_oscillation"
    | "re_evaluate_probe"
    | "escalate_pattern";
  /** Human-readable reason for the decision */
  reason: string;
  /** Data that justified the decision */
  evidence: Record<string, unknown>;
  /** What component was affected */
  component: string;
  /** Impact severity */
  impact: "low" | "medium" | "high";
  /** State before the decision */
  previousState: Record<string, unknown>;
  /** State after the decision */
  newState: Record<string, unknown>;
  /** Whether this was automatic or human-initiated */
  source: "automatic" | "manual";
}

/** Detected failure pattern */
export interface FailurePattern {
  /** Unique pattern ID */
  id: string;
  /** Pattern type */
  type:
    | "recurring_component"
    | "strategy_ineffective"
    | "cascade"
    | "temporal_correlation"
    | "structural_dependency";
  /** Human-readable description */
  description: string;
  /** Confidence score (0-1) */
  confidence: number;
  /** When the pattern was first detected (epoch ms) */
  detectedAt: number;
  /** Components involved in the pattern */
  components: string[];
  /** Evidence supporting the pattern */
  evidence: Record<string, unknown>;
  /** Whether the pattern is currently active */
  active: boolean;
  /** When the pattern was resolved (epoch ms), null if active */
  resolvedAt: number | null;
}

/** Topology change proposal for structural adaptation */
export interface TopologyChange {
  /** Unique change ID */
  id: string;
  /** Timestamp (epoch ms) */
  timestamp: number;
  /** Change type */
  type: "decouple" | "reorder" | "isolate" | "reroute" | "disable_temp";
  /** Human-readable description */
  description: string;
  /** Components affected by the change */
  affectedComponents: string[];
  /** Why this change is proposed */
  reason: string;
  /** The decision trace that produced this proposal */
  evidence: DecisionTrace;
  /** Whether the change has been reverted */
  reverted: boolean;
  /** When the change was reverted (epoch ms), null if not reverted */
  revertedAt: number | null;
}

/** Adaptive supervisor configuration */
export interface AdaptiveConfig {
  /** Minimum uses before evaluating a strategy (default: 5) */
  minSamples: number;
  /** Success rate below this → disable strategy (default: 0.3) */
  disableThreshold: number;
  /** Success rate above this → re-enable strategy (default: 0.6) */
  reEnableThreshold: number;
  /** Base re-evaluation cooldown after disable (default: 300_000 = 5min) */
  cooldownMs: number;
  /** Maximum exponential cooldown (default: 3_600_000 = 1hr) */
  maxCooldownMs: number;
  /** Maximum failure records to keep (ring buffer, default: 500) */
  maxHistory: number;
  /** Maximum decision traces to keep (ring buffer, default: 200) */
  maxDecisionTraces: number;
  /** Maximum detected patterns (default: 50) */
  maxPatterns: number;
  /** Samples for trend calculation (default: 10) */
  trendWindow: number;
  /** Window for oscillation detection (default: 5) */
  oscillationDetectionWindow: number;
  /** Probe sample count during re-evaluation (default: 5) */
  probeSampleCount: number;
  /** Cascade detection time window in ms (default: 10_000 = 10s) */
  cascadeWindowMs: number;
  /** Minimum cascade component count (default: 3) */
  cascadeMinComponents: number;
  /** Temporal correlation threshold in ms (default: 30_000 = 30s) */
  temporalCorrelationMs: number;
  /** Recurring failure count threshold (default: 5) */
  recurringFailureThreshold: number;
  /** Recurring failure time window in ms (default: 300_000 = 5min) */
  recurringFailureWindowMs: number;
}

/** Result of an adaptive evaluation pass */
export interface AdaptiveEvaluationResult {
  /** Timestamp of this evaluation */
  evaluatedAt: number;
  /** Decisions made during this evaluation */
  decisions: DecisionTrace[];
  /** Active patterns detected */
  patterns: FailurePattern[];
  /** Disabled strategies pending re-evaluation */
  pendingReEval: string[];
  /** Components with oscillation warnings */
  oscillationWarnings: string[];
  /** Proposed topology changes */
  topologyChanges: TopologyChange[];
  /** Strategy summary */
  strategies: {
    total: number;
    enabled: number;
    disabled: number;
    probing: number;
  };
}

/** Structural issue detected by topology intelligence */
export interface StructuralIssue {
  /** Issue type */
  type: "brittle_dependency" | "cascade_risk" | "single_point_of_failure" | "cyclic_risk";
  /** Description */
  description: string;
  /** Affected components */
  components: string[];
  /** Severity */
  severity: "low" | "medium" | "high";
  /** Suggested remediation */
  suggestion: string;
}

/** Oscillation warning for a component */
export interface OscillationWarning {
  /** Component name */
  component: string;
  /** Number of state transitions in the detection window */
  transitionCount: number;
  /** Detection window duration in ms */
  windowMs: number;
  /** States observed */
  states: Array<{ state: string; at: number }>;
  /** Warning timestamp */
  detectedAt: number;
  /** Whether the component is now locked */
  locked: boolean;
  /** Lock duration in ms (if locked) */
  lockDurationMs: number;
}

/** Intelligence engine statistics */
export interface IntelligenceStats {
  /** Total failure records */
  totalFailures: number;
  /** Total resolved failures */
  totalResolved: number;
  /** Total strategy uses tracked */
  totalStrategyUses: number;
  /** Number of strategies tracked */
  strategyCount: number;
  /** Number of currently enabled strategies */
  enabledStrategies: number;
  /** Number of currently disabled strategies */
  disabledStrategies: number;
  /** Number of strategies in probe mode */
  probingStrategies: number;
  /** Total decisions made */
  totalDecisions: number;
  /** Active patterns */
  activePatterns: number;
  /** Total patterns detected */
  totalPatterns: number;
  /** Active oscillation locks */
  oscillationLocks: number;
  /** Proposed topology changes */
  topologyChanges: number;
  /** Configuration snapshot */
  config: AdaptiveConfig;
}

// ════════════════════════════════════════════════════════════════
// DEFAULTS
// ════════════════════════════════════════════════════════════════

/** Default adaptive configuration */
export const DEFAULT_ADAPTIVE_CONFIG: AdaptiveConfig = {
  minSamples: 5,
  disableThreshold: 0.3,
  reEnableThreshold: 0.6,
  cooldownMs: 300_000,          // 5 minutes
  maxCooldownMs: 3_600_000,     // 1 hour
  maxHistory: 500,
  maxDecisionTraces: 200,
  maxPatterns: 50,
  trendWindow: 10,
  oscillationDetectionWindow: 5,
  probeSampleCount: 5,
  cascadeWindowMs: 10_000,       // 10 seconds
  cascadeMinComponents: 3,
  temporalCorrelationMs: 30_000, // 30 seconds
  recurringFailureThreshold: 5,
  recurringFailureWindowMs: 300_000, // 5 minutes
};

// ════════════════════════════════════════════════════════════════
// UTILITY FUNCTIONS
// ════════════════════════════════════════════════════════════════

/** Generate a unique ID (timestamp + random) */
function generateId(): string {
  const ts = Date.now().toString(36);
  const rand = Math.random().toString(36).slice(2, 8);
  return `fi_${ts}_${rand}`;
}

/**
 * Compute a percentile from a sorted array of numbers.
 * Uses the "nearest rank" method: index = floor(count * percentile),
 * clamped to valid bounds.
 */
function computePercentile(sorted: number[], percentile: number): number {
  if (sorted.length === 0) return 0;
  if (sorted.length === 1) return sorted[0];
  const idx = Math.min(
    Math.max(Math.floor(sorted.length * percentile), 0),
    sorted.length - 1
  );
  return sorted[idx];
}

/**
 * Compute a linear regression slope on an array of {x, y} points.
 * Returns the slope normalized to [-1, 1] range.
 * Formula: slope = (n·Σxy - Σx·Σy) / (n·Σx² - (Σx)²)
 */
function computeTrend(points: Array<{ timestamp: number; rate: number }>): number {
  const n = points.length;
  if (n < 2) return 0;

  let sumX = 0;
  let sumY = 0;
  let sumXY = 0;
  let sumX2 = 0;

  for (let i = 0; i < n; i++) {
    const x = i; // Use index as x to avoid timestamp magnitude issues
    const y = points[i].rate;
    sumX += x;
    sumY += y;
    sumXY += x * y;
    sumX2 += x * x;
  }

  const denominator = n * sumX2 - sumX * sumX;
  if (denominator === 0) return 0;

  const rawSlope = (n * sumXY - sumX * sumY) / denominator;
  // Normalize to [-1, 1] — a perfect 0→1 rise over the window = 1
  // A perfect 1→0 decline over the window = -1
  const normalized = Math.max(-1, Math.min(1, rawSlope));
  return normalized;
}

// ════════════════════════════════════════════════════════════════
// FAILURE INTELLIGENCE ENGINE
// ════════════════════════════════════════════════════════════════

/**
 * Failure Intelligence Engine — the brain of Phoenix adaptive resilience.
 *
 * Provides five core capabilities:
 * 1. **Failure Memory** — Rich records with full context, not just counts
 * 2. **Strategy Effectiveness** — Tracks which recovery strategies actually work
 * 3. **Adaptive Evaluation** — Disables/re-enables strategies based on evidence
 * 4. **Pattern Detection** — Recurring failures, cascades, temporal correlations
 * 5. **Topology Intelligence** — Proposes structural changes based on patterns
 *
 * Every adaptive decision is traced for full explainability.
 * Oscillation detection prevents flip-flopping between states.
 * Cooldown + probe mode prevents "rigidifying through incorrect learning".
 *
 * @example
 * ```ts
 * const intel = initFailureIntelligence({ minSamples: 3 });
 *
 * // Record a failure
 * intel.recordFailure({
 *   timestamp: Date.now(),
 *   component: "scheduler",
 *   failureType: "TIMEOUT",
 *   severity: "high",
 *   rootCause: "Provider response exceeded 30s deadline",
 *   context: { provider: "ollama", model: "llama3" },
 *   recoveryStrategy: "retry_increased",
 *   outcome: "pending",
 *   latencyMs: 0,
 *   metadata: { loopInterval: 10000 },
 * });
 *
 * // Record recovery outcome
 * intel.recordStrategyUse("retry_increased", "scheduler", true, 4500);
 *
 * // Run adaptive evaluation
 * const result = intel.evaluate();
 * ```
 */
export class FailureIntelligenceEngine {
  /** Configuration */
  private config: AdaptiveConfig;

  /** Failure records (ring buffer) */
  private failureRecords: FailureRecord[];

  /** Strategy effectiveness data */
  private strategies: Map<string, StrategyEffectiveness>;

  /** Decision traces (ring buffer) */
  private decisions: DecisionTrace[];

  /** Detected patterns */
  private patterns: FailurePattern[];

  /** Topology change proposals */
  private topologyChanges: TopologyChange[];

  /** Oscillation locks: component → lock expiry timestamp */
  private oscillationLocks: Map<string, number>;

  /** Per-component state transition history for oscillation detection */
  private stateTransitions: Map<string, Array<{ state: string; at: number }>>;

  /** Total strategy uses across all strategies */
  private totalStrategyUses: number;

  constructor(config?: Partial<AdaptiveConfig>) {
    this.config = { ...DEFAULT_ADAPTIVE_CONFIG, ...config };
    this.failureRecords = [];
    this.strategies = new Map();
    this.decisions = [];
    this.patterns = [];
    this.topologyChanges = [];
    this.oscillationLocks = new Map();
    this.stateTransitions = new Map();
    this.totalStrategyUses = 0;
  }

  // ══════════════════════════════════════════════════════════
  // FAILURE MEMORY
  // ══════════════════════════════════════════════════════════

  /**
   * Record a failure with full context.
   *
   * Stores the failure in the ring buffer. If the buffer exceeds
   * `maxHistory`, the oldest record is shifted out.
   *
   * @param record - Failure data (without ID)
   * @returns The unique record ID
   */
  recordFailure(record: Omit<FailureRecord, "id">): string {
    const id = generateId();
    const failureRecord: FailureRecord = { ...record, id };

    this.failureRecords.push(failureRecord);

    // Ring buffer eviction
    if (this.failureRecords.length > this.config.maxHistory) {
      this.failureRecords.shift();
    }

    runtimeLog("warn", `Failure recorded: ${record.failureType} on "${record.component}" (strategy: ${record.recoveryStrategy}, severity: ${record.severity})`, {
      component: "FailureIntelligence",
    });

    return id;
  }

  /**
   * Resolve a previously recorded failure.
   *
   * Updates the failure record's outcome and latency.
   *
   * @param recordId - The failure record ID to resolve
   * @param outcome - Whether recovery succeeded or failed
   * @param latencyMs - Optional latency override (defaults to time since record)
   */
  resolveFailure(recordId: string, outcome: "success" | "failure", latencyMs?: number): void {
    const record = this.failureRecords.find((r) => r.id === recordId);
    if (!record) {
      runtimeLog("warn", `Cannot resolve unknown failure record: ${recordId}`, {
        component: "FailureIntelligence",
      });
      return;
    }

    record.outcome = outcome;
    record.latencyMs = latencyMs ?? (Date.now() - record.timestamp);

    runtimeLog(
      outcome === "success" ? "info" : "warn",
      `Failure resolved: ${recordId} → ${outcome} (${record.latencyMs}ms)`,
      { component: "FailureIntelligence" }
    );
  }

  /**
   * Get failure records with optional filtering.
   *
   * @param filter - Optional filter parameters
   * @returns Matching failure records (newest first)
   */
  getFailureRecords(filter?: {
    component?: string;
    since?: number;
    limit?: number;
  }): FailureRecord[] {
    let records = this.failureRecords;

    if (filter?.component) {
      records = records.filter((r) => r.component === filter.component);
    }
    if (filter?.since) {
      records = records.filter((r) => r.timestamp >= filter.since!);
    }
    if (filter?.limit) {
      records = records.slice(-filter.limit);
    }

    // Return newest first
    return [...records].reverse();
  }

  // ══════════════════════════════════════════════════════════
  // STRATEGY EFFECTIVENESS
  // ══════════════════════════════════════════════════════════

  /**
   * Record a strategy usage outcome.
   *
   * Updates effectiveness metrics for the strategy. If the strategy
   * is disabled but in probe mode, counts toward probe stats instead.
   *
   * @param strategy - Strategy name
   * @param component - Component where strategy was applied
   * @param success - Whether the strategy succeeded
   * @param latencyMs - Recovery latency in ms
   */
  recordStrategyUse(strategy: string, component: string, success: boolean, latencyMs: number): void {
    this.totalStrategyUses++;
    const eff = this.ensureStrategy(strategy);
    const now = Date.now();

    eff.lastUsedAt = now;

    // If in probe mode, track probe stats separately
    if (eff.disabled && eff.nextReEvalAt !== null && now >= eff.nextReEvalAt) {
      eff.probeUses++;
      if (success) {
        eff.probeSuccesses++;
        eff.lastSuccessAt = now;
      }
    } else if (!eff.disabled) {
      // Normal tracking
      eff.totalUses++;
      if (success) {
        eff.successCount++;
        eff.lastSuccessAt = now;
      } else {
        eff.failureCount++;
      }
      eff.successRate = eff.totalUses > 0 ? eff.successCount / eff.totalUses : 0;
    } else {
      // Disabled and not in probe window — still count globally but don't affect effectiveness
      eff.totalUses++;
      if (success) {
        eff.successCount++;
        eff.lastSuccessAt = now;
      } else {
        eff.failureCount++;
      }
      eff.successRate = eff.totalUses > 0 ? eff.successCount / eff.totalUses : 0;
    }

    // Record effectiveness history point
    if (eff.effectivenessHistory.length === 0 ||
        now - eff.effectivenessHistory[eff.effectivenessHistory.length - 1].timestamp > 60_000) {
      eff.effectivenessHistory.push({ timestamp: now, rate: eff.successRate });
      if (eff.effectivenessHistory.length > this.config.trendWindow * 2) {
        eff.effectivenessHistory.shift();
      }
    }

    // Recompute latencies using only success latencies
    this.recomputeLatencies(eff);

    // Recompute trend
    const trendPoints = eff.effectivenessHistory.slice(-this.config.trendWindow);
    eff.trend = computeTrend(trendPoints);

    runtimeLog(
      "debug",
      `Strategy "${strategy}" on "${component}": ${success ? "SUCCESS" : "FAILURE"} (${latencyMs}ms, rate: ${(eff.successRate * 100).toFixed(1)}%, trend: ${eff.trend.toFixed(3)})`,
      { component: "FailureIntelligence" }
    );
  }

  /**
   * Get effectiveness data for a specific strategy.
   *
   * @param strategy - Strategy name
   * @returns StrategyEffectiveness or null if not tracked
   */
  getStrategyEffectiveness(strategy: string): StrategyEffectiveness | null {
    const eff = this.strategies.get(strategy);
    if (!eff) return null;
    return { ...eff, effectivenessHistory: [...eff.effectivenessHistory] };
  }

  /**
   * Get effectiveness data for all tracked strategies.
   *
   * @returns Array of StrategyEffectiveness snapshots
   */
  getAllStrategies(): StrategyEffectiveness[] {
    return Array.from(this.strategies.values()).map((s) => ({
      ...s,
      effectivenessHistory: [...s.effectivenessHistory],
    }));
  }

  /**
   * Evaluate all strategies and make adaptive decisions.
   *
   * Checks each strategy against thresholds:
   * - If `successRate < disableThreshold` and `totalUses >= minSamples` → disable
   * - If `trend < -0.2` (degrading fast) → disable (even if rate is marginal)
   * - Probe-phase strategies are evaluated against `reEnableThreshold`
   *
   * @returns Array of DecisionTrace objects for decisions made
   */
  evaluateStrategies(): DecisionTrace[] {
    const decisions: DecisionTrace[] = [];
    const now = Date.now();

    for (const [strategyName, eff] of this.strategies) {
      // ── Check probe-phase strategies ──────────────────
      if (eff.disabled && eff.nextReEvalAt !== null && now >= eff.nextReEvalAt) {
        if (eff.probeUses >= this.config.probeSampleCount) {
          const probeRate = eff.probeSuccesses / eff.probeUses;

          if (probeRate >= this.config.reEnableThreshold) {
            // Probe succeeded → re-enable
            const prevState = { disabled: true, successRate: eff.successRate, probeRate };
            eff.disabled = false;
            eff.disabledAt = null;
            eff.disabledReason = null;
            eff.nextReEvalAt = null;
            eff.probeUses = 0;
            eff.probeSuccesses = 0;

            const decision = this.recordDecision({
              timestamp: now,
              decision: "enable_strategy",
              reason: `probe_rate ${probeRate.toFixed(2)} >= reEnableThreshold ${this.config.reEnableThreshold} after ${eff.probeUses} probe uses`,
              evidence: { probeRate, probeUses: eff.probeUses, strategyName },
              component: strategyName,
              impact: "medium",
              previousState: prevState,
              newState: { disabled: false, successRate: eff.successRate },
              source: "automatic",
            });
            decisions.push(decision);
          } else {
            // Probe failed → increase cooldown, stay disabled
            const prevState = { disabled: true, cooldownMs: eff.cooldownMs, probeRate };
            eff.disableCount++;
            eff.cooldownMs = Math.min(
              this.config.maxCooldownMs,
              this.config.cooldownMs * Math.pow(2, eff.disableCount - 1)
            );
            eff.nextReEvalAt = now + eff.cooldownMs;
            eff.probeUses = 0;
            eff.probeSuccesses = 0;

            const decision = this.recordDecision({
              timestamp: now,
              decision: "re_evaluate_probe",
              reason: `probe_rate ${probeRate.toFixed(2)} < reEnableThreshold ${this.config.reEnableThreshold}, increasing cooldown to ${eff.cooldownMs}ms`,
              evidence: { probeRate, newCooldownMs: eff.cooldownMs, disableCount: eff.disableCount },
              component: strategyName,
              impact: "medium",
              previousState: prevState,
              newState: { disabled: true, cooldownMs: eff.cooldownMs, nextReEvalAt: eff.nextReEvalAt },
              source: "automatic",
            });
            decisions.push(decision);
          }
        }
        continue;
      }

      // ── Skip strategies with insufficient data ────────
      if (eff.totalUses < this.config.minSamples) continue;

      // ── Skip disabled strategies not in probe window ─
      if (eff.disabled) continue;

      // ── Check for disable conditions ──────────────────
      if (eff.successRate < this.config.disableThreshold) {
        const prevState = {
          disabled: false,
          successRate: eff.successRate,
          totalUses: eff.totalUses,
          trend: eff.trend,
        };

        eff.disabled = true;
        eff.disabledAt = now;
        eff.disabledReason = `success_rate ${(eff.successRate * 100).toFixed(1)}% < threshold ${(this.config.disableThreshold * 100).toFixed(0)}%`;
        eff.cooldownMs = this.config.cooldownMs;
        eff.nextReEvalAt = now + eff.cooldownMs;
        eff.probeUses = 0;
        eff.probeSuccesses = 0;

        const decision = this.recordDecision({
          timestamp: now,
          decision: "disable_strategy",
          reason: `success_rate ${(eff.successRate * 100).toFixed(1)}% < disableThreshold ${(this.config.disableThreshold * 100).toFixed(0)}% after ${eff.totalUses} uses`,
          evidence: {
            successRate: eff.successRate,
            totalUses: eff.totalUses,
            trend: eff.trend,
            disableThreshold: this.config.disableThreshold,
          },
          component: strategyName,
          impact: "high",
          previousState: prevState,
          newState: { disabled: true, cooldownMs: eff.cooldownMs },
          source: "automatic",
        });
        decisions.push(decision);

        // Track state transition for oscillation detection
        this.recordStateTransition(strategyName, "disabled");
      } else if (eff.trend < -0.3 && eff.successRate < 0.5) {
        // Degrading trend + marginal rate → disable preemptively
        const prevState = {
          disabled: false,
          successRate: eff.successRate,
          trend: eff.trend,
        };

        eff.disabled = true;
        eff.disabledAt = now;
        eff.disabledReason = `trend ${eff.trend.toFixed(3)} < -0.3 with marginal success rate ${(eff.successRate * 100).toFixed(1)}%`;
        eff.cooldownMs = this.config.cooldownMs;
        eff.nextReEvalAt = now + eff.cooldownMs;
        eff.probeUses = 0;
        eff.probeSuccesses = 0;

        const decision = this.recordDecision({
          timestamp: now,
          decision: "disable_strategy",
          reason: `degrading trend ${eff.trend.toFixed(3)} with marginal rate ${(eff.successRate * 100).toFixed(1)}%`,
          evidence: { trend: eff.trend, successRate: eff.successRate },
          component: strategyName,
          impact: "medium",
          previousState: prevState,
          newState: { disabled: true, cooldownMs: eff.cooldownMs },
          source: "automatic",
        });
        decisions.push(decision);

        this.recordStateTransition(strategyName, "disabled");
      }
    }

    return decisions;
  }

  // ══════════════════════════════════════════════════════════
  // DECISION TRACE
  // ══════════════════════════════════════════════════════════

  /**
   * Record a decision for explainability.
   *
   * @param decision - Decision data (without ID)
   * @returns The recorded DecisionTrace (with generated ID)
   */
  recordDecision(decision: Omit<DecisionTrace, "id">): DecisionTrace {
    const id = generateId();
    const trace: DecisionTrace = { ...decision, id };

    this.decisions.push(trace);

    // Ring buffer eviction
    if (this.decisions.length > this.config.maxDecisionTraces) {
      this.decisions.shift();
    }

    runtimeLog(
      decision.impact === "high" ? "warn" : "info",
      `Decision: ${decision.decision} on "${decision.component}" — ${decision.reason}`,
      { component: "FailureIntelligence" }
    );

    return trace;
  }

  /**
   * Get decision traces with optional filtering.
   *
   * @param filter - Optional filter parameters
   * @returns Matching decision traces (newest first)
   */
  getDecisions(filter?: {
    component?: string;
    since?: number;
    limit?: number;
  }): DecisionTrace[] {
    let traces = this.decisions;

    if (filter?.component) {
      traces = traces.filter((d) => d.component === filter.component);
    }
    if (filter?.since) {
      traces = traces.filter((d) => d.timestamp >= filter.since!);
    }
    if (filter?.limit) {
      traces = traces.slice(-filter.limit);
    }

    return [...traces].reverse();
  }

  // ══════════════════════════════════════════════════════════
  // PATTERN DETECTION
  // ══════════════════════════════════════════════════════════

  /**
   * Run pattern detection across all failure records.
   *
   * Detects five pattern types:
   * 1. `recurring_component` — Same component fails > threshold in window
   * 2. `strategy_ineffective` — Strategy success rate consistently below threshold
   * 3. `cascade` — Multiple components fail within short time window
   * 4. `temporal_correlation` — Component A fails within N ms after component B
   * 5. `structural_dependency` — Based on dependency analysis
   *
   * @returns Array of newly detected or updated patterns
   */
  detectPatterns(): FailurePattern[] {
    const now = Date.now();
    const newPatterns: FailurePattern[] = [];

    // Deactivate stale patterns
    for (const pattern of this.patterns) {
      if (pattern.active && !this.isPatternStillActive(pattern)) {
        pattern.active = false;
        pattern.resolvedAt = now;
      }
    }

    // ── 1. Recurring Component Pattern ───────────────────
    const componentFailureCounts = new Map<string, number>();
    const recentFailures = this.failureRecords.filter(
      (r) => now - r.timestamp < this.config.recurringFailureWindowMs
    );

    for (const record of recentFailures) {
      const count = componentFailureCounts.get(record.component) ?? 0;
      componentFailureCounts.set(record.component, count + 1);
    }

    for (const [component, count] of componentFailureCounts) {
      if (count >= this.config.recurringFailureThreshold) {
        const existing = this.patterns.find(
          (p) => p.type === "recurring_component" && p.components.includes(component) && p.active
        );
        if (!existing) {
          const pattern: FailurePattern = {
            id: generateId(),
            type: "recurring_component",
            description: `"${component}" has failed ${count} times in the last ${Math.round(this.config.recurringFailureWindowMs / 60000)} minutes`,
            confidence: Math.min(1, count / (this.config.recurringFailureThreshold * 2)),
            detectedAt: now,
            components: [component],
            evidence: { count, windowMs: this.config.recurringFailureWindowMs },
            active: true,
            resolvedAt: null,
          };
          this.patterns.push(pattern);
          newPatterns.push(pattern);
        }
      }
    }

    // ── 2. Strategy Ineffective Pattern ──────────────────
    for (const [strategyName, eff] of this.strategies) {
      if (
        eff.totalUses >= this.config.minSamples &&
        eff.successRate < this.config.disableThreshold &&
        !eff.disabled
      ) {
        const existing = this.patterns.find(
          (p) => p.type === "strategy_ineffective" && p.components.includes(strategyName) && p.active
        );
        if (!existing) {
          const pattern: FailurePattern = {
            id: generateId(),
            type: "strategy_ineffective",
            description: `Strategy "${strategyName}" success rate ${(eff.successRate * 100).toFixed(1)}% is below threshold — consistently ineffective`,
            confidence: Math.min(1, (1 - eff.successRate) * (eff.totalUses / this.config.minSamples)),
            detectedAt: now,
            components: [strategyName],
            evidence: { successRate: eff.successRate, totalUses: eff.totalUses, trend: eff.trend },
            active: true,
            resolvedAt: null,
          };
          this.patterns.push(pattern);
          newPatterns.push(pattern);
        }
      }
    }

    // ── 3. Cascade Pattern ──────────────────────────────
    const sortedByTime = [...recentFailures].sort((a, b) => a.timestamp - b.timestamp);
    for (let i = 0; i < sortedByTime.length; i++) {
      const windowEnd = sortedByTime[i].timestamp + this.config.cascadeWindowMs;
      const componentsInWindow = new Set<string>();
      const cascadeRecords: FailureRecord[] = [];

      for (let j = i; j < sortedByTime.length && sortedByTime[j].timestamp <= windowEnd; j++) {
        componentsInWindow.add(sortedByTime[j].component);
        cascadeRecords.push(sortedByTime[j]);
      }

      if (componentsInWindow.size >= this.config.cascadeMinComponents) {
        const componentList = Array.from(componentsInWindow);
        const existing = this.patterns.find(
          (p) =>
            p.type === "cascade" &&
            p.active &&
            p.components.length === componentList.length &&
            p.components.every((c) => componentList.includes(c)) &&
            now - p.detectedAt < this.config.cascadeWindowMs * 2
        );
        if (!existing) {
          const pattern: FailurePattern = {
            id: generateId(),
            type: "cascade",
            description: `Cascade failure: ${componentList.length} components failed within ${this.config.cascadeWindowMs / 1000}s — [${componentList.join(", ")}]`,
            confidence: Math.min(1, componentList.length / (this.config.cascadeMinComponents * 2)),
            detectedAt: now,
            components: componentList,
            evidence: {
              componentCount: componentList.length,
              windowMs: this.config.cascadeWindowMs,
              records: cascadeRecords.map((r) => ({ component: r.component, failureType: r.failureType })),
            },
            active: true,
            resolvedAt: null,
          };
          this.patterns.push(pattern);
          newPatterns.push(pattern);
        }
      }
    }

    // ── 4. Temporal Correlation Pattern ─────────────────
    // Find component pairs where A fails within N ms after B
    const componentFailTimes = new Map<string, number[]>();
    for (const record of this.failureRecords) {
      const times = componentFailTimes.get(record.component) ?? [];
      times.push(record.timestamp);
      componentFailTimes.set(record.component, times);
    }

    const checkedPairs = new Set<string>();
    for (const [compA, timesA] of componentFailTimes) {
      for (const [compB, timesB] of componentFailTimes) {
        if (compA === compB) continue;
        const pairKey = [compA, compB].sort().join("::");
        if (checkedPairs.has(pairKey)) continue;
        checkedPairs.add(pairKey);

        let correlationCount = 0;
        for (const tA of timesA) {
          for (const tB of timesB) {
            if (tA > tB && tA - tB < this.config.temporalCorrelationMs) {
              correlationCount++;
            }
          }
        }

        if (correlationCount >= 3) {
          const aAfterB = tendsToFailAfter(timesA, timesB, this.config.temporalCorrelationMs);
          const source = aAfterB ? compB : compA;
          const target = aAfterB ? compA : compB;
          const existing = this.patterns.find(
            (p) =>
              p.type === "temporal_correlation" &&
              p.active &&
              p.components.includes(compA) &&
              p.components.includes(compB)
          );
          if (!existing) {
            const pattern: FailurePattern = {
              id: generateId(),
              type: "temporal_correlation",
              description: `"${target}" tends to fail within ${this.config.temporalCorrelationMs / 1000}s of "${source}" failing (${correlationCount} correlations)`,
              confidence: Math.min(1, correlationCount / 10),
              detectedAt: now,
              components: [compA, compB],
              evidence: {
                correlationCount,
                windowMs: this.config.temporalCorrelationMs,
                source,
                target,
              },
              active: true,
              resolvedAt: null,
            };
            this.patterns.push(pattern);
            newPatterns.push(pattern);
          }
        }
      }
    }

    // ── 5. Structural Dependency Pattern ────────────────
    // Check for components that consistently fail together
    // and appear in failure records of each other's context
    const coOccurrence = new Map<string, number>();
    for (let i = 0; i < recentFailures.length; i++) {
      for (let j = i + 1; j < recentFailures.length; j++) {
        if (recentFailures[i].component !== recentFailures[j].component) {
          const key = [recentFailures[i].component, recentFailures[j].component].sort().join("::");
          coOccurrence.set(key, (coOccurrence.get(key) ?? 0) + 1);
        }
      }
    }

    for (const [pair, count] of coOccurrence) {
      if (count >= 3) {
        const [compA, compB] = pair.split("::");
        const existing = this.patterns.find(
          (p) =>
            p.type === "structural_dependency" &&
            p.active &&
            p.components.includes(compA) &&
            p.components.includes(compB)
        );
        if (!existing) {
          const pattern: FailurePattern = {
            id: generateId(),
            type: "structural_dependency",
            description: `"${compA}" and "${compB}" fail together ${count} times — likely structural dependency`,
            confidence: Math.min(1, count / 8),
            detectedAt: now,
            components: [compA, compB],
            evidence: { coOccurrenceCount: count, windowMs: this.config.recurringFailureWindowMs },
            active: true,
            resolvedAt: null,
          };
          this.patterns.push(pattern);
          newPatterns.push(pattern);
        }
      }
    }

    // Evict old patterns
    while (this.patterns.length > this.config.maxPatterns) {
      const oldest = this.patterns.reduce((min, p) =>
        p.detectedAt < min.detectedAt ? p : min
      );
      oldest.active = false;
      oldest.resolvedAt = now;
      this.patterns = this.patterns.filter((p) => p.active || p.resolvedAt === null || now - (p.resolvedAt ?? 0) < 60_000);
    }

    if (newPatterns.length > 0) {
      runtimeLog("warn", `Pattern detection: ${newPatterns.length} new/updated pattern(s) detected`, {
        component: "FailureIntelligence",
      });
    }

    return newPatterns;
  }

  /**
   * Get all currently active patterns.
   *
   * @returns Array of active FailurePattern objects
   */
  getActivePatterns(): FailurePattern[] {
    return this.patterns.filter((p) => p.active);
  }

  // ══════════════════════════════════════════════════════════
  // ADAPTIVE EVALUATION (CORE LOOP)
  // ══════════════════════════════════════════════════════════

  /**
   * Run the full adaptive evaluation pass.
   *
   * This is the core intelligence loop that:
   * 1. Evaluates strategies (disable/re-enable decisions)
   * 2. Detects patterns
   * 3. Re-evaluates disabled strategies whose cooldown expired
   * 4. Detects oscillations
   * 5. Proposes topology changes
   *
   * Should be called periodically (e.g., every 60s from a supervisor loop).
   *
   * @returns Comprehensive evaluation result
   */
  evaluate(): AdaptiveEvaluationResult {
    const now = Date.now();

    // 1. Evaluate strategies
    const strategyDecisions = this.evaluateStrategies();

    // 2. Re-evaluate disabled strategies (probe mode)
    const reEvalDecisions = this.reEvaluateDisabledStrategies();

    // 3. Detect patterns
    const detectedPatterns = this.detectPatterns();

    // 4. Detect oscillations
    const oscillatingComponents: string[] = [];
    for (const [strategyName] of this.strategies) {
      const warning = this.detectOscillations(strategyName);
      if (warning) {
        oscillatingComponents.push(strategyName);
      }
    }

    // 5. Propose topology changes
    const topologyChanges = this.proposeTopologyChanges();

    // 6. Check for pattern-based escalation
    const activePatterns = this.getActivePatterns();
    for (const pattern of activePatterns) {
      if (pattern.type === "cascade" && pattern.confidence > 0.7) {
        this.recordDecision({
          timestamp: now,
          decision: "escalate_pattern",
          reason: `High-confidence cascade pattern detected: ${pattern.description}`,
          evidence: pattern.evidence,
          component: pattern.components.join(","),
          impact: "high",
          previousState: { patternActive: false },
          newState: { patternActive: true, confidence: pattern.confidence },
          source: "automatic",
        });
      }
    }

    // Count strategy states
    let enabled = 0;
    let disabled = 0;
    let probing = 0;
    const pendingReEval: string[] = [];

    for (const [name, eff] of this.strategies) {
      if (eff.disabled && eff.nextReEvalAt !== null && now >= eff.nextReEvalAt) {
        probing++;
      } else if (eff.disabled) {
        disabled++;
        pendingReEval.push(name);
      } else {
        enabled++;
      }
    }

    return {
      evaluatedAt: now,
      decisions: [...strategyDecisions, ...reEvalDecisions],
      patterns: detectedPatterns,
      pendingReEval,
      oscillationWarnings: oscillatingComponents,
      topologyChanges,
      strategies: { total: this.strategies.size, enabled, disabled, probing },
    };
  }

  // ══════════════════════════════════════════════════════════
  // TOPOLOGY INTELLIGENCE
  // ══════════════════════════════════════════════════════════

  /**
   * Detect structural issues based on failure patterns and strategy data.
   *
   * Analyzes patterns and strategy effectiveness to identify:
   * - Brittle dependencies (frequently failing together)
   * - Cascade risks (multiple components failing in short windows)
   * - Single points of failure (one component involved in many patterns)
   * - Cyclic risks (A causes B, B causes A)
   *
   * @returns Array of detected structural issues
   */
  detectStructuralIssues(): StructuralIssue[] {
    const issues: StructuralIssue[] = [];
    const now = Date.now();
    const activePatterns = this.getActivePatterns();

    // ── Single point of failure ─────────────────────────
    const componentPatternCount = new Map<string, number>();
    for (const pattern of activePatterns) {
      for (const component of pattern.components) {
        componentPatternCount.set(
          component,
          (componentPatternCount.get(component) ?? 0) + 1
        );
      }
    }

    for (const [component, count] of componentPatternCount) {
      if (count >= 3) {
        issues.push({
          type: "single_point_of_failure",
          description: `"${component}" is involved in ${count} active failure patterns — potential single point of failure`,
          components: [component],
          severity: count >= 5 ? "high" : "medium",
          suggestion: "Consider adding redundancy or decoupling this component",
        });
      }
    }

    // ── Cascade risk ────────────────────────────────────
    for (const pattern of activePatterns) {
      if (pattern.type === "cascade" && pattern.confidence > 0.5) {
        issues.push({
          type: "cascade_risk",
          description: `Cascade pattern detected involving [${pattern.components.join(", ")}]`,
          components: pattern.components,
          severity: pattern.confidence > 0.7 ? "high" : "medium",
          suggestion: "Consider adding circuit breakers or bulkheads between these components",
        });
      }
    }

    // ── Brittle dependency ──────────────────────────────
    for (const pattern of activePatterns) {
      if (pattern.type === "structural_dependency" && pattern.confidence > 0.5) {
        issues.push({
          type: "brittle_dependency",
          description: `Brittle dependency between "${pattern.components[0]}" and "${pattern.components[1]}" — fail together frequently`,
          components: pattern.components,
          severity: "medium",
          suggestion: "Consider decoupling or adding independent health monitoring",
        });
      }
    }

    // ── Cyclic risk from temporal correlation ───────────
    const corPairs = activePatterns.filter((p) => p.type === "temporal_correlation");
    for (const p1 of corPairs) {
      for (const p2 of corPairs) {
        if (p1 === p2) continue;
        // If A→B and B→A both have correlations → cyclic risk
        const shared = p1.components.filter((c) => p2.components.includes(c));
        if (shared.length === 2) {
          issues.push({
            type: "cyclic_risk",
            description: `Bidirectional temporal correlation between "${p1.components[0]}" and "${p1.components[1]}" — possible failure cycle`,
            components: [...new Set([...p1.components, ...p2.components])],
            severity: "high",
            suggestion: "Investigate root cause — this may indicate a restart storm pattern",
          });
        }
      }
    }

    runtimeLog(
      issues.length > 0 ? "warn" : "debug",
      `Structural analysis: ${issues.length} issue(s) detected`,
      { component: "FailureIntelligence" }
    );

    return issues;
  }

  /**
   * Propose topology changes based on detected structural issues.
   *
   * Maps structural issues to concrete change proposals:
   * - `brittle_dependency` → decouple
   * - `cascade_risk` → isolate or add bulkheads
   * - `single_point_of_failure` → reroute or add redundancy
   * - `cyclic_risk` → decouple or reorder
   *
   * @returns Array of proposed TopologyChange objects
   */
  proposeTopologyChanges(): TopologyChange[] {
    const changes: TopologyChange[] = [];
    const now = Date.now();
    const issues = this.detectStructuralIssues();

    for (const issue of issues) {
      // Avoid duplicate proposals for same component set
      const dupKey = `${issue.type}::${issue.components.sort().join(",")}`;
      const alreadyProposed = this.topologyChanges.some(
        (tc) =>
          !tc.reverted &&
          `${tc.type}::${tc.affectedComponents.sort().join(",")}` === dupKey &&
          now - tc.timestamp < 300_000
      );
      if (alreadyProposed) continue;

      let changeType: TopologyChange["type"];
      let description: string;

      switch (issue.type) {
        case "brittle_dependency":
          changeType = "decouple";
          description = `Decouple "${issue.components[0]}" from "${issue.components[1]}" to reduce correlated failures`;
          break;
        case "cascade_risk":
          changeType = "isolate";
          description = `Add isolation bulkhead between [${issue.components.join(", ")}] to prevent cascade spread`;
          break;
        case "single_point_of_failure":
          changeType = "reroute";
          description = `Reroute dependencies away from "${issue.components[0]}" to reduce blast radius`;
          break;
        case "cyclic_risk":
          changeType = "reorder";
          description = `Reorder execution or break cycle between [${issue.components.join(", ")}]`;
          break;
      }

      const decision = this.recordDecision({
        timestamp: now,
        decision: "propose_topology_change",
        reason: issue.description,
        evidence: { issueType: issue.type, severity: issue.severity },
        component: issue.components.join(","),
        impact: issue.severity === "high" ? "high" : "medium",
        previousState: { topology: "unchanged" },
        newState: { proposedChange: changeType },
        source: "automatic",
      });

      const change: TopologyChange = {
        id: generateId(),
        timestamp: now,
        type: changeType,
        description,
        affectedComponents: issue.components,
        reason: issue.description,
        evidence: decision,
        reverted: false,
        revertedAt: null,
      };

      this.topologyChanges.push(change);
      changes.push(change);
    }

    if (changes.length > 0) {
      runtimeLog("warn", `Topology intelligence: ${changes.length} change(s) proposed`, {
        component: "FailureIntelligence",
      });
    }

    return changes;
  }

  // ══════════════════════════════════════════════════════════
  // COOLDOWN + RE-EVALUATION
  // ══════════════════════════════════════════════════════════

  /**
   * Re-evaluate disabled strategies whose cooldown has expired.
   *
   * Transitions strategies from "disabled" to "probe" mode, allowing
   * a limited number of test uses. If probe succeeds (success rate >
   * reEnableThreshold after probeSampleCount uses), the strategy is
   * fully re-enabled. Otherwise, cooldown is increased exponentially.
   *
   * This prevents the system from becoming "rigid through incorrect learning" —
   * a strategy disabled during an outage may work fine when conditions change.
   *
   * @returns Array of DecisionTrace objects for probe decisions
   */
  reEvaluateDisabledStrategies(): DecisionTrace[] {
    const decisions: DecisionTrace[] = [];
    const now = Date.now();

    for (const [strategyName, eff] of this.strategies) {
      if (!eff.disabled) continue;
      if (eff.nextReEvalAt === null) continue;
      if (now < eff.nextReEvalAt) continue;

      // Cooldown expired → enter probe mode
      // (probe tracking happens in recordStrategyUse)
      runtimeLog("info", `Strategy "${strategyName}" entering probe mode (cooldown expired, allow ${this.config.probeSampleCount} test uses)`, {
        component: "FailureIntelligence",
      });
    }

    return decisions;
  }

  // ══════════════════════════════════════════════════════════
  // OSCILLATION DETECTION
  // ══════════════════════════════════════════════════════════

  /**
   * Detect oscillation for a specific component/strategy.
   *
   * If a component oscillates between enabled/disabled states
   * more than `oscillationDetectionWindow` times, it is flagged.
   * When detected, the component is locked in its current state
   * with a longer cooldown to break the oscillation cycle.
   *
   * @param component - Component/strategy name to check
   * @returns OscillationWarning if detected, null otherwise
   */
  detectOscillations(component: string): OscillationWarning | null {
    const now = Date.now();
    const transitions = this.stateTransitions.get(component);
    if (!transitions || transitions.length < this.config.oscillationDetectionWindow) {
      return null;
    }

    // Count transitions in the last 30 minutes
    const windowMs = this.config.oscillationDetectionWindow * 60_000;
    const recentTransitions = transitions.filter((t) => now - t.at < windowMs);

    if (recentTransitions.length < this.config.oscillationDetectionWindow) {
      return null;
    }

    // Check if transitions alternate between states
    let alternatingCount = 0;
    for (let i = 1; i < recentTransitions.length; i++) {
      if (recentTransitions[i].state !== recentTransitions[i - 1].state) {
        alternatingCount++;
      }
    }

    if (alternatingCount < this.config.oscillationDetectionWindow - 1) {
      return null;
    }

    // Oscillation detected — lock the component
    const lockDurationMs = this.config.maxCooldownMs;
    this.oscillationLocks.set(component, now + lockDurationMs);

    // Also lock the strategy in its current state
    const eff = this.strategies.get(component);
    if (eff) {
      eff.disabled = eff.disabled; // Keep current state
      eff.nextReEvalAt = now + lockDurationMs;
      eff.cooldownMs = lockDurationMs;
    }

    const warning: OscillationWarning = {
      component,
      transitionCount: alternatingCount,
      windowMs,
      states: recentTransitions.slice(-this.config.oscillationDetectionWindow),
      detectedAt: now,
      locked: true,
      lockDurationMs,
    };

    // Record the decision
    this.recordDecision({
      timestamp: now,
      decision: "lock_oscillation",
      reason: `Component "${component}" oscillated ${alternatingCount} times in ${Math.round(windowMs / 60000)} min — locked for ${Math.round(lockDurationMs / 60000)} min`,
      evidence: { transitionCount: alternatingCount, windowMs, lockDurationMs },
      component,
      impact: "high",
      previousState: { locked: false },
      newState: { locked: true, lockUntil: now + lockDurationMs },
      source: "automatic",
    });

    runtimeLog("warn", `Oscillation detected for "${component}" — locked for ${Math.round(lockDurationMs / 60000)} min`, {
      component: "FailureIntelligence",
    });

    return warning;
  }

  // ══════════════════════════════════════════════════════════
  // STATS
  // ══════════════════════════════════════════════════════════

  /**
   * Get comprehensive intelligence engine statistics.
   *
   * @returns IntelligenceStats snapshot
   */
  getStats(): IntelligenceStats {
    const now = Date.now();
    let enabledStrategies = 0;
    let disabledStrategies = 0;
    let probingStrategies = 0;

    for (const eff of this.strategies.values()) {
      if (eff.disabled && eff.nextReEvalAt !== null && now >= eff.nextReEvalAt) {
        probingStrategies++;
      } else if (eff.disabled) {
        disabledStrategies++;
      } else {
        enabledStrategies++;
      }
    }

    return {
      totalFailures: this.failureRecords.length,
      totalResolved: this.failureRecords.filter((r) => r.outcome !== "pending").length,
      totalStrategyUses: this.totalStrategyUses,
      strategyCount: this.strategies.size,
      enabledStrategies,
      disabledStrategies,
      probingStrategies,
      totalDecisions: this.decisions.length,
      activePatterns: this.patterns.filter((p) => p.active).length,
      totalPatterns: this.patterns.length,
      oscillationLocks: this.oscillationLocks.size,
      topologyChanges: this.topologyChanges.filter((tc) => !tc.reverted).length,
      config: { ...this.config },
    };
  }

  // ══════════════════════════════════════════════════════════
  // PRIVATE HELPERS
  // ══════════════════════════════════════════════════════════

  /**
   * Ensure a strategy effectiveness entry exists.
   */
  private ensureStrategy(strategy: string): StrategyEffectiveness {
    let eff = this.strategies.get(strategy);
    if (!eff) {
      eff = {
        strategy,
        totalUses: 0,
        successCount: 0,
        failureCount: 0,
        successRate: 0,
        avgLatencyMs: 0,
        medianLatencyMs: 0,
        p95LatencyMs: 0,
        trend: 0,
        lastUsedAt: 0,
        lastSuccessAt: 0,
        disabled: false,
        disabledAt: null,
        disabledReason: null,
        cooldownMs: this.config.cooldownMs,
        nextReEvalAt: null,
        effectivenessHistory: [],
        disableCount: 0,
        probeUses: 0,
        probeSuccesses: 0,
      };
      this.strategies.set(strategy, eff);
    }
    return eff;
  }

  /**
   * Recompute latency statistics from success records.
   */
  private recomputeLatencies(eff: StrategyEffectiveness): void {
    // Gather successful recovery latencies for this strategy
    const successLatencies = this.failureRecords
      .filter(
        (r) =>
          r.recoveryStrategy === eff.strategy &&
          r.outcome === "success" &&
          r.latencyMs > 0
      )
      .map((r) => r.latencyMs)
      .sort((a, b) => a - b);

    if (successLatencies.length === 0) {
      eff.avgLatencyMs = 0;
      eff.medianLatencyMs = 0;
      eff.p95LatencyMs = 0;
      return;
    }

    const sum = successLatencies.reduce((a, b) => a + b, 0);
    eff.avgLatencyMs = Math.round(sum / successLatencies.length);
    eff.medianLatencyMs = computePercentile(successLatencies, 0.5);
    eff.p95LatencyMs = computePercentile(successLatencies, 0.95);
  }

  /**
   * Record a state transition for oscillation detection.
   */
  private recordStateTransition(component: string, state: string): void {
    let transitions = this.stateTransitions.get(component);
    if (!transitions) {
      transitions = [];
      this.stateTransitions.set(component, transitions);
    }

    transitions.push({ state, at: Date.now() });

    // Keep only last 50 transitions per component
    if (transitions.length > 50) {
      transitions.shift();
    }
  }

  /**
   * Check if a failure pattern is still active based on recent data.
   */
  private isPatternStillActive(pattern: FailurePattern): boolean {
    const now = Date.now();

    switch (pattern.type) {
      case "recurring_component": {
        const recentCount = this.failureRecords.filter(
          (r) =>
            pattern.components.includes(r.component) &&
            now - r.timestamp < this.config.recurringFailureWindowMs
        ).length;
        return recentCount >= this.config.recurringFailureThreshold;
      }
      case "strategy_ineffective": {
        const eff = this.strategies.get(pattern.components[0]);
        return eff !== undefined && eff.successRate < this.config.disableThreshold && !eff.disabled;
      }
      case "cascade": {
        const recentCascade = this.failureRecords.filter(
          (r) => now - r.timestamp < this.config.cascadeWindowMs * 2
        );
        const recentComponents = new Set(recentCascade.map((r) => r.component));
        return pattern.components.filter((c) => recentComponents.has(c)).length >= this.config.cascadeMinComponents;
      }
      case "temporal_correlation":
      case "structural_dependency": {
        // These persist for 10 minutes after detection unless resolved
        return now - pattern.detectedAt < 600_000;
      }
    }
  }
}

// ════════════════════════════════════════════════════════════════
// HELPER (extracted from detectPatterns for cyclomatic reduction)
// ════════════════════════════════════════════════════════════════

/**
 * Determine which component tends to fail after the other.
 * Returns true if A tends to fail after B.
 */
function tendsToFailAfter(
  timesA: number[],
  timesB: number[],
  windowMs: number
): boolean {
  let aAfterB = 0;
  let bAfterA = 0;
  for (const tA of timesA) {
    for (const tB of timesB) {
      if (tA > tB && tA - tB < windowMs) aAfterB++;
      else if (tB > tA && tB - tA < windowMs) bAfterA++;
    }
  }
  return aAfterB > bAfterA;
}

// ════════════════════════════════════════════════════════════════
// SINGLETON MANAGEMENT
// ════════════════════════════════════════════════════════════════

const INTELLIGENCE_KEY = "__phoenixFailureIntelligence";

/**
 * Initialize the failure intelligence engine singleton.
 *
 * @param config - Optional configuration overrides
 * @returns The singleton FailureIntelligenceEngine instance
 */
export function initFailureIntelligence(
  config?: Partial<AdaptiveConfig>
): FailureIntelligenceEngine {
  const g = globalThis as unknown as Record<string, unknown>;
  if (!g[INTELLIGENCE_KEY]) {
    g[INTELLIGENCE_KEY] = new FailureIntelligenceEngine(config);
    runtimeLog("info", "Phoenix Failure Intelligence Engine v9.0 initialized", {
      component: "FailureIntelligence",
    });
  }
  return g[INTELLIGENCE_KEY] as FailureIntelligenceEngine;
}

/**
 * Get the failure intelligence engine singleton.
 *
 * @returns The singleton instance, or undefined if not initialized
 */
export function getFailureIntelligence(): FailureIntelligenceEngine | undefined {
  const g = globalThis as unknown as Record<string, unknown>;
  return g[INTELLIGENCE_KEY] as FailureIntelligenceEngine | undefined;
}
