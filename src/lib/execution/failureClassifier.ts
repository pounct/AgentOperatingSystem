// ============================================================
// Phoenix v8.7 — Failure Classifier
//
// Categorizes loop failures by type to enable smart recovery.
//
// Problem: Currently all failures are treated equally.
// A transient timeout should be retried quickly, but a logic
// error should open the circuit faster. A dependency failure
// should pause dependent loops, not restart them.
//
// Solution: Failure classification engine with recovery policies.
//   - TRANSIENT  → Retry with normal backoff (network timeout, etc.)
//   - RESOURCE   → Backoff + delay (out of memory, DB full)
//   - LOGIC      → Open circuit fast (bug in code, will recur)
//   - DEPENDENCY → Cascade pause to dependents (external service down)
//   - TIMEOUT    → Retry with increased backoff
//
// Integration: RuntimeWatchdog → FailureClassifier → smart recovery
// ============================================================

import { runtimeLog } from "@/lib/runtime-supervisor";

// ── Types ───────────────────────────────────────────────────

/** Failure classification categories */
export type FailureCategory =
  | "TRANSIENT"
  | "RESOURCE"
  | "LOGIC"
  | "DEPENDENCY"
  | "TIMEOUT"
  | "UNKNOWN";

/** Recovery strategy per failure category */
export type RecoveryStrategy =
  | "retry_normal"      // Standard exponential backoff
  | "retry_delayed"     // Extra delay before retry (backoff + cooldown)
  | "open_circuit_fast" // Skip to OPEN state immediately
  | "pause_dependents"  // Pause loops that depend on this one
  | "retry_increased";  // Increase backoff multiplier

/** Classified failure with metadata */
export interface ClassifiedFailure {
  /** Failure category */
  category: FailureCategory;
  /** Recommended recovery strategy */
  strategy: RecoveryStrategy;
  /** Circuit breaker failure weight (1=normal, 2=heavy, 3=critical) */
  weight: number;
  /** Whether this failure should propagate to dependents */
  propagates: boolean;
  /** Extra delay in ms before any retry attempt */
  extraDelayMs: number;
  /** Human-readable description */
  description: string;
  /** Original error string (for diagnostics) */
  originalError: string;
  /** Timestamp of classification */
  classifiedAt: number;
}

/** Per-category failure statistics */
export interface CategoryStats {
  category: FailureCategory;
  count: number;
  lastSeenAt: number;
  lastStrategy: RecoveryStrategy | null;
  averageRecoveryTimeMs: number;
}

/** Classifier configuration */
export interface FailureClassifierConfig {
  /** Custom keyword → category mappings (default: built-in patterns) */
  customPatterns: Array<{
    pattern: RegExp;
    category: FailureCategory;
    weight?: number;
  }>;
  /** Per-category weight overrides (default: built-in weights) */
  categoryWeights: Partial<Record<FailureCategory, number>>;
  /** Per-category extra delay overrides */
  categoryExtraDelays: Partial<Record<FailureCategory, number>>;
  /** How many failures to keep in the rolling window (default: 100) */
  maxHistory: number;
}

/** Classifier statistics */
export interface FailureClassifierStats {
  /** Total failures classified */
  totalClassified: number;
  /** Per-category breakdown */
  byCategory: CategoryStats[];
  /** Recent failure history (last 20) */
  recentFailures: ClassifiedFailure[];
  /** Config snapshot */
  config: Required<FailureClassifierConfig>;
}

// ── Built-in Classification Patterns ───────────────────────

interface ClassificationPattern {
  pattern: RegExp;
  category: FailureCategory;
  strategy: RecoveryStrategy;
  weight: number;
  extraDelayMs: number;
  description: string;
}

