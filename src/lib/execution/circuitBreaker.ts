// ============================================================
// Phoenix v8.6 — Loop Circuit Breaker
//
// Prevents cascading restart storms.
//
// Problem: When loop A restarts, it may destabilize loop B,
// which restarts and destabilizes loop A — infinite restart loop.
// The watchdog keeps restarting stale loops → CPU/memory storm.
//
// Solution: Resilience4j-style circuit breaker per loop.
//   CLOSED   → Normal operation (failures counted in window)
//   OPEN     → Loop DISABLED for cooldown period
//   HALF-OPEN → Allow ONE test execution to probe recovery
//
// Architecture: RuntimeWatchdog → LoopCircuitBreaker → stopLoop/startLoop
// ============================================================

import {
  stopLoop,
  startLoop,
  getSupervisorStatus,
  runtimeLog,
} from "@/lib/runtime-supervisor";

// ── Types ───────────────────────────────────────────────────

/** Circuit breaker states */
export type CircuitState = "CLOSED" | "OPEN" | "HALF_OPEN";

/** Circuit breaker configuration per loop */
export interface CircuitBreakerConfig {
  /** Failure count in window that triggers OPEN (default: 5) */
  failureThreshold: number;
  /** Time window in ms for counting failures (default: 300_000 = 5min) */
  failureWindowMs: number;
  /** How long to stay OPEN before transitioning to HALF_OPEN (default: 60_000 = 1min) */
  openCooldownMs: number;
  /** How many test executions to allow in HALF_OPEN (default: 1) */
  halfOpenTestCount: number;
  /** Whether to automatically transition CLOSED→HALF_OPEN after cooldown (default: true) */
  autoTransition: boolean;
}

/** Per-loop circuit breaker state */
export interface LoopCircuitState {
  /** Loop name */
  loopName: string;
  /** Current circuit state */
  state: CircuitState;
  /** Timestamps of recent failures (within window) */
  failureTimestamps: number[];
  /** Total times the circuit opened */
  totalOpenCount: number;
  /** Total times the circuit closed (successful recovery) */
  totalCloseCount: number;
  /** Total times a HALF_OPEN test succeeded */
  totalHalfOpenSuccess: number;
  /** Total times a HALF_OPEN test failed (re-opens circuit) */
  totalHalfOpenFailure: number;
  /** When the circuit last opened */
  lastOpenedAt: number | null;
  /** When the circuit last closed */
  lastClosedAt: number | null;
  /** Remaining cooldown ms (0 when not OPEN) */
  remainingCooldownMs: number;
  /** Current failure count in window */
  currentFailureCount: number;
}

/** Global circuit breaker statistics */
export interface CircuitBreakerStats {
  /** Total loops being monitored */
  monitoredCount: number;
  /** Loops currently in OPEN state */
  openCount: number;
  /** Loops currently in HALF_OPEN state */
  halfOpenCount: number;
  /** Loops currently in CLOSED state */
  closedCount: number;
  /** All loop circuit states */
  loops: LoopCircuitState[];
  /** Global config */
  config: Required<CircuitBreakerConfig>;
}

// ── Defaults ────────────────────────────────────────────────

export const DEFAULT_CIRCUIT_CONFIG: Required<CircuitBreakerConfig> = {
  failureThreshold: 5,
  failureWindowMs: 300_000, // 5 minutes
  openCooldownMs: 60_000,  // 1 minute
  halfOpenTestCount: 1,
  autoTransition: true,
};

// ── LoopCircuitBreaker ─────────────────────────────────────

/**
 * Circuit breaker for supervisor loops.
 *
 * Tracks failure counts per loop within a sliding time window.
 * When failures exceed the threshold, the circuit opens (loop
 * disabled). After cooldown, transitions to HALF_OPEN (allows
 * one test execution). On success, closes again.
 *
 * This prevents the cascading restart storm pattern:
 *   loop A restarts → destabilizes B → B restarts → ...
 *
 * @example
 * ```ts
 * const breaker = new LoopCircuitBreaker();
 * breaker.recordFailure("scheduler");
 * const state = breaker.canRestart("scheduler"); // true or false
 * ```
 */
