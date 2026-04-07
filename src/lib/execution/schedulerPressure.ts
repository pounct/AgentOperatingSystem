// ============================================================
// Phoenix v8.5 — Scheduler Backpressure Controller
//
// Provides queue pressure signals to the scheduler, transforming
// it from a naive consumer into an adaptive scheduler.
//
// Without backpressure, the scheduler keeps accepting tasks
// even when:
//   - Engine is saturated
//   - Execution store is large
//   - Telemetry is lagging
//   - System memory is pressured
//
// Pattern: High watermarks
//   queue > 500 → slow intake
//   queue > 1000 → reject intake
//   queue > 2000 → emergency (drain only)
//
// Placement: scheduler reads pressure signals before enqueueing
// ============================================================

import { runtimeLog } from "@/lib/runtime-supervisor";

// ── Types ───────────────────────────────────────────────────

/** Pressure levels (ordered by severity) */
export type PressureLevel = "low" | "medium" | "high" | "critical" | "emergency";

/** Pressure signals — what the scheduler should consider */
export interface PressureSignals {
  /** Current scheduler queue size */
  queueSize: number;
  /** Active/running task count */
  runningTasks: number;
  /** Execution engine store size */
  storeSize: number;
  /** System memory pressure (0-1, estimated) */
  memoryPressure: number;
  /** Whether the execution engine has capacity */
  engineHasCapacity: boolean;
}

/** Pressure assessment result */
export interface PressureAssessment {
  /** Current pressure level */
  level: PressureLevel;
  /** Whether new tasks should be admitted */
  shouldAdmit: boolean;
  /** Whether the scheduler should slow down processing */
  shouldSlow: boolean;
  /** Whether to drain queue without accepting new tasks */
  emergency: boolean;
  /** Suggested delay multiplier for processing (1.0 = normal) */
  processingDelayMultiplier: number;
  /** Signals that produced this assessment */
  signals: PressureSignals;
  /** Which signal triggered the highest pressure */
  triggeredBy: string;
}

/** Pressure controller configuration */
export interface SchedulerPressureConfig {
  /** Queue size to start slowing intake (default: 500) */
  slowThreshold: number;
  /** Queue size to reject new intake (default: 1000) */
  rejectThreshold: number;
  /** Queue size to trigger emergency mode (default: 2000) */
  emergencyThreshold: number;
  /** Maximum concurrent running tasks (default: 20) */
  maxRunningTasks: number;
  /** Maximum execution store size (default: 5000) */
  maxStoreSize: number;
  /** Memory pressure to start slowing (0-1, default: 0.75) */
  memorySlowThreshold: number;
  /** Memory pressure to reject (0-1, default: 0.9) */
  memoryRejectThreshold: number;
}

/** Default pressure configuration */
export const DEFAULT_PRESSURE_CONFIG: SchedulerPressureConfig = {
  slowThreshold: 500,
  rejectThreshold: 1000,
  emergencyThreshold: 2000,
  maxRunningTasks: 20,
  maxStoreSize: 5000,
  memorySlowThreshold: 0.75,
  memoryRejectThreshold: 0.9,
};

/** Pressure statistics */
export interface PressureStats {
  /** Total assessments performed */
  totalAssessments: number;
  /** Count per pressure level */
  levelCounts: Record<PressureLevel, number>;
  /** Current pressure level */
  currentLevel: PressureLevel;
  /** Last assessment timestamp */
  lastAssessmentAt: number;
  /** Active configuration */
  config: SchedulerPressureConfig;
}

// ── SchedulerPressureController ─────────────────────────────

/** Global singleton key */
const PRESSURE_KEY = "__phoenixSchedulerPressure";

