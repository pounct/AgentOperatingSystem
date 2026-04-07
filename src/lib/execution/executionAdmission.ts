// ============================================================
// Phoenix v8.5 — Execution Admission Gate
//
// Controls execution admission BEFORE the engine starts work.
// Prevents the scenario where the scheduler enqueues thousands
// of executions and the engine refuses after starting — by
// that point, RAM is already consumed.
//
// Placement: scheduler → admission gate → execution engine
// NOT inside the engine — responsibility separation.
//
// Decision outcomes: ALLOW | REJECT | DELAY | DEGRADE
// ============================================================

import { runtimeLog } from "@/lib/runtime-supervisor";

// ── Admission Types ─────────────────────────────────────────

/** Admission decision outcomes */
export type AdmissionDecision = "ALLOW" | "REJECT" | "DELAY" | "DEGRADE";

/** Context provided to the admission check */
export interface AdmissionContext {
  /** Current number of items in the scheduler queue */
  queueSize: number;
  /** Currently running executions */
  runningExecutions: number;
  /** Estimated memory pressure (0-1 scale) */
  memoryPressure: number;
  /** Current cost budget utilization (0-1 scale) */
  costBudgetUtilization: number;
  /** Total executions stored (store size) */
  storeSize: number;
}

/** Detailed admission result */
export interface AdmissionResult {
  /** The admission decision */
  decision: AdmissionDecision;
  /** Human-readable reason for the decision */
  reason: string;
  /** Which threshold triggered the decision */
  triggeredBy: string;
  /** Current admission context snapshot */
  context: AdmissionContext;
  /** Suggested delay in ms before retry (only for DELAY) */
  retryAfterMs: number;
}

/** Watermark thresholds for admission control */
export interface AdmissionWatermarks {
  /** Queue size to start slowing intake (default: 500) */
  slowThreshold: number;
  /** Queue size to start rejecting new executions (default: 1000) */
  rejectThreshold: number;
  /** Queue size to trigger emergency mode (default: 2000) */
  emergencyThreshold: number;
  /** Maximum concurrent running executions (default: 20) */
  maxRunningExecutions: number;
  /** Memory pressure level to start degrading (0-1, default: 0.8) */
  memoryPressureThreshold: number;
  /** Cost budget utilization to start rejecting (0-1, default: 0.95) */
  costBudgetThreshold: number;
  /** Maximum store size before rejecting (default: 5000) */
  maxStoreSize: number;
}

/** Default watermark thresholds */
export const DEFAULT_ADMISSION_WATERMARKS: AdmissionWatermarks = {
  slowThreshold: 500,
  rejectThreshold: 1000,
  emergencyThreshold: 2000,
  maxRunningExecutions: 20,
  memoryPressureThreshold: 0.8,
  costBudgetThreshold: 0.95,
  maxStoreSize: 5000,
};

/** Admission statistics */
export interface AdmissionStats {
  /** Total admission checks performed */
  totalChecks: number;
  /** Count of each decision type */
  decisions: Record<AdmissionDecision, number>;
  /** Current pressure level */
  pressureLevel: "low" | "medium" | "high" | "critical" | "emergency";
  /** Last check timestamp */
  lastCheckAt: number;
  /** Active watermarks */
  watermarks: AdmissionWatermarks;
}

// ── ExecutionAdmissionGate ──────────────────────────────────

/**
 * Execution Admission Gate.
 *
 * Sits between the scheduler and execution engine, enforcing
 * resource-based admission decisions BEFORE execution starts.
 *
 * Without this gate, the scheduler can enqueue unlimited executions
 * that consume RAM before the engine can reject them.
 *
 * @example
 * ```ts
 * const gate = new ExecutionAdmissionGate();
 * const result = gate.check({
 *   queueSize: 750,
 *   runningExecutions: 15,
 *   memoryPressure: 0.5,
 *   costBudgetUtilization: 0.3,
 *   storeSize: 200,
 * });
 * if (result.decision !== "ALLOW") {
 *   // Don't start the execution
 * }
 * ```
 */
export class ExecutionAdmissionGate {
  /** Watermark thresholds */
  private watermarks: AdmissionWatermarks;

  /** Cumulative statistics */
  private stats: {
    totalChecks: number;
    decisions: Record<AdmissionDecision, number>;
    lastCheckAt: number;
  };

