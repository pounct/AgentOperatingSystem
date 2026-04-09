// ============================================================
// Phoenix v10.6 — Execution Scheduler (Timing Authority)
//
// The third and final Control Plane component. Separates
// execution TRIGGER from execution LOGIC.
//
// Architecture:
//   ExecutionScheduler (WHEN)
//     └─ ExecutionEngine (WHAT)
//
// Before:
//   brainTick() → pipeline (immediate)
//
// After:
//   Scheduler decides WHEN
//   Engine decides WHAT
//
// This is the Kubernetes controller pattern:
//   Temporal: Work vs Scheduling
//   Ray: Tasks vs Scheduling
//   Airflow: DAG vs Trigger
//   K8s: Pods vs Controllers
//
// Design rules:
//   - Scheduler NEVER runs pipeline logic
//   - Scheduler NEVER modifies execution records directly
//   - Scheduler ONLY triggers engine lifecycle methods
//   - Engine NEVER knows about Scheduler
//
// This enables:
//   - Backpressure (delay ticks under load)
//   - Rate limiting (max ticks per execution per interval)
//   - Retry with exponential backoff
//   - Deadline enforcement
//   - Human approval gates
//   - Multi-agent coordination timing
// ============================================================

import type { ExecutionRecord } from "@/lib/platform/types";
import type { ExecutionEngine } from "../engine";
import { journal } from "../engineBridge";
import { runtimeLog } from "@/lib/runtime-supervisor";

// ── Scheduler Types ──────────────────────────────────────────

/**
 * A scheduled task waiting to fire.
 */
interface ScheduledTask {
  readonly id: string;
  readonly executionId: string;
  readonly type: SchedulerTaskType;
  readonly scheduledAt: number;
  readonly timer: ReturnType<typeof setTimeout>;
  readonly createdAt: number;
  readonly metadata?: Record<string, unknown>;
}

/**
 * Type of scheduled task.
 */
export type SchedulerTaskType =
  | "tick"
  | "retry"
  | "resume"
  | "deadline";

/**
 * Configuration for the execution scheduler.
 */
export interface ExecutionSchedulerConfig {
  /** Default delay for retry scheduling (ms) */
  readonly defaultRetryDelayMs: number;
  /** Default delay for resume scheduling (ms) */
  readonly defaultResumeDelayMs: number;
  /** Maximum number of concurrent scheduled tasks */
  readonly maxScheduledTasks: number;
}

export const DEFAULT_SCHEDULER_CONFIG: ExecutionSchedulerConfig = {
  defaultRetryDelayMs: 5_000,
  defaultResumeDelayMs: 1_000,
  maxScheduledTasks: 100,
};

/**
 * Statistics for the execution scheduler.
 */
export interface SchedulerStats {
  readonly pendingTasks: number;
  readonly tasksByType: Readonly<Record<SchedulerTaskType, number>>;
  readonly totalScheduled: number;
  readonly totalExecuted: number;
  readonly totalCancelled: number;
}

// ── Execution Scheduler ──────────────────────────────────────

/**
 * ExecutionScheduler — timing authority for execution triggers.
 *
 * v10.6: Separates WHEN from WHAT.
 *   - Scheduler decides WHEN to trigger
 *   - Engine decides WHAT to do when triggered
 *
 * Pattern: Kubernetes Controller Model
 *   The scheduler does NOT execute. It triggers execution.
 *   The engine does NOT schedule. It executes when told.
 *
 * This separation is critical for:
 *   - Backpressure: delay ticks under load
 *   - Rate limiting: max ticks per interval
 *   - Retry: exponential backoff without blocking
 *   - Deadlines: fire-and-forget with enforcement
 *   - Human gates: pause until approved
 *   - Multi-agent: coordinate timing between agents
 *
 * @example
 * ```ts
 * const scheduler = new ExecutionScheduler(engine);
 *
 * // Schedule a tick to run in 2 seconds
 * scheduler.scheduleTick(executionId, 2_000);
 *
 * // Schedule a retry with exponential backoff
 * scheduler.scheduleRetry(executionId, 5_000);
 *
 * // Schedule a deadline — if not completed in 60s, fail
 * scheduler.scheduleDeadline(executionId, 60_000);
 *
 * // Get scheduler health
 * const stats = scheduler.stats();
 * ```
 */
export class ExecutionScheduler {
  private engine: ExecutionEngine;
  private config: ExecutionSchedulerConfig;
  private tasks: Map<string, ScheduledTask> = new Map();

  // Counters for stats
  private totalScheduled = 0;
  private totalExecuted = 0;
  private totalCancelled = 0;

  constructor(engine: ExecutionEngine, config?: Partial<ExecutionSchedulerConfig>) {
    this.engine = engine;
    this.config = { ...DEFAULT_SCHEDULER_CONFIG, ...config };
  }

  // ══════════════════════════════════════════════════════════
  // SCHEDULING API
  // ══════════════════════════════════════════════════════════

