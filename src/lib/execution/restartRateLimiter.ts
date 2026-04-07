// ============================================================
// Phoenix v8.7 — Loop Restart Rate Limiter
//
// Prevents CPU waste from excessive restarts.
//
// Problem: Even with a circuit breaker, the watchdog can restart
// loops frequently when they flake. Each restart costs CPU,
// memory allocation, and potentially destabilizes other loops.
//
// Solution: Sliding window rate limiter per loop.
//   - Track restart timestamps
//   - Enforce max N restarts per window
//   - Return "next allowed" timestamp when rate limited
//   - Per-loop or global limits
//
// Integration: RuntimeWatchdog → RestartRateLimiter → pace restarts
//
// Pattern: Token bucket variant — burst allowed, sustained throttled
// ============================================================

// ── Types ───────────────────────────────────────────────────

/** Rate limiter configuration */
export interface RestartRateLimiterConfig {
  /** Maximum restarts allowed per window (default: 3) */
  maxRestartsPerWindow: number;
  /** Time window in ms (default: 60_000 = 1min) */
  windowMs: number;
  /** Whether to apply a global limit across all loops (default: true) */
  globalLimit: boolean;
  /** Global max restarts per window (default: 10) */
  globalMaxRestartsPerWindow: number;
  /** Minimum delay between ANY two restarts in ms (default: 5_000 = 5s) */
  minRestartIntervalMs: number;
  /** Per-loop override limits (loopName → maxRestarts) */
  perLoopLimits: Record<string, number>;
}

/** Per-loop rate limiter state */
export interface LoopRateLimitState {
  /** Loop name */
  loopName: string;
  /** Timestamps of recent restarts (within window) */
  restartTimestamps: number[];
  /** Current restart count in window */
  currentCount: number;
  /** Whether the loop is currently rate limited */
  rateLimited: boolean;
  /** When the next restart will be allowed (0 if not limited) */
  nextAllowedAt: number;
  /** Total times this loop has been rate limited */
  totalRateLimited: number;
  /** Total restarts allowed through */
  totalAllowed: number;
}

/** Global rate limiter statistics */
export interface RestartRateLimiterStats {
  /** Global restart timestamps (across all loops) */
  globalRestartTimestamps: number[];
  /** Global restart count in window */
  globalCurrentCount: number;
  /** Whether global limit is active */
  globalRateLimited: boolean;
  /** Per-loop states */
  loops: LoopRateLimitState[];
  /** Total restarts rate-limited across all loops */
  totalRateLimited: number;
  /** Total restarts allowed across all loops */
  totalAllowed: number;
  /** Config */
  config: Required<RestartRateLimiterConfig>;
}

// ── Defaults ────────────────────────────────────────────────

export const DEFAULT_RATE_LIMITER_CONFIG: Required<RestartRateLimiterConfig> = {
  maxRestartsPerWindow: 3,
  windowMs: 60_000, // 1 minute
  globalLimit: true,
  globalMaxRestartsPerWindow: 10,
  minRestartIntervalMs: 5_000, // 5 seconds between any restarts
  perLoopLimits: {},
};

// ── RestartRateLimiter ─────────────────────────────────────

/**
 * Rate limiter for loop restarts.
 *
 * Tracks restart timestamps per loop and globally. Before allowing
 * a restart, checks:
 * 1. Global window limit (max N total restarts in window)
 * 2. Per-loop window limit (max N restarts for this loop)
 * 3. Minimum interval between any two restarts
 *
 * Returns structured result indicating allowed/blocked + timing info.
 *
 * @example
 * ```ts
 * const limiter = new RestartRateLimiter();
 * const result = limiter.checkRestart("scheduler");
 * if (result.allowed) { restartLoop("scheduler"); }
 * else { console.log(`Wait ${result.waitMs}ms`); }
 * ```
 */
export class RestartRateLimiter {
  /** Per-loop restart timestamps */
  private loopTimestamps: Map<string, number[]>;

  /** Global restart timestamps (all loops) */
  private globalTimestamps: number[];

  /** Per-loop cumulative stats */
  private loopStats: Map<string, { totalRateLimited: number; totalAllowed: number }>;