export class LoopCircuitBreaker {
  /** Per-loop circuit state */
  private loops: Map<string, LoopCircuitState>;

  /** Global configuration */
  private config: Required<CircuitBreakerConfig>;

  /** Global singleton key */
  private static readonly KEY = "__phoenixLoopCircuitBreaker";

  constructor(config?: Partial<CircuitBreakerConfig>) {
    this.loops = new Map();
    this.config = { ...DEFAULT_CIRCUIT_CONFIG, ...config };
  }

  // ══════════════════════════════════════════════════════════
  // CIRCUIT OPERATIONS
  // ══════════════════════════════════════════════════════════

  /**
   * Record a failure for a loop (e.g., watchdog detected it stale).
   *
   * Adds the failure timestamp to the sliding window.
   * If the failure count exceeds threshold, opens the circuit.
   *
   * @param loopName - The loop that failed
   */
  recordFailure(loopName: string): void {
    const now = Date.now();
    const state = this.ensureState(loopName);

    // Prune old failures outside the window
    state.failureTimestamps = state.failureTimestamps.filter(
      (ts) => now - ts < this.config.failureWindowMs
    );

    // Add new failure
    state.failureTimestamps.push(now);
    state.currentFailureCount = state.failureTimestamps.length;

    // Check if we should transition to OPEN
    if (
      state.state === "CLOSED" &&
      state.currentFailureCount >= this.config.failureThreshold
    ) {
      this.transitionToOpen(state, now);
    } else if (
      state.state === "HALF_OPEN" &&
      state.currentFailureCount >= this.config.halfOpenTestCount
    ) {
      // HALF_OPEN test failed → re-open the circuit
      state.totalHalfOpenFailure++;
      this.transitionToOpen(state, now);
    }

    runtimeLog(
      state.state === "OPEN" ? "error" : "warn",
      `Circuit breaker: ${loopName} failure recorded (${state.currentFailureCount}/${this.config.failureThreshold}, state: ${state.state})`,
      { component: "CircuitBreaker" }
    );
  }

  /**
   * Record a success for a loop (e.g., loop completed a tick successfully after restart).
   *
   * @param loopName - The loop that succeeded
   */
  recordSuccess(loopName: string): void {
    const state = this.ensureState(loopName);
    const now = Date.now();

    if (state.state === "HALF_OPEN") {
      // HALF_OPEN test succeeded → close the circuit
      state.totalHalfOpenSuccess++;
      this.transitionToClosed(state, now);
    } else if (state.state === "CLOSED") {
      // In CLOSED state, success resets the failure count
      state.failureTimestamps = state.failureTimestamps.filter(
        (ts) => now - ts < this.config.failureWindowMs
      );
      state.currentFailureCount = state.failureTimestamps.length;
    }
  }

  /**
   * Check if a loop is allowed to be restarted.
   *
   * Returns true if:
   *   - Circuit is CLOSED (normal operation)
   *   - Circuit is HALF_OPEN and test count not exceeded
   *
   * Returns false if:
   *   - Circuit is OPEN (loop is disabled)
   *   - Circuit is HALF_OPEN and test count already used
   *
   * If autoTransition is enabled, OPEN circuits that have
   * exceeded their cooldown are transitioned to HALF_OPEN.
   *
   * @param loopName - The loop to check
   * @returns Whether the loop can be restarted
   */
  canRestart(loopName: string): boolean {
    const state = this.ensureState(loopName);
    const now = Date.now();

    // Auto-transition OPEN → HALF_OPEN if cooldown expired
    if (
      this.config.autoTransition &&
      state.state === "OPEN" &&
      state.lastOpenedAt !== null &&
      now - state.lastOpenedAt >= this.config.openCooldownMs
    ) {
      this.transitionToHalfOpen(state, now);
    }

    switch (state.state) {
      case "CLOSED":
        return true;
      case "HALF_OPEN":
        // Allow if we haven't used our test quota
        const recentFailures = state.failureTimestamps.filter(
          (ts) => ts >= (state.lastOpenedAt ?? 0)
        ).length;
        return recentFailures < this.config.halfOpenTestCount;
      case "OPEN":
        return false;
    }
  }

