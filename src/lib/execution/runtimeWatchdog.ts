/* eslint-disable @typescript-eslint/no-require-imports */
// ============================================================
// Phoenix v8.9 — Runtime Watchdog
//
// Meta-supervision layer that monitors ALL supervisor loops.
// Detects silent failures where a bug in one loop kills it
// without triggering crash guards (the loop handle becomes null
// or the lastRunAt timestamp becomes stale).
//
// Pattern: Kubernetes controller — a critical-priority loop
// that checks every other loop's lastRunAt. If a loop hasn't
// ticked within N×baseInterval, the watchdog restarts it.
//
// v8.6: Integrates with LoopCircuitBreaker to prevent
// cascading restart storms. Before restarting a stale loop,
// checks circuit breaker state (CLOSED/HALF_OPEN/OPEN).
// Records failures in the circuit breaker on each restart.
//
// v8.7: Integrates with RestartRateLimiter (pacing) and
// FailureClassifier (smart recovery strategies). Rate limiter
// gates restart attempts; classifier determines strategy.
//
// v8.9: Integrates with DependencyGraph for loop dependency
// awareness. Notifies graph on failure/recovery to cascade
// pause/resume dependent loops.
//
// Checks: scheduler alive? gc alive? recovery alive?
//         telemetry alive? kernel alive? execution-monitor alive?
//
// Loop: "runtime-watchdog" (critical priority, supervisor)
// ============================================================

import {
  registerLoop,
  startLoop,
  stopLoop,
  getSupervisorStatus,
  runtimeLog,
  type LoopPriority,
} from "@/lib/runtime-supervisor";
import { getCircuitBreaker } from "./circuitBreaker";

// ── Types ───────────────────────────────────────────────────

/** Watchdog configuration */
export interface WatchdogConfig {
  /** How often the watchdog checks all loops (default: 60s) */
  checkIntervalMs: number;
  /** Multiplier of baseInterval before a loop is considered stale (default: 3) */
  staleMultiplier: number;
  /** Whether to auto-restart stale loops (default: true) */
  autoRestart: boolean;
  /** Loops to skip from monitoring (e.g. self) */
  skipLoops: string[];
  /** Custom per-loop timeout overrides (loopName → maxStaleMs) */
  loopTimeouts: Record<string, number>;
}

/** Default watchdog configuration */
export const DEFAULT_WATCHDOG_CONFIG: WatchdogConfig = {
  checkIntervalMs: 60_000, // 1 minute
  staleMultiplier: 3,
  autoRestart: true,
  skipLoops: [],
  loopTimeouts: {
    "execution-gc": 600_000,     // GC runs every 5 min — allow 10 min stale
    "recovery": 120_000,          // Recovery runs every 30s — allow 2 min stale
  },
};

/** Status of a single monitored loop */
export interface WatchdogLoopStatus {
  name: string;
  priority: LoopPriority;
  running: boolean;
  lastRunAt: number;
  staleMs: number;
  stale: boolean;
  restarted: boolean;
  maxAllowedStaleMs: number;
}

/** Watchdog statistics */
export interface WatchdogStats {
  /** Total checks performed */
  totalChecks: number;
  /** Total stale detections */
  totalStaleDetected: number;
  /** Total restarts attempted */
  totalRestarts: number;
  /** Total restart failures */
  totalRestartFailures: number;
  /** Currently monitored loop count */
  monitoredCount: number;
  /** Currently stale loop count */
  staleCount: number;
  /** Last check timestamp */
  lastCheckAt: number;
  /** Watchdog's own loop status */
  selfRunning: boolean;
  /** Active configuration */
  config: WatchdogConfig;
  /** v8.7-v8.9 resilience layer status */
  resilience: {
    rate_limiter_active: boolean;
    classifier_active: boolean;
    dependency_graph_active: boolean;
    rate_limit_stats: Record<string, unknown> | null;
    classifier_stats: Record<string, unknown> | null;
    dependency_stats: Record<string, unknown> | null;
  };
}