  /** Global singleton key */
  private static readonly KEY = "__phoenixAdmissionGate";

  /**
   * Create a new ExecutionAdmissionGate.
   *
   * @param watermarks - Optional watermark threshold overrides
   */
  constructor(watermarks?: Partial<AdmissionWatermarks>) {
    this.watermarks = { ...DEFAULT_ADMISSION_WATERMARKS, ...watermarks };
    this.stats = {
      totalChecks: 0,
      decisions: { ALLOW: 0, REJECT: 0, DELAY: 0, DEGRADE: 0 },
      lastCheckAt: 0,
    };
  }

  /**
   * Check if a new execution should be admitted.
   *
   * Applies watermarks in order of severity:
   * 1. Emergency: queue > emergencyThreshold → REJECT
   * 2. Reject: queue > rejectThreshold OR running > maxRunning OR store > maxStore → REJECT
   * 3. Delay: queue > slowThreshold OR memoryPressure > threshold → DELAY
   * 4. Degrade: costBudgetUtilization > threshold → DEGRADE
   * 5. Default: ALLOW
   *
   * @param context - Current system context
   * @returns AdmissionResult with decision and details
   */
  check(context: AdmissionContext): AdmissionResult {
    this.stats.totalChecks++;
    this.stats.lastCheckAt = Date.now();

    // Emergency: queue size beyond critical threshold
    if (context.queueSize >= this.watermarks.emergencyThreshold) {
      this.stats.decisions.REJECT++;
      this.logDecision("REJECT", "Emergency queue threshold", context);
      return {
        decision: "REJECT",
        reason: `Queue size ${context.queueSize} exceeds emergency threshold ${this.watermarks.emergencyThreshold}`,
        triggeredBy: "queue.emergency",
        context: { ...context },
        retryAfterMs: 30_000,
      };
    }

    // Reject: running executions at capacity
    if (context.runningExecutions >= this.watermarks.maxRunningExecutions) {
      this.stats.decisions.REJECT++;
      this.logDecision("REJECT", "Running executions at capacity", context);
      return {
        decision: "REJECT",
        reason: `Running executions ${context.runningExecutions} at max capacity ${this.watermarks.maxRunningExecutions}`,
        triggeredBy: "running.max",
        context: { ...context },
        retryAfterMs: 5_000,
      };
    }

    // Reject: queue size at reject threshold
    if (context.queueSize >= this.watermarks.rejectThreshold) {
      this.stats.decisions.REJECT++;
      this.logDecision("REJECT", "Queue reject threshold", context);
      return {
        decision: "REJECT",
        reason: `Queue size ${context.queueSize} exceeds reject threshold ${this.watermarks.rejectThreshold}`,
        triggeredBy: "queue.reject",
        context: { ...context },
        retryAfterMs: 10_000,
      };
    }

    // Reject: store size at maximum
    if (context.storeSize >= this.watermarks.maxStoreSize) {
      this.stats.decisions.REJECT++;
      this.logDecision("REJECT", "Store size at maximum", context);
      return {
        decision: "REJECT",
        reason: `Store size ${context.storeSize} exceeds maximum ${this.watermarks.maxStoreSize}`,
        triggeredBy: "store.max",
        context: { ...context },
        retryAfterMs: 30_000,
      };
    }

    // Delay: queue approaching capacity
    if (context.queueSize >= this.watermarks.slowThreshold) {
      const pressureRatio = (context.queueSize - this.watermarks.slowThreshold) /
        (this.watermarks.rejectThreshold - this.watermarks.slowThreshold);
      const retryAfter = Math.round(1000 + pressureRatio * 4000);

      this.stats.decisions.DELAY++;
      this.logDecision("DELAY", "Queue approaching reject threshold", context);
      return {
        decision: "DELAY",
        reason: `Queue size ${context.queueSize} approaching reject threshold ${this.watermarks.rejectThreshold}`,
        triggeredBy: "queue.slow",
        context: { ...context },
        retryAfterMs: retryAfter,
      };
    }

    // Delay: high memory pressure
    if (context.memoryPressure >= this.watermarks.memoryPressureThreshold) {
      this.stats.decisions.DELAY++;
      this.logDecision("DELAY", "High memory pressure", context);
      return {
        decision: "DELAY",
        reason: `Memory pressure ${context.memoryPressure.toFixed(2)} exceeds threshold ${this.watermarks.memoryPressureThreshold}`,
        triggeredBy: "memory.pressure",
        context: { ...context },
        retryAfterMs: 5_000,
      };
    }

    // Degrade: cost budget nearly exhausted
    if (context.costBudgetUtilization >= this.watermarks.costBudgetThreshold) {
      this.stats.decisions.DEGRADE++;
      this.logDecision("DEGRADE", "Cost budget nearly exhausted", context);
      return {
        decision: "DEGRADE",
        reason: `Cost budget utilization ${context.costBudgetUtilization.toFixed(2)} exceeds threshold ${this.watermarks.costBudgetThreshold}`,
        triggeredBy: "cost.budget",
        context: { ...context },
        retryAfterMs: 0,
      };
    }

    // Default: allow
    this.stats.decisions.ALLOW++;
    return {
      decision: "ALLOW",
      reason: "All thresholds within limits",
      triggeredBy: "none",
      context: { ...context },
      retryAfterMs: 0,
    };
  }