const BUILT_IN_PATTERNS: ClassificationPattern[] = [
  // TRANSIENT — temporary network issues, temporary unavailability
  {
    pattern: /ECONNRESET|ECONNREFUSED|ETIMEDOUT|socket hang up|network/i,
    category: "TRANSIENT",
    strategy: "retry_normal",
    weight: 1,
    extraDelayMs: 0,
    description: "Network connectivity issue (temporary)",
  },
  {
    pattern: /503|service unavailable|temporarily unavailable/i,
    category: "TRANSIENT",
    strategy: "retry_normal",
    weight: 1,
    extraDelayMs: 2_000,
    description: "Service temporarily unavailable",
  },
  {
    pattern: /rate.?limit|too many requests|429/i,
    category: "TRANSIENT",
    strategy: "retry_delayed",
    weight: 1,
    extraDelayMs: 10_000,
    description: "Rate limited — back off before retry",
  },

  // TIMEOUT — operations taking too long
  {
    pattern: /timeout|timed out|deadline exceeded|abort signal/i,
    category: "TIMEOUT",
    strategy: "retry_increased",
    weight: 1,
    extraDelayMs: 5_000,
    description: "Operation timed out",
  },

  // RESOURCE — system resource exhaustion
  {
    pattern: /ENOMEM|out of memory|heap.*alloc|FATAL ERROR.*heap/i,
    category: "RESOURCE",
    strategy: "retry_delayed",
    weight: 2,
    extraDelayMs: 30_000,
    description: "Memory exhaustion — delay retry significantly",
  },
  {
    pattern: /ENOSPC|no space|disk full/i,
    category: "RESOURCE",
    strategy: "retry_delayed",
    weight: 2,
    extraDelayMs: 60_000,
    description: "Disk space exhaustion",
  },
  {
    pattern: /too many open files|EMFILE/i,
    category: "RESOURCE",
    strategy: "retry_delayed",
    weight: 2,
    extraDelayMs: 15_000,
    description: "File descriptor limit reached",
  },

  // DEPENDENCY — external service failures
  {
    pattern: /prisma|database|sqlite|db.*error|SQLITE/i,
    category: "DEPENDENCY",
    strategy: "pause_dependents",
    weight: 2,
    extraDelayMs: 5_000,
    description: "Database dependency failure",
  },
  {
    pattern: /provider.*unavailable|model.*not found|ollama/i,
    category: "DEPENDENCY",
    strategy: "pause_dependents",
    weight: 1,
    extraDelayMs: 10_000,
    description: "AI provider dependency failure",
  },
  {
    pattern: /upstream|dependency|service mesh|consul/i,
    category: "DEPENDENCY",
    strategy: "pause_dependents",
    weight: 2,
    extraDelayMs: 5_000,
    description: "Service dependency failure",
  },

  // LOGIC — code bugs, will recur
  {
    pattern: /TypeError|ReferenceError|SyntaxError|cannot read prop/i,
    category: "LOGIC",
    strategy: "open_circuit_fast",
    weight: 3,
    extraDelayMs: 0,
    description: "Code logic error — will recur, open circuit fast",
  },
  {
    pattern: /is not a function|is not defined|is not iterable/i,
    category: "LOGIC",
    strategy: "open_circuit_fast",
    weight: 3,
    extraDelayMs: 0,
    description: "Code reference error — will recur",
  },
  {
    pattern: /Cannot find module|MODULE_NOT_FOUND/i,
    category: "LOGIC",
    strategy: "open_circuit_fast",
    weight: 3,
    extraDelayMs: 0,
    description: "Module resolution error — will recur",
  },
];

// ── Defaults ────────────────────────────────────────────────

export const DEFAULT_CLASSIFIER_CONFIG: Required<FailureClassifierConfig> = {
  customPatterns: [],
  categoryWeights: {},
  categoryExtraDelays: {},
  maxHistory: 100,
};

// ── FailureClassifier ──────────────────────────────────────

/**
 * Classifies loop failures by type and determines recovery strategy.
 *
 * Uses pattern matching on error strings to categorize failures.
 * Each category maps to a recovery strategy that influences how
 * the watchdog and circuit breaker respond.
 *
 * @example
 * ```ts
 * const classifier = new FailureClassifier();
 * const result = classifier.classify("ECONNRESET: connection refused");
 * // result.category = "TRANSIENT", result.strategy = "retry_normal"
 * ```
 */