  /**
   * Manually reset a loop's circuit breaker to CLOSED.
   *
   * @param loopName - The loop to reset
   */
  reset(loopName: string): void {
    const state = this.ensureState(loopName);
    this.transitionToClosed(state, Date.now());
    runtimeLog("info", `Circuit breaker: ${loopName} manually reset to CLOSED`, {
      component: "CircuitBreaker",
    });
  }

  /**
   * Manually open a loop's circuit breaker (force disable).
   *
   * @param loopName - The loop to disable
   */
  forceOpen(loopName: string): void {
    const state = this.ensureState(loopName);
    this.transitionToOpen(state, Date.now());
    runtimeLog("warn", `Circuit breaker: ${loopName} force-opened (loop disabled)`, {
      component: "CircuitBreaker",
    });
  }

  // ══════════════════════════════════════════════════════════
  // QUERY
  // ══════════════════════════════════════════════════════════

  /**
   * Get circuit state for a specific loop.
   *
   * @param loopName - The loop to query
   * @returns Circuit state, or null if loop is not tracked
   */
  getLoopState(loopName: string): LoopCircuitState | null {
    return this.loops.get(loopName) ?? null;
  }

  /**
   * Get circuit states for all registered supervisor loops.
   *
   * Automatically discovers loops from the supervisor and
   * creates circuit state entries for new ones.
   *
   * @returns All loop circuit states
   */
  getAllStates(): LoopCircuitState[] {
    const supervisorStatus = getSupervisorStatus();
    const now = Date.now();

    // Discover new loops
    for (const loop of supervisorStatus.loops) {
      if (!this.loops.has(loop.name)) {
        this.ensureState(loop.name);
      }
    }

    // Update remaining cooldowns and prune old failures
    const states: LoopCircuitState[] = [];
    for (const [name, state] of this.loops) {
      // Prune old failures
      state.failureTimestamps = state.failureTimestamps.filter(
        (ts) => now - ts < this.config.failureWindowMs
      );
      state.currentFailureCount = state.failureTimestamps.length;

      // Compute remaining cooldown
      if (state.state === "OPEN" && state.lastOpenedAt !== null) {
        state.remainingCooldownMs = Math.max(
          0,
          this.config.openCooldownMs - (now - state.lastOpenedAt)
        );
      } else {
        state.remainingCooldownMs = 0;
      }

      states.push({ ...state });
    }

    return states;
  }

  /**
   * Get global circuit breaker statistics.
   *
   * @returns CircuitBreakerStats snapshot
   */
  getStats(): CircuitBreakerStats {
    const states = this.getAllStates();
    return {
      monitoredCount: states.length,
      openCount: states.filter((s) => s.state === "OPEN").length,
      halfOpenCount: states.filter((s) => s.state === "HALF_OPEN").length,
      closedCount: states.filter((s) => s.state === "CLOSED").length,
      loops: states,
      config: { ...this.config },
    };
  }

  /**
   * Get the global configuration.
   */
  getConfig(): Required<CircuitBreakerConfig> {
    return { ...this.config };
  }

  // ══════════════════════════════════════════════════════════
  // STATE TRANSITIONS
  // ══════════════════════════════════════════════════════════