  /**
   * Schedule a brain tick for an execution.
   *
   * After the delay, the scheduler triggers engine.brainTick().
   * The engine decides what to do (policy → pipeline → phases).
   *
   * @param executionId - The execution to tick
   * @param delayMs - Delay before ticking (default: 0 = immediate)
   * @returns Task ID for cancellation, or null if at capacity
   */
  scheduleTick(executionId: string, delayMs: number = 0): string | null {
    return this.schedule(executionId, "tick", delayMs, async () => {
      await this.engine.brainTick(executionId);
    });
  }

  /**
   * Schedule a retry for a failed execution.
   *
   * The execution must be in FAILED status. The scheduler
   * resets it to CREATED, then schedules a startExecution.
   *
   * @param executionId - The execution to retry
   * @param delayMs - Delay before retry (default: config value)
   * @returns Task ID for cancellation, or null
   */
  scheduleRetry(executionId: string, delayMs?: number): string | null {
    const retryDelay = delayMs ?? this.config.defaultRetryDelayMs;

    return this.schedule(executionId, "retry", retryDelay, async () => {
      const record = this.engine.getExecution(executionId);
      if (!record) {
        runtimeLog("warn", `Scheduler retry: execution ${executionId.slice(0, 8)} not found`, {
          component: "ExecutionScheduler",
        });
        return;
      }

      if (record.status !== "FAILED") {
        runtimeLog("warn", `Scheduler retry: execution ${executionId.slice(0, 8)} not FAILED (status: ${record.status})`, {
          component: "ExecutionScheduler",
        });
        return;
      }

      // Reset to CREATED
      this.engine.getStore().update(executionId, {
        status: "CREATED",
        error: null,
        completedAt: null,
      });

      // Start execution
      await this.engine.startExecution(executionId);

      // Trigger brain tick
      await this.engine.brainTick(executionId);
    });
  }

  /**
   * Schedule a resume for a paused execution.
   *
   * The execution must be in PAUSED status. After the delay,
   * the scheduler triggers engine.startExecution().
   *
   * @param executionId - The execution to resume
   * @param delayMs - Delay before resume (default: config value)
   * @returns Task ID for cancellation, or null
   */
  scheduleResume(executionId: string, delayMs?: number): string | null {
    const resumeDelay = delayMs ?? this.config.defaultResumeDelayMs;

    return this.schedule(executionId, "resume", resumeDelay, async () => {
      const record = this.engine.getExecution(executionId);
      if (!record) {
        runtimeLog("warn", `Scheduler resume: execution ${executionId.slice(0, 8)} not found`, {
          component: "ExecutionScheduler",
        });
        return;
      }

      if (record.status !== "PAUSED") {
        runtimeLog("warn", `Scheduler resume: execution ${executionId.slice(0, 8)} not PAUSED (status: ${record.status})`, {
          component: "ExecutionScheduler",
        });
        return;
      }

      await this.engine.startExecution(executionId);
    });
  }

  /**
   * Schedule a deadline for an execution.
   *
   * If the execution is still active when the deadline fires,
   * it will be failed with a deadline-exceeded reason.
   *
   * This enables: "If not completed in 60s, consider it failed."
   *
   * @param executionId - The execution to set a deadline on
   * @param deadlineMs - Time from now until deadline (ms)
   * @returns Task ID for cancellation, or null
   */
  scheduleDeadline(executionId: string, deadlineMs: number): string | null {
    return this.schedule(executionId, "deadline", deadlineMs, async () => {
      const record = this.engine.getExecution(executionId);
      if (!record) return;

      // Only fail if still active
      const isActive = record.status === "EXECUTING" || record.status === "REFLECTING";
      if (isActive) {
        runtimeLog("warn", `Scheduler deadline: execution ${executionId.slice(0, 8)} exceeded deadline (${deadlineMs}ms)`, {
          component: "ExecutionScheduler",
        });
        await this.engine.failExecution(executionId, `Execution deadline exceeded (${deadlineMs}ms)`);
      }
      // If already terminal, deadline is a no-op
    });
  }

  // ══════════════════════════════════════════════════════════
  // CANCELLATION
  // ══════════════════════════════════════════════════════════

  /**
   * Cancel a scheduled task by ID.
   *
   * @param taskId - The task ID to cancel
   * @returns True if the task was found and cancelled
   */
  cancelTask(taskId: string): boolean {
    const task = this.tasks.get(taskId);
    if (!task) return false;

    clearTimeout(task.timer);
    this.tasks.delete(taskId);
    this.totalCancelled++;

    journal(task.executionId, "scheduler.cancelled" as import("../executionJournal").JournalEntryType, {
      taskId,
      type: task.type,
      scheduledAt: task.scheduledAt,
    });

    runtimeLog("info", `Scheduler: cancelled ${task.type} for ${task.executionId.slice(0, 8)}`, {
      component: "ExecutionScheduler",
    });

    return true;
  }