export class FailureClassifier {
  /** Combined patterns (built-in + custom) */
  private patterns: ClassificationPattern[];

  /** Per-category weight overrides */
  private categoryWeights: Record<FailureCategory, number>;

  /** Per-category extra delay overrides */
  private categoryExtraDelays: Record<FailureCategory, number>;

  /** Rolling failure history */
  private history: ClassifiedFailure[];

  /** Per-category cumulative stats */
  private categoryStats: Map<FailureCategory, {
    count: number;
    lastSeenAt: number;
    lastStrategy: RecoveryStrategy | null;
    recoveryTimes: number[];
  }>;

  /** Maximum history size */
  private maxHistory: number;

  /** Total classified */
  private totalClassified: number;

  constructor(config?: Partial<FailureClassifierConfig>) {
    const cfg = { ...DEFAULT_CLASSIFIER_CONFIG, ...config };

    // Merge built-in and custom patterns
    const customMapped: ClassificationPattern[] = cfg.customPatterns.map((p) => ({
      pattern: p.pattern,
      category: p.category,
      strategy: "retry_normal" as RecoveryStrategy,
      weight: p.weight ?? 1,
      extraDelayMs: 0,
      description: `Custom pattern: ${p.pattern.source}`,
    }));

    this.patterns = [...customMapped, ...BUILT_IN_PATTERNS];
    this.categoryWeights = {
      TRANSIENT: 1,
      RESOURCE: 2,
      LOGIC: 3,
      DEPENDENCY: 2,
      TIMEOUT: 1,
      UNKNOWN: 1,
      ...cfg.categoryWeights,
    };
    this.categoryExtraDelays = {
      TRANSIENT: 0,
      RESOURCE: 30_000,
      LOGIC: 0,
      DEPENDENCY: 5_000,
      TIMEOUT: 5_000,
      UNKNOWN: 0,
      ...cfg.categoryExtraDelays,
    };
    this.history = [];
    this.categoryStats = new Map();
    this.maxHistory = cfg.maxHistory;
    this.totalClassified = 0;
  }

  // ══════════════════════════════════════════════════════════
  // CLASSIFICATION
  // ══════════════════════════════════════════════════════════

  /**
   * Classify an error string into a failure category.
   *
   * Matches against all patterns (custom first, then built-in).
   * First match wins. Falls back to UNKNOWN if no pattern matches.
   *
   * @param errorString - The error message/stack to classify
   * @param loopName - Optional loop name for logging context
   * @returns ClassifiedFailure with category, strategy, and metadata
   */
  classify(errorString: string, loopName?: string): ClassifiedFailure {
    const now = Date.now();
    const truncatedError = errorString.length > 500
      ? errorString.slice(0, 500) + "..."
      : errorString;

    // Try all patterns (custom first since they're prepended)
    let matched: ClassificationPattern | null = null;
    for (const p of this.patterns) {
      if (p.pattern.test(truncatedError)) {
        matched = p;
        break;
      }
    }

    const category: FailureCategory = matched?.category ?? "UNKNOWN";
    const strategy: RecoveryStrategy = matched?.strategy ?? "retry_normal";
    const weight = this.categoryWeights[category];
    const extraDelayMs = matched?.extraDelayMs ?? this.categoryExtraDelays[category] ?? 0;
    const propagates = category === "DEPENDENCY";

    const result: ClassifiedFailure = {
      category,
      strategy,
      weight,
      propagates,
      extraDelayMs,
      description: matched?.description ?? "Unknown failure pattern",
      originalError: truncatedError,
      classifiedAt: now,
    };

    // Update history (ring buffer)
    this.history.push(result);
    if (this.history.length > this.maxHistory) {
      this.history.shift();
    }

    // Update category stats
    const stats = this.categoryStats.get(category) ?? {
      count: 0,
      lastSeenAt: 0,
      lastStrategy: null,
      recoveryTimes: [],
    };
    stats.count++;
    stats.lastSeenAt = now;
    stats.lastStrategy = strategy;
    this.categoryStats.set(category, stats);

    this.totalClassified++;

    // Log classification
    if (category !== "UNKNOWN") {
      runtimeLog("warn", `Failure classified: ${category} → ${strategy} (weight: ${weight}, loop: ${loopName ?? "unknown"}, desc: ${result.description})`, {
        component: "FailureClassifier",
      });
    } else {
      runtimeLog("warn", `Failure classified: UNKNOWN → retry_normal (unmatched pattern, loop: ${loopName ?? "unknown"})`, {
        component: "FailureClassifier",
      });
    }

    return result;
  }