  /** Global stats */
  private stats: { totalRateLimited: number; totalAllowed: number };

  /** Configuration */
  private config: Required<RestartRateLimiterConfig>;

  constructor(config?: Partial<RestartRateLimiterConfig>) {
    this.loopTimestamps = new Map();
    this.globalTimestamps = [];
    this.loopStats = new Map();
    this.stats = { totalRateLimited: 0, totalAllowed: 0 };
    this.config = { ...DEFAULT_RATE_LIMITER_CONFIG, ...config };
  }

  // ══════════════════════════════════════════════════════════
  // CORE OPERATIONS
  // ══════════════════════════════════════════════════════════

  /**
   * Check if a restart is allowed for a given loop.
   *
   * Checks in order:
   * 1. Minimum interval since last global restart
   * 2. Global window limit
   * 3. Per-loop window limit
   *
   * If allowed, records the restart timestamp.
   *
   * @param loopName - The loop to check
   * @returns Result with allowed/denied status and timing info
   */
  checkRestart(loopName: string): {
    allowed: boolean;
    reason?: string;
    waitMs: number;
  } {
    const now = Date.now();
    const loopLimit = this.config.perLoopLimits[loopName] ?? this.config.maxRestartsPerWindow;

    // 1. Check minimum interval between ANY two restarts
    if (this.globalTimestamps.length > 0) {
      const lastGlobalRestart = Math.max(...this.globalTimestamps);
      const elapsed = now - lastGlobalRestart;
      if (elapsed < this.config.minRestartIntervalMs) {
        const waitMs = this.config.minRestartIntervalMs - elapsed;
        this.recordRateLimited(loopName);
        return {
          allowed: false,
          reason: `min-interval: ${Math.round(waitMs / 1000)}s remaining (global min: ${this.config.minRestartIntervalMs}ms)`,
          waitMs,
        };
      }
    }

    // 2. Check global window limit
    if (this.config.globalLimit) {
      const prunedGlobal = this.globalTimestamps.filter(
        (ts) => now - ts < this.config.windowMs
      );
      this.globalTimestamps = prunedGlobal;

      if (prunedGlobal.length >= this.config.globalMaxRestartsPerWindow) {
        const oldest = prunedGlobal[0];
        const waitMs = this.config.windowMs - (now - oldest);
        this.recordRateLimited(loopName);
        return {
          allowed: false,
          reason: `global-limit: ${prunedGlobal.length}/${this.config.globalMaxRestartsPerWindow} restarts in window`,
          waitMs,
        };
      }
    }

    // 3. Check per-loop window limit
    const loopTs = this.loopTimestamps.get(loopName) ?? [];
    const prunedLoop = loopTs.filter((ts) => now - ts < this.config.windowMs);
    this.loopTimestamps.set(loopName, prunedLoop);

    if (prunedLoop.length >= loopLimit) {
      const oldest = prunedLoop[0];
      const waitMs = this.config.windowMs - (now - oldest);
      this.recordRateLimited(loopName);
      return {
        allowed: false,
        reason: `loop-limit: ${prunedLoop.length}/${loopLimit} restarts for "${loopName}" in window`,
        waitMs,
      };
    }

    // All checks passed — record the restart
    this.globalTimestamps.push(now);
    prunedLoop.push(now);
    this.loopTimestamps.set(loopName, prunedLoop);

    const loopStat = this.loopStats.get(loopName) ?? { totalRateLimited: 0, totalAllowed: 0 };
    loopStat.totalAllowed++;
    this.loopStats.set(loopName, loopStat);
    this.stats.totalAllowed++;

    return { allowed: true, waitMs: 0 };
  }

  /**
   * Record that a restart was rate-limited (internal helper).
   */
  private recordRateLimited(loopName: string): void {
    const loopStat = this.loopStats.get(loopName) ?? { totalRateLimited: 0, totalAllowed: 0 };
    loopStat.totalRateLimited++;
    this.loopStats.set(loopName, loopStat);
    this.stats.totalRateLimited++;
  }

  // ══════════════════════════════════════════════════════════
  // QUERY
  // ══════════════════════════════════════════════════════════