// ── RuntimeWatchdog ─────────────────────────────────────────

/** Global singleton key */
const WATCHDOG_KEY = "__phoenixRuntimeWatchdog";
const WATCHDOG_LOOP_NAME = "runtime-watchdog";

/**
 * Runtime Watchdog — meta-supervision of all supervisor loops.
 *
 * A critical-priority supervisor loop that monitors every other
 * registered loop's `lastRunAt` timestamp. If a loop hasn't
 * ticked within `staleMultiplier × baseIntervalMs`, it is
 * considered stale and is automatically restarted.
 *
 * This catches the silent failure mode where a loop's async
 * callback throws in a way that doesn't propagate to the
 * crash guards (e.g., promise rejection inside a .then()).
 *
 * @example
 * ```ts
 * // Watchdog runs automatically after initialization
 * const watchdog = initRuntimeWatchdog();
 * watchdog.start(); // Registers "runtime-watchdog" loop
 * ```
 */
export class RuntimeWatchdog {
  /** Watchdog configuration */
  private config: WatchdogConfig;

  /** Whether the watchdog loop is running */
  private running: boolean;

  /** Cumulative statistics */
  private stats: {
    totalChecks: number;
    totalStaleDetected: number;
    totalRestarts: number;
    totalRestartFailures: number;
    lastCheckAt: number;
  };

  /**
   * Create a new RuntimeWatchdog.
   *
   * @param config - Optional configuration overrides
   */
  constructor(config?: Partial<WatchdogConfig>) {
    this.config = {
      ...DEFAULT_WATCHDOG_CONFIG,
      ...config,
      skipLoops: [...(DEFAULT_WATCHDOG_CONFIG.skipLoops), ...(config?.skipLoops ?? [])],
      loopTimeouts: { ...DEFAULT_WATCHDOG_CONFIG.loopTimeouts, ...(config?.loopTimeouts ?? {}) },
    };
    this.running = false;
    this.stats = {
      totalChecks: 0,
      totalStaleDetected: 0,
      totalRestarts: 0,
      totalRestartFailures: 0,
      lastCheckAt: 0,
    };
  }

  // ══════════════════════════════════════════════════════════
  // WATCHDOG LOOP
  // ══════════════════════════════════════════════════════════

  /**
   * Start the watchdog loop.
   *
   * Registers a "critical" priority loop with the supervisor.
   * The loop checks all registered loops for stale heartbeats.
   * Safe to call multiple times — subsequent calls are no-ops.
   */
  start(): void {
    if (this.running) return;

    // Skip self from monitoring
    if (!this.config.skipLoops.includes(WATCHDOG_LOOP_NAME)) {
      this.config.skipLoops.push(WATCHDOG_LOOP_NAME);
    }

    registerLoop(WATCHDOG_LOOP_NAME, () => this.checkAllLoops(), this.config.checkIntervalMs, {
      priority: "critical",
      autoRestart: true,
      jitterPercent: 5,
      maxBackoffExponent: 3,
    });

    startLoop(WATCHDOG_LOOP_NAME);
    this.running = true;

    runtimeLog("info", `Runtime Watchdog started (interval: ${this.config.checkIntervalMs}ms, staleMultiplier: ${this.config.staleMultiplier}x, autoRestart: ${this.config.autoRestart})`, {
      component: "RuntimeWatchdog",
    });
  }

  /**
   * Stop the watchdog loop.
   */
  stop(): void {
    if (!this.running) return;

    stopLoop(WATCHDOG_LOOP_NAME);
    this.running = false;

    runtimeLog("info", `Runtime Watchdog stopped (checks: ${this.stats.totalChecks}, stale: ${this.stats.totalStaleDetected}, restarts: ${this.stats.totalRestarts})`, {
      component: "RuntimeWatchdog",
    });
  }