  private transitionToOpen(state: LoopCircuitState, now: number): void {
    const prevState = state.state;
    state.state = "OPEN";
    state.lastOpenedAt = now;
    state.totalOpenCount++;
    state.remainingCooldownMs = this.config.openCooldownMs;

    runtimeLog(
      "error",
      `Circuit breaker: "${state.loopName}" OPENED (${prevState}→OPEN, failures: ${state.currentFailureCount}/${this.config.failureThreshold}, cooldown: ${Math.round(this.config.openCooldownMs / 1000)}s)`,
      { component: "CircuitBreaker" }
    );

    // Actually stop the loop if it's running
    if (prevState !== "OPEN") {
      try {
        stopLoop(state.loopName);
        runtimeLog("warn", `Circuit breaker stopped loop "${state.loopName}"`, {
          component: "CircuitBreaker",
        });
      } catch {
        // Loop may not exist or already stopped
      }
    }
  }

  private transitionToHalfOpen(state: LoopCircuitState, now: number): void {
    state.state = "HALF_OPEN";
    // Clear failures from the OPEN period — start fresh for test
    state.failureTimestamps = state.failureTimestamps.filter(
      (ts) => ts >= (state.lastOpenedAt ?? 0)
    );
    state.currentFailureCount = state.failureTimestamps.length;

    runtimeLog(
      "info",
      `Circuit breaker: "${state.loopName}" HALF_OPEN (allowing ${this.config.halfOpenTestCount} test execution(s))`,
      { component: "CircuitBreaker" }
    );

    // Attempt to restart the loop for the test
    try {
      startLoop(state.loopName);
    } catch {
      // Loop may not exist
    }
  }

  private transitionToClosed(state: LoopCircuitState, now: number): void {
    state.state = "CLOSED";
    state.lastClosedAt = now;
    state.totalCloseCount++;
    state.failureTimestamps = [];
    state.currentFailureCount = 0;
    state.remainingCooldownMs = 0;

    runtimeLog(
      "info",
      `Circuit breaker: "${state.loopName}" CLOSED (circuit recovered, total opens: ${state.totalOpenCount})`,
      { component: "CircuitBreaker" }
    );
  }

  /**
   * Ensure a circuit state entry exists for a loop.
   */
  private ensureState(loopName: string): LoopCircuitState {
    if (!this.loops.has(loopName)) {
      this.loops.set(loopName, {
        loopName,
        state: "CLOSED",
        failureTimestamps: [],
        totalOpenCount: 0,
        totalCloseCount: 0,
        totalHalfOpenSuccess: 0,
        totalHalfOpenFailure: 0,
        lastOpenedAt: null,
        lastClosedAt: null,
        remainingCooldownMs: 0,
        currentFailureCount: 0,
      });
    }
    return this.loops.get(loopName)!;
  }
}

// ── Singleton Management ───────────────────────────────────

const BREAKER_KEY = "__phoenixLoopCircuitBreaker";

/**
 * Initialize the loop circuit breaker singleton.
 *
 * @param config - Optional configuration overrides
 * @returns The singleton LoopCircuitBreaker instance
 */
export function initCircuitBreaker(config?: Partial<CircuitBreakerConfig>): LoopCircuitBreaker {
  const g = globalThis as unknown as Record<string, unknown>;
  if (!g[BREAKER_KEY]) {
    g[BREAKER_KEY] = new LoopCircuitBreaker(config);
    runtimeLog("info", "Phoenix Loop Circuit Breaker v8.6 initialized", {
      component: "CircuitBreaker",
    });
  }
  return g[BREAKER_KEY] as LoopCircuitBreaker;
}

/**
 * Get the loop circuit breaker singleton.
 *
 * @returns The singleton LoopCircuitBreaker instance, or undefined if not initialized
 */
export function getCircuitBreaker(): LoopCircuitBreaker | undefined {
  const g = globalThis as unknown as Record<string, unknown>;
  return g[BREAKER_KEY] as LoopCircuitBreaker | undefined;
}