  /**
   * Get the rate limit state for a specific loop.
   */
  getLoopState(loopName: string): LoopRateLimitState | null {
    const now = Date.now();
    const timestamps = this.loopTimestamps.get(loopName) ?? [];
    const loopLimit = this.config.perLoopLimits[loopName] ?? this.config.maxRestartsPerWindow;
    const pruned = timestamps.filter((ts) => now - ts < this.config.windowMs);
    const loopStat = this.loopStats.get(loopName) ?? { totalRateLimited: 0, totalAllowed: 0 };

    if (pruned.length >= loopLimit) {
      const oldest = pruned[0];
      return {
        loopName,
        restartTimestamps: pruned,
        currentCount: pruned.length,
        rateLimited: true,
        nextAllowedAt: oldest + this.config.windowMs,
        totalRateLimited: loopStat.totalRateLimited,
        totalAllowed: loopStat.totalAllowed,
      };
    }

    return {
      loopName,
      restartTimestamps: pruned,
      currentCount: pruned.length,
      rateLimited: false,
      nextAllowedAt: 0,
      totalRateLimited: loopStat.totalRateLimited,
      totalAllowed: loopStat.totalAllowed,
    };
  }

  /**
   * Get global rate limiter statistics.
   */
  getStats(): RestartRateLimiterStats {
    const now = Date.now();
    // Discover loops from known registrations
    const supervisorLoops: string[] = [];
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { getSupervisorStatus } = require("@/lib/runtime-supervisor");
      const status = getSupervisorStatus();
      for (const l of status.loops) supervisorLoops.push(l.name);
    } catch {
      // Supervisor not available
    }

    // Discover loops
    const loopNames = new Set([
      ...this.loopTimestamps.keys(),
      ...this.loopStats.keys(),
      ...supervisorLoops,
    ]);

    return {
      globalRestartTimestamps: this.globalTimestamps.filter(
        (ts) => now - ts < this.config.windowMs
      ),
      globalCurrentCount: this.globalTimestamps.filter(
        (ts) => now - ts < this.config.windowMs
      ).length,
      globalRateLimited: this.config.globalLimit &&
        this.globalTimestamps.filter((ts) => now - ts < this.config.windowMs).length >=
          this.config.globalMaxRestartsPerWindow,
      loops: Array.from(loopNames).map((name) => this.getLoopState(name)!).filter(Boolean),
      totalRateLimited: this.stats.totalRateLimited,
      totalAllowed: this.stats.totalAllowed,
      config: { ...this.config },
    };
  }

  /**
   * Reset all rate limit state.
   */
  reset(): void {
    this.loopTimestamps.clear();
    this.globalTimestamps = [];
    this.loopStats.clear();
    this.stats = { totalRateLimited: 0, totalAllowed: 0 };
  }

  /**
   * Reset rate limit state for a specific loop.
   */
  resetLoop(loopName: string): void {
    this.loopTimestamps.delete(loopName);
    this.loopStats.delete(loopName);
  }
}

// ── Singleton Management ───────────────────────────────────

const RATE_LIMITER_KEY = "__phoenixRestartRateLimiter";

/**
 * Initialize the restart rate limiter singleton.
 */
export function initRestartRateLimiter(
  config?: Partial<RestartRateLimiterConfig>
): RestartRateLimiter {
  const g = globalThis as unknown as Record<string, unknown>;
  if (!g[RATE_LIMITER_KEY]) {
    g[RATE_LIMITER_KEY] = new RestartRateLimiter(config);
    // Use require for runtimeLog to avoid circular deps
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { runtimeLog } = require("@/lib/runtime-supervisor");
      runtimeLog("info", "Phoenix Restart Rate Limiter v8.7 initialized", {
        component: "RestartRateLimiter",
      });
    } catch {
      // Fallback if supervisor not loaded yet
    }
  }
  return g[RATE_LIMITER_KEY] as RestartRateLimiter;
}

/**
 * Get the restart rate limiter singleton.
 */
export function getRestartRateLimiter(): RestartRateLimiter | undefined {
  const g = globalThis as unknown as Record<string, unknown>;
  return g[RATE_LIMITER_KEY] as RestartRateLimiter | undefined;
}