  /**
   * Check all supervisor loops for stale heartbeats.
   *
   * For each loop:
   * 1. Compute maxAllowedStaleMs from config (custom or multiplier × baseInterval)
   * 2. Check if lastRunAt is too old
   * 3. If stale and autoRestart is enabled, stop and restart the loop
   *
   * Called by the supervisor loop on each tick.
   */
  checkAllLoops(): void {
    this.stats.totalChecks++;
    this.stats.lastCheckAt = Date.now();

    const supervisorStatus = getSupervisorStatus();
    const now = Date.now();
    let staleThisCheck = 0;

    for (const loopStatus of supervisorStatus.loops) {
      // Skip loops that are configured to be skipped
      if (this.config.skipLoops.includes(loopStatus.name)) continue;
      // Skip loops that aren't running (already stopped — not our concern)
      if (!loopStatus.running) continue;

      // Compute max allowed stale time
      const customTimeout = this.config.loopTimeouts[loopStatus.name];
      const maxAllowedStaleMs = customTimeout ??
        loopStatus.baseIntervalMs * this.config.staleMultiplier;

      // Compute how stale the loop is
      const staleMs = loopStatus.lastRunAt > 0
        ? now - loopStatus.lastRunAt
        : now; // Never run = maximally stale

      const isStale = staleMs > maxAllowedStaleMs;

      if (isStale) {
        staleThisCheck++;
        this.stats.totalStaleDetected++;

        const staleReason = `no tick for ${Math.round(staleMs / 1000)}s (max: ${Math.round(maxAllowedStaleMs / 1000)}s)`;

        // v8.7: Classify the failure as TIMEOUT (stale loop timed out)
        let classification: {
          strategy: string;
          weight: number;
          extraDelayMs: number;
          category: string;
          description: string;
        } | null = null;
        try {
          const { getFailureClassifier } = require("@/lib/execution/failureClassifier");
          const classifier = getFailureClassifier();
          if (classifier) {
            const result = classifier.classify(
              `LOOP_STALE: ${loopStatus.name} — ${staleReason}`,
              loopStatus.name
            );
            classification = result;
          }
        } catch {
          // Failure classifier not available
        }

        // v8.9: Notify dependency graph of the failure
        try {
          const { getDependencyGraph } = require("@/lib/execution/dependencyGraph");
          getDependencyGraph()?.notifyFailure(loopStatus.name, staleReason);
        } catch {
          // Dependency graph not available
        }

        // v8.7: Check restart rate limiter before circuit breaker
        let rateLimited = false;
        try {
          const { getRestartRateLimiter } = require("@/lib/execution/restartRateLimiter");
          const limiter = getRestartRateLimiter();
          if (limiter) {
            const rateResult = limiter.checkRestart(loopStatus.name);
            if (!rateResult.allowed) {
              rateLimited = true;
              this.stats.totalRestartFailures++;
              runtimeLog("error", `Watchdog RATE-LIMITED restart of "${loopStatus.name}" — ${rateResult.reason} (wait ${Math.round(rateResult.waitMs / 1000)}s, classifier: ${classification?.category ?? "N/A"})`, {
                component: "RuntimeWatchdog",
              });
            }
          }
        } catch {
          // Rate limiter not available
        }

        if (rateLimited) continue;

        // v8.6: Check circuit breaker before restarting
        const breaker = getCircuitBreaker();
        const circuitState = breaker?.getLoopState(loopStatus.name);

        runtimeLog("error", `Stale loop detected: "${loopStatus.name}" — ${staleReason} (priority: ${loopStatus.priority}, circuit: ${circuitState?.state ?? "N/A"}, classifier: ${classification?.category ?? "N/A"}, strategy: ${classification?.strategy ?? "default"})`, {
          component: "RuntimeWatchdog",
        });

        // v8.7: Apply failure classifier strategies to circuit breaker
        if (classification) {
          if (classification.strategy === "open_circuit_fast") {
            // Record extra failures (weight - 1) to force circuit open faster
            for (let w = 1; w < classification.weight; w++) {
              breaker?.recordFailure(loopStatus.name);
            }
          }
          // pause_dependents: already handled above via dependency graph notifyFailure
        }

        // Auto-restart if configured AND circuit breaker allows it
        if (this.config.autoRestart) {
          if (circuitState && !breaker?.canRestart(loopStatus.name)) {
            this.stats.totalRestartFailures++;
            runtimeLog("error", `Watchdog BLOCKED restart of "${loopStatus.name}" — circuit breaker is ${circuitState.state} (cooldown remaining: ${Math.round(circuitState.remainingCooldownMs / 1000)}s)`, {
              component: "RuntimeWatchdog",
            });
            // Still record the failure for the circuit breaker
            breaker?.recordFailure(loopStatus.name);
          } else if (classification && classification.extraDelayMs > 0) {
            // v8.7: Delayed restart based on classifier recommendation
            runtimeLog("warn", `Watchdog scheduling DELAYED restart of "${loopStatus.name}" in ${classification.extraDelayMs}ms (strategy: ${classification.strategy}, category: ${classification.category})`, {
              component: "RuntimeWatchdog",
            });
            const delayMs = classification.extraDelayMs;
            const loopName = loopStatus.name;
            setTimeout(() => {
              try {
                stopLoop(loopName);
                startLoop(loopName);
                breaker?.recordFailure(loopName);
                // Notify dependency graph of recovery
                try {
                  const { getDependencyGraph } = require("@/lib/execution/dependencyGraph");
                  getDependencyGraph()?.notifyRecovery(loopName);
                } catch {
                  // Dependency graph not available
                }
                runtimeLog("warn", `Watchdog completed delayed restart of "${loopName}"`, {
                  component: "RuntimeWatchdog",
                });
              } catch (err) {
                const errorStr = err instanceof Error ? err.message : String(err);
                runtimeLog("error", `Watchdog failed delayed restart of "${loopName}": ${errorStr}`, {
                  component: "RuntimeWatchdog",
                });
              }
            }, delayMs);
          } else {
            try {
              stopLoop(loopStatus.name);
              startLoop(loopStatus.name);
              this.stats.totalRestarts++;

              // Record failure in circuit breaker (watchdog restart = loop was failing)
              breaker?.recordFailure(loopStatus.name);

              // v8.9: Notify dependency graph of recovery
              try {
                const { getDependencyGraph } = require("@/lib/execution/dependencyGraph");
                getDependencyGraph()?.notifyRecovery(loopStatus.name);
              } catch {
                // Dependency graph not available
              }

              runtimeLog("warn", `Watchdog restarted stale loop "${loopStatus.name}" (total restarts: ${this.stats.totalRestarts}, circuit: ${circuitState?.state ?? "CLOSED"}, classifier: ${classification?.category ?? "N/A"})`, {
                component: "RuntimeWatchdog",
              });
            } catch (err) {
              this.stats.totalRestartFailures++;
              const errorStr = err instanceof Error ? err.message : String(err);
              runtimeLog("error", `Watchdog failed to restart loop "${loopStatus.name}": ${errorStr}`, {
                component: "RuntimeWatchdog",
              });
            }
          }
        }
      }
    }

    // Log summary on first check or when stale detected
    if (this.stats.totalChecks === 1 || staleThisCheck > 0) {
      const activeLoops = supervisorStatus.loops.filter((l) => l.running).length;
      runtimeLog(
        staleThisCheck > 0 ? "warn" : "info",
        `Watchdog check #${this.stats.totalChecks}: ${activeLoops} active loops, ${staleThisCheck} stale`,
        { component: "RuntimeWatchdog" }
      );
    }
  }