  /**
   * Record a recovery time for a category (called when a loop
   * successfully recovers after a classified failure).
   */
  recordRecovery(category: FailureCategory, recoveryTimeMs: number): void {
    const stats = this.categoryStats.get(category);
    if (stats) {
      stats.recoveryTimes.push(recoveryTimeMs);
      // Keep only last 20 recovery times per category
      if (stats.recoveryTimes.length > 20) {
        stats.recoveryTimes.shift();
      }
    }
  }

  // ══════════════════════════════════════════════════════════
  // QUERY
  // ══════════════════════════════════════════════════════════

  /**
   * Get statistics for all failure categories.
   */
  getStats(): FailureClassifierStats {
    const categories: FailureCategory[] = [
      "TRANSIENT", "RESOURCE", "LOGIC", "DEPENDENCY", "TIMEOUT", "UNKNOWN",
    ];

    return {
      totalClassified: this.totalClassified,
      byCategory: categories.map((cat) => {
        const stats = this.categoryStats.get(cat);
        const recoveryTimes = stats?.recoveryTimes ?? [];
        const avgRecovery = recoveryTimes.length > 0
          ? Math.round(recoveryTimes.reduce((a, b) => a + b, 0) / recoveryTimes.length)
          : 0;
        return {
          category: cat,
          count: stats?.count ?? 0,
          lastSeenAt: stats?.lastSeenAt ?? 0,
          lastStrategy: stats?.lastStrategy ?? null,
          averageRecoveryTimeMs: avgRecovery,
        };
      }),
      recentFailures: this.history.slice(-20),
      config: {
        customPatterns: [],
        categoryWeights: { ...this.categoryWeights },
        categoryExtraDelays: { ...this.categoryExtraDelays },
        maxHistory: this.maxHistory,
      },
    };
  }

  /**
   * Get the most recent failure for a specific loop (if tracked).
   */
  getMostRecentCategory(loopName?: string): FailureCategory | null {
    // We don't track per-loop in history, but the most recent classification
    // gives a reasonable signal
    if (this.history.length === 0) return null;
    return this.history[this.history.length - 1].category;
  }

  /**
   * Get the recommended circuit breaker weight for a category.
   */
  getCategoryWeight(category: FailureCategory): number {
    return this.categoryWeights[category];
  }

  /**
   * Get the recommended extra delay for a category.
   */
  getCategoryExtraDelay(category: FailureCategory): number {
    return this.categoryExtraDelays[category] ?? 0;
  }

  /**
   * Reset all classification state.
   */
  reset(): void {
    this.history = [];
    this.categoryStats.clear();
    this.totalClassified = 0;
  }
}

// ── Singleton Management ───────────────────────────────────

const CLASSIFIER_KEY = "__phoenixFailureClassifier";

/**
 * Initialize the failure classifier singleton.
 */
export function initFailureClassifier(
  config?: Partial<FailureClassifierConfig>
): FailureClassifier {
  const g = globalThis as unknown as Record<string, unknown>;
  if (!g[CLASSIFIER_KEY]) {
    g[CLASSIFIER_KEY] = new FailureClassifier(config);
    runtimeLog("info", "Phoenix Failure Classifier v8.7 initialized", {
      component: "FailureClassifier",
    });
  }
  return g[CLASSIFIER_KEY] as FailureClassifier;
}

/**
 * Get the failure classifier singleton.
 */
export function getFailureClassifier(): FailureClassifier | undefined {
  const g = globalThis as unknown as Record<string, unknown>;
  return g[CLASSIFIER_KEY] as FailureClassifier | undefined;
}