/**
 * Scheduler Backpressure Controller.
 *
 * Provides pressure assessment based on real-time system signals.
 * The scheduler should call `assess()` before enqueuing new tasks
 * and respect the `shouldAdmit` / `shouldSlow` / `emergency` flags.
 *
 * @example
 * ```ts
 * const pressure = getSchedulerPressure();
 * if (pressure) {
 *   const assessment = pressure.assess({
 *     queueSize: scheduler.getQueue().length,
 *     runningTasks: scheduler.getStats().activeTasks,
 *     storeSize: engine.getStatus().storeSize,
 *     memoryPressure: estimateMemoryPressure(),
 *     engineHasCapacity: engine.getStatus().runningCount < 20,
 *   });
 *
 *   if (!assessment.shouldAdmit) {
 *     // Reject or delay the new task
 *   }
 *   if (assessment.shouldSlow) {
 *     // Slow down processing interval
 *   }
 * }
 * ```
 */
export class SchedulerPressureController {
  /** Pressure configuration */
  private config: SchedulerPressureConfig;

  /** Cumulative statistics */
  private stats: {
    totalAssessments: number;
    levelCounts: Record<PressureLevel, number>;
    currentLevel: PressureLevel;
    lastAssessmentAt: number;
  };

  /**
   * Create a new SchedulerPressureController.
   *
   * @param config - Optional configuration overrides
   */
  constructor(config?: Partial<SchedulerPressureConfig>) {
    this.config = { ...DEFAULT_PRESSURE_CONFIG, ...config };
    this.stats = {
      totalAssessments: 0,
      levelCounts: { low: 0, medium: 0, high: 0, critical: 0, emergency: 0 },
      currentLevel: "low",
      lastAssessmentAt: 0,
    };
  }

  /**
   * Assess current system pressure from signals.
   *
   * Applies watermarks in order of severity to determine the
   * pressure level and recommended actions.
   *
   * @param signals - Current system signals
   * @returns PressureAssessment with level and recommendations
   */
  assess(signals: PressureSignals): PressureAssessment {
    this.stats.totalAssessments++;
    this.stats.lastAssessmentAt = Date.now();

    let level: PressureLevel = "low";
    let shouldAdmit = true;
    let shouldSlow = false;
    let emergency = false;
    let processingDelayMultiplier = 1.0;
    let triggeredBy = "none";

    // Emergency: queue size beyond critical
    if (signals.queueSize >= this.config.emergencyThreshold) {
      level = "emergency";
      shouldAdmit = false;
      shouldSlow = true;
      emergency = true;
      processingDelayMultiplier = 5.0;
      triggeredBy = "queue.emergency";
    }
    // Critical: queue at reject threshold
    else if (signals.queueSize >= this.config.rejectThreshold) {
      level = "critical";
      shouldAdmit = false;
      shouldSlow = true;
      processingDelayMultiplier = 3.0;
      triggeredBy = "queue.critical";
    }
    // Critical: running at capacity
    else if (signals.runningTasks >= this.config.maxRunningTasks) {
      level = "critical";
      shouldAdmit = false;
      shouldSlow = true;
      processingDelayMultiplier = 2.0;
      triggeredBy = "running.max";
    }
    // Critical: store at maximum
    else if (signals.storeSize >= this.config.maxStoreSize) {
      level = "critical";
      shouldAdmit = false;
      shouldSlow = true;
      processingDelayMultiplier = 3.0;
      triggeredBy = "store.max";
    }
    // High: memory pressure critical
    else if (signals.memoryPressure >= this.config.memoryRejectThreshold) {
      level = "critical";
      shouldAdmit = false;
      shouldSlow = true;
      processingDelayMultiplier = 2.5;
      triggeredBy = "memory.reject";
    }
    // High: queue approaching reject
    else if (signals.queueSize >= this.config.slowThreshold) {
      level = "high";
      shouldAdmit = false;
      shouldSlow = true;
      processingDelayMultiplier = 1.5;
      triggeredBy = "queue.high";
    }
    // Medium: memory pressure elevated
    else if (signals.memoryPressure >= this.config.memorySlowThreshold) {
      level = "medium";
      shouldAdmit = true;
      shouldSlow = true;
      processingDelayMultiplier = 1.2;
      triggeredBy = "memory.slow";
    }
    // Medium: queue building up
    else if (signals.queueSize >= this.config.slowThreshold * 0.5) {
      level = "medium";
      shouldAdmit = true;
      shouldSlow = false;
      processingDelayMultiplier = 1.0;
      triggeredBy = "queue.medium";
    }
    // Low: engine capacity limited
    else if (!signals.engineHasCapacity) {
      level = "high";
      shouldAdmit = false;
      shouldSlow = true;
      processingDelayMultiplier = 2.0;
      triggeredBy = "engine.saturated";
    }
    // Low: everything normal
    else {
      level = "low";
      shouldAdmit = true;
      shouldSlow = false;
      processingDelayMultiplier = 1.0;
      triggeredBy = "none";
    }

    // Update stats
    this.stats.levelCounts[level]++;
    this.stats.currentLevel = level;

    // Log on non-low pressure
    if (level !== "low") {
      runtimeLog("warn", `Scheduler pressure ${level}: ${triggeredBy} (queue: ${signals.queueSize}, running: ${signals.runningTasks}, memory: ${signals.memoryPressure.toFixed(2)})`, {
        component: "SchedulerPressure",
      });
    }

    return {
      level,
      shouldAdmit,
      shouldSlow,
      emergency,
      processingDelayMultiplier,
      signals: { ...signals },
      triggeredBy,
    };
  }