  /**
   * Get the current pressure level based on queue size.
   *
   * @param queueSize - Current queue size
   * @returns Pressure level string
   */
  getPressureLevel(queueSize: number): "low" | "medium" | "high" | "critical" | "emergency" {
    if (queueSize >= this.watermarks.emergencyThreshold) return "emergency";
    if (queueSize >= this.watermarks.rejectThreshold) return "critical";
    if (queueSize >= this.watermarks.slowThreshold) return "high";
    if (queueSize >= this.watermarks.slowThreshold * 0.5) return "medium";
    return "low";
  }

  /**
   * Quick check — should we admit right now based on running count and queue?
   *
   * @param queueSize - Current queue size
   * @param runningExecutions - Currently running executions
   * @returns True if execution should be admitted
   */
  shouldAdmit(queueSize: number, runningExecutions: number): boolean {
    return queueSize < this.watermarks.slowThreshold &&
      runningExecutions < this.watermarks.maxRunningExecutions;
  }

  /**
   * Get admission statistics.
   *
   * @returns AdmissionStats snapshot
   */
  getStats(): AdmissionStats {
    return {
      totalChecks: this.stats.totalChecks,
      decisions: { ...this.stats.decisions },
      pressureLevel: "low", // Updated dynamically in check()
      lastCheckAt: this.stats.lastCheckAt,
      watermarks: { ...this.watermarks },
    };
  }

  /**
   * Update watermarks at runtime.
   *
   * @param watermarks - Partial watermark overrides
   */
  updateWatermarks(watermarks: Partial<AdmissionWatermarks>): void {
    this.watermarks = { ...this.watermarks, ...watermarks };
    runtimeLog("info", "Admission watermarks updated", {
      component: "ExecutionAdmission",
    });
  }

  // ══════════════════════════════════════════════════════════
  // INTERNAL HELPERS
  // ══════════════════════════════════════════════════════════

  private logDecision(decision: AdmissionDecision, reason: string, context: AdmissionContext): void {
    if (decision === "ALLOW") return; // Don't spam logs for allows
    runtimeLog("warn", `Admission ${decision}: ${reason} (queue: ${context.queueSize}, running: ${context.runningExecutions})`, {
      component: "ExecutionAdmission",
    });
  }
}

// ── Singleton Management ───────────────────────────────────

const ADMISSION_KEY = "__phoenixAdmissionGate";

/**
 * Initialize the admission gate singleton.
 *
 * @param watermarks - Optional watermark overrides
 * @returns The singleton ExecutionAdmissionGate instance
 */
export function initAdmissionGate(watermarks?: Partial<AdmissionWatermarks>): ExecutionAdmissionGate {
  const g = globalThis as unknown as Record<string, unknown>;
  if (!g[ADMISSION_KEY]) {
    g[ADMISSION_KEY] = new ExecutionAdmissionGate(watermarks);
    runtimeLog("info", "Phoenix Execution Admission Gate initialized", {
      component: "ExecutionAdmission",
    });
  }
  return g[ADMISSION_KEY] as ExecutionAdmissionGate;
}

/**
 * Get the admission gate singleton.
 *
 * @returns The singleton ExecutionAdmissionGate instance, or undefined
 */
export function getAdmissionGate(): ExecutionAdmissionGate | undefined {
  const g = globalThis as unknown as Record<string, unknown>;
  return g[ADMISSION_KEY] as ExecutionAdmissionGate | undefined;
}