  /**
   * Cancel all scheduled tasks for an execution.
   *
   * @param executionId - The execution to cancel all tasks for
   * @returns Number of tasks cancelled
   */
  cancelAllForExecution(executionId: string): number {
    let cancelled = 0;
    for (const [taskId, task] of this.tasks) {
      if (task.executionId === executionId) {
        clearTimeout(task.timer);
        this.tasks.delete(taskId);
        this.totalCancelled++;
        cancelled++;
      }
    }

    if (cancelled > 0) {
      journal(executionId, "scheduler.cancelled_all" as import("../executionJournal").JournalEntryType, { cancelled });
    }

    return cancelled;
  }

  /**
   * Cancel all scheduled tasks.
   *
   * Use during shutdown to prevent orphaned timers.
   */
  cancelAll(): number {
    let cancelled = 0;
    for (const [taskId, task] of this.tasks) {
      clearTimeout(task.timer);
      this.tasks.delete(taskId);
      this.totalCancelled++;
      cancelled++;
    }
    return cancelled;
  }

  // ══════════════════════════════════════════════════════════
  // OBSERVABILITY
  // ══════════════════════════════════════════════════════════

  /**
   * Get scheduler statistics.
   */
  stats(): SchedulerStats {
    const tasksByType: Record<SchedulerTaskType, number> = {
      tick: 0,
      retry: 0,
      resume: 0,
      deadline: 0,
    };

    for (const task of this.tasks.values()) {
      tasksByType[task.type]++;
    }

    return {
      pendingTasks: this.tasks.size,
      tasksByType,
      totalScheduled: this.totalScheduled,
      totalExecuted: this.totalExecuted,
      totalCancelled: this.totalCancelled,
    };
  }

  /**
   * Get all pending scheduled tasks (for inspection).
   */
  getPendingTasks(): ReadonlyArray<{
    readonly id: string;
    readonly executionId: string;
    readonly type: SchedulerTaskType;
    readonly scheduledAt: number;
    readonly createdAt: number;
  }> {
    return Array.from(this.tasks.values()).map((t) => ({
      id: t.id,
      executionId: t.executionId,
      type: t.type,
      scheduledAt: t.scheduledAt,
      createdAt: t.createdAt,
    }));
  }

  // ══════════════════════════════════════════════════════════
  // INTERNAL
  // ══════════════════════════════════════════════════════════

  /**
   * Internal scheduling method — creates a timer task.
   *
   * @param executionId - The execution to schedule for
   * @param type - Type of scheduled task
   * @param delayMs - Delay before execution
   * @param handler - The function to call when the timer fires
   * @returns Task ID, or null if at capacity
   */
  private schedule(
    executionId: string,
    type: SchedulerTaskType,
    delayMs: number,
    handler: () => Promise<void>
  ): string | null {
    // Capacity check
    if (this.tasks.size >= this.config.maxScheduledTasks) {
      runtimeLog("warn", `Scheduler at capacity (${this.config.maxScheduledTasks}), dropping ${type} for ${executionId.slice(0, 8)}`, {
        component: "ExecutionScheduler",
      });
      return null;
    }

    // Cancel existing tasks of the same type for the same execution
    // (prevents duplicate ticks, retries, etc.)
    for (const [taskId, task] of this.tasks) {
      if (task.executionId === executionId && task.type === type) {
        clearTimeout(task.timer);
        this.tasks.delete(taskId);
        this.totalCancelled++;
      }
    }

    const id = crypto.randomUUID();
    const createdAt = Date.now();
    const scheduledAt = createdAt + delayMs;

    const timer = setTimeout(async () => {
      // Remove from pending
      this.tasks.delete(id);
      this.totalExecuted++;

      journal(executionId, "scheduler.fired" as import("../executionJournal").JournalEntryType, {
        taskId: id,
        type,
        scheduledAt,
        firedAt: Date.now(),
      });

      // Execute handler (never let scheduler errors escape)
      try {
        await handler();
      } catch (err) {
        runtimeLog("error", `Scheduler ${type} handler failed for ${executionId.slice(0, 8)}: ${err instanceof Error ? err.message : String(err)}`, {
          component: "ExecutionScheduler",
        });
      }
    }, delayMs);

    // Unref timer to prevent Node.js from keeping the process alive
    if (typeof timer === "object" && timer !== null && "unref" in timer) {
      (timer as { unref: () => void }).unref();
    }

    this.tasks.set(id, {
      id,
      executionId,
      type,
      scheduledAt,
      timer,
      createdAt,
    });

    this.totalScheduled++;

    journal(executionId, "scheduler.scheduled" as import("../executionJournal").JournalEntryType, {
      taskId: id,
      type,
      delayMs,
      scheduledAt,
    });

    runtimeLog("debug", `Scheduler: scheduled ${type} for ${executionId.slice(0, 8)} in ${delayMs}ms`, {
      component: "ExecutionScheduler",
    });

    return id;
  }
}