  // ══════════════════════════════════════════════════════════
  // QUERY
  // ══════════════════════════════════════════════════════════

  /**
   * Get the status of all monitored loops.
   *
   * @returns Array of watchdog loop statuses
   */
  getLoopStatuses(): WatchdogLoopStatus[] {
    const supervisorStatus = getSupervisorStatus();
    const now = Date.now();

    return supervisorStatus.loops
      .filter((l) => !this.config.skipLoops.includes(l.name))
      .map((l) => {
        const customTimeout = this.config.loopTimeouts[l.name];
        const maxAllowedStaleMs = customTimeout ??
          l.baseIntervalMs * this.config.staleMultiplier;

        const staleMs = l.lastRunAt > 0 ? now - l.lastRunAt : now;
        const isStale = l.running && staleMs > maxAllowedStaleMs;

        return {
          name: l.name,
          priority: l.priority,
          running: l.running,
          lastRunAt: l.lastRunAt,
          staleMs,
          stale: isStale,
          restarted: false,
          maxAllowedStaleMs,
        };
      });
  }

  /**
   * Get watchdog statistics.
   *
   * @returns WatchdogStats snapshot
   */
  getStats(): WatchdogStats {
    const statuses = this.getLoopStatuses();
    // v8.7-v8.9: Gather resilience layer stats
    let rateLimiterActive = false;
    let classifierActive = false;
    let depGraphActive = false;
    let rateLimitStats: Record<string, unknown> | null = null;
    let classifierStats: Record<string, unknown> | null = null;
    let depGraphStats: Record<string, unknown> | null = null;

    try {
      const { getRestartRateLimiter } = require("@/lib/execution/restartRateLimiter");
      const limiter = getRestartRateLimiter();
      if (limiter) {
        rateLimiterActive = true;
        rateLimitStats = limiter.getStats() as unknown as Record<string, unknown>;
      }
    } catch { /* not available */ }

    try {
      const { getFailureClassifier } = require("@/lib/execution/failureClassifier");
      const classifier = getFailureClassifier();
      if (classifier) {
        classifierActive = true;
        classifierStats = classifier.getStats() as unknown as Record<string, unknown>;
      }
    } catch { /* not available */ }

    try {
      const { getDependencyGraph } = require("@/lib/execution/dependencyGraph");
      const graph = getDependencyGraph();
      if (graph) {
        depGraphActive = true;
        depGraphStats = graph.getStats() as unknown as Record<string, unknown>;
      }
    } catch { /* not available */ }

    return {
      totalChecks: this.stats.totalChecks,
      totalStaleDetected: this.stats.totalStaleDetected,
      totalRestarts: this.stats.totalRestarts,
      totalRestartFailures: this.stats.totalRestartFailures,
      monitoredCount: statuses.length,
      staleCount: statuses.filter((s) => s.stale).length,
      lastCheckAt: this.stats.lastCheckAt,
      selfRunning: this.running,
      config: { ...this.config },
      resilience: {
        rate_limiter_active: rateLimiterActive,
        classifier_active: classifierActive,
        dependency_graph_active: depGraphActive,
        rate_limit_stats: rateLimitStats,
        classifier_stats: classifierStats,
        dependency_stats: depGraphStats,
      },
    };
  }

  /**
   * Check if the watchdog loop is running.
   */
  isRunning(): boolean {
    return this.running;
  }
}

// ── Singleton Management ───────────────────────────────────

/**
 * Initialize the runtime watchdog singleton.
 *
 * @param config - Optional configuration overrides
 * @returns The singleton RuntimeWatchdog instance
 */
export function initRuntimeWatchdog(config?: Partial<WatchdogConfig>): RuntimeWatchdog {
  const g = globalThis as unknown as Record<string, unknown>;
  if (!g[WATCHDOG_KEY]) {
    g[WATCHDOG_KEY] = new RuntimeWatchdog(config);
    runtimeLog("info", "Phoenix Runtime Watchdog initialized", {
      component: "RuntimeWatchdog",
    });
  }
  return g[WATCHDOG_KEY] as RuntimeWatchdog;
}

/**
 * Get the runtime watchdog singleton.
 *
 * @returns The singleton RuntimeWatchdog instance, or undefined
 */
export function getRuntimeWatchdog(): RuntimeWatchdog | undefined {
  const g = globalThis as unknown as Record<string, unknown>;
  return g[WATCHDOG_KEY] as RuntimeWatchdog | undefined;
}