  /**
   * Quick check — should the scheduler admit new tasks?
   *
   * @param queueSize - Current queue size
   * @param runningTasks - Currently running tasks
   * @returns True if new tasks should be admitted
   */
  shouldAdmit(queueSize: number, runningTasks: number): boolean {
    return queueSize < this.config.slowThreshold &&
      runningTasks < this.config.maxRunningTasks;
  }

  /**
   * Get pressure statistics.
   *
   * @returns PressureStats snapshot
   */
  getStats(): PressureStats {
    return {
      totalAssessments: this.stats.totalAssessments,
      levelCounts: { ...this.stats.levelCounts },
      currentLevel: this.stats.currentLevel,
      lastAssessmentAt: this.stats.lastAssessmentAt,
      config: { ...this.config },
    };
  }

  /**
   * Get the current pressure level from last assessment.
   *
   * @returns Current PressureLevel
   */
  getCurrentLevel(): PressureLevel {
    return this.stats.currentLevel;
  }

  /**
   * Update pressure configuration at runtime.
   *
   * @param config - Partial configuration overrides
   */
  updateConfig(config: Partial<SchedulerPressureConfig>): void {
    this.config = { ...this.config, ...config };
    runtimeLog("info", "Scheduler pressure config updated", {
      component: "SchedulerPressure",
    });
  }
}

// ── Singleton Management ───────────────────────────────────

/**
 * Initialize the scheduler pressure controller singleton.
 *
 * @param config - Optional configuration overrides
 * @returns The singleton SchedulerPressureController instance
 */
export function initSchedulerPressure(config?: Partial<SchedulerPressureConfig>): SchedulerPressureController {
  const g = globalThis as unknown as Record<string, unknown>;
  if (!g[PRESSURE_KEY]) {
    g[PRESSURE_KEY] = new SchedulerPressureController(config);
    runtimeLog("info", "Phoenix Scheduler Pressure Controller initialized", {
      component: "SchedulerPressure",
    });
  }
  return g[PRESSURE_KEY] as SchedulerPressureController;
}

/**
 * Get the scheduler pressure controller singleton.
 *
 * @returns The singleton SchedulerPressureController instance, or undefined
 */
export function getSchedulerPressure(): SchedulerPressureController | undefined {
  const g = globalThis as unknown as Record<string, unknown>;
  return g[PRESSURE_KEY] as SchedulerPressureController | undefined;
}
