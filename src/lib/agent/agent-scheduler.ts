// ============================================================
// Phoenix Agent OS v7 — Agent Scheduler
//
// Priority queue with rate limiting, delayed execution,
// and concurrent task control. Singleton via globalThis.
// ============================================================

import type {
  AgentTaskRequest,
  AgentTaskResponse,
  ScheduledAgentTask,
  TaskPriority,
  ScheduledTaskStatus,
  SchedulerConfig,
  SchedulerStats,
} from "./types";
import { DEFAULT_SCHEDULER_CONFIG } from "./types";
import { registerLoop, startLoop, stopLoop, runtimeLog } from "@/lib/runtime-supervisor";

// ── Execution callback type ──────────────────────────────────
type ExecuteCallback = (
  task: ScheduledAgentTask
) => Promise<AgentTaskResponse>;

// ── Singleton key ────────────────────────────────────────────
const SCHEDULER_GLOBAL_KEY = "__phoenixScheduler";

type GlobalScheduler = {
  [SCHEDULER_GLOBAL_KEY]: AgentScheduler | undefined;
};

// ── Unique ID generator ─────────────────────────────────────
let idCounter = 0;
function generateTaskId(): string {
  idCounter += 1;
  return `sched_${Date.now().toString(36)}_${idCounter.toString(36)}`;
}

// ══════════════════════════════════════════════════════════════
//  AgentScheduler
// ══════════════════════════════════════════════════════════════

/**
 * Priority-based task scheduler for the Phoenix Agent OS.
 *
 * Manages a queue of agent tasks with:
 * - Priority ordering (15 = highest, 1 = lowest)
 * - Delayed execution support
 * - Rate limiting via sliding window
 * - Concurrent task control
 *
 * @example
 * ```ts
 * const scheduler = initScheduler({ maxConcurrentTasks: 5 });
 * scheduler.onExecute = async (task) => { … };
 * scheduler.start();
 * scheduler.schedule({ goal: "Analyze data" }, 10);
 * ```
 */
export class AgentScheduler {
  // ── Internal state ─────────────────────────────────────────
  private queue: ScheduledAgentTask[] = [];
  private activeTasks: Map<string, ScheduledAgentTask> = new Map();
  private config: SchedulerConfig;
  private processing = false;
  private paused = false;
  private intervalHandle: ReturnType<typeof setInterval> | null = null;

  /** Sliding-window timestamps of recent task starts */
  private executionTimestamps: number[] = [];

  /** Cumulative statistics */
  private completedCount = 0;
  private failedCount = 0;
  private totalWaitTimeMs = 0;
  private totalExecutionTimeMs = 0;

  /** Execution callback — set by the consumer */
  onExecute: ExecuteCallback | null = null;

  // ── Constructor ────────────────────────────────────────────

  /**
   * Create a new AgentScheduler instance.
   * @param config - Partial config overrides; defaults from DEFAULT_SCHEDULER_CONFIG.
   */
  constructor(config?: Partial<SchedulerConfig>) {
    this.config = { ...DEFAULT_SCHEDULER_CONFIG, ...config };
  }

  // ── Queue management ───────────────────────────────────────

  /**
   * Add a task to the priority queue for immediate execution.
   *
   * @param request  - The agent task request payload.
   * @param priority - Optional priority (1–15, default from config).
   * @returns The scheduled task descriptor.
   * @throws {Error} If the queue is full and no low-priority task can be evicted.
   */
  schedule(request: AgentTaskRequest, priority?: TaskPriority): ScheduledAgentTask {
    return this.enqueueTask(request, 0, priority);
  }

  /**
   * Add a task that will become eligible after `delayMs` milliseconds.
   *
   * @param request  - The agent task request payload.
   * @param delayMs  - Milliseconds to wait before the task is eligible.
   * @param priority - Optional priority (1–15, default from config).
   * @returns The scheduled task descriptor.
   * @throws {Error} If the queue is full and no low-priority task can be evicted.
   */
  scheduleDelayed(
    request: AgentTaskRequest,
    delayMs: number,
    priority?: TaskPriority
  ): ScheduledAgentTask {
    return this.enqueueTask(request, delayMs, priority);
  }

  /**
   * Cancel a queued or active task.
   *
   * @param taskId - The ID of the task to cancel.
   * @returns `true` if the task was found and cancelled, `false` otherwise.
   */
  cancel(taskId: string): boolean {
    // Check the queue first
    const queueIndex = this.queue.findIndex((t) => t.id === taskId);
    if (queueIndex !== -1) {
      this.queue.splice(queueIndex, 1);
      return true;
    }

    // Then check active tasks
    const active = this.activeTasks.get(taskId);
    if (active) {
      active.status = "cancelled";
      active.completedAt = Date.now();
      this.activeTasks.delete(taskId);
      return true;
    }

    return false;
  }

  /**
   * Return a snapshot of all queued (not yet running) tasks.
   * The array is sorted by priority descending, then scheduledAt ascending.
   */
  getQueue(): ScheduledAgentTask[] {
    return [...this.queue];
  }

  // ── Execution control ──────────────────────────────────────

  /**
   * Start the processing loop.
   *
   * Registers with the Runtime Supervisor for auto-guarded execution.
   * If already running this is a no-op.
   */
  start(): void {
    if (this.processing) return;
    this.processing = true;
    this.paused = false;

    // Prune stale timestamps from previous runs
    this.pruneStaleTimestamps();

    // Register with supervisor for crash-safe execution (critical priority)
    const loopName = "scheduler";
    registerLoop(
      loopName,
      async () => {
        if (!this.paused) {
          try {
            await this.processQueue();
          } catch (err) {
            const errorStr = err instanceof Error ? err.message : String(err);
            runtimeLog("error", `Scheduler processQueue error: ${errorStr}`, { component: "Scheduler" });
          }
        }
      },
      500,
      { autoRestart: true, priority: "critical", jitterPercent: 5 }
    );
    startLoop(loopName);

    runtimeLog("info", "Scheduler processing loop started (interval: 500ms)", { component: "Scheduler" });
  }

  /**
   * Pause the scheduler. The interval keeps ticking but no tasks are picked.
   */
  pause(): void {
    this.paused = true;
  }

  /**
   * Resume a paused scheduler.
   */
  resume(): void {
    this.paused = false;
  }

  /**
   * Whether the scheduler is currently paused.
   */
  isPaused(): boolean {
    return this.paused;
  }

  /**
   * Stop the scheduler entirely. Clears the supervisor loop and resets processing state.
   */
  stop(): void {
    stopLoop("scheduler");
    this.intervalHandle = null;
    this.processing = false;
    this.paused = false;
    runtimeLog("info", "Scheduler stopped", { component: "Scheduler" });
  }

  // ── Monitoring ─────────────────────────────────────────────

  /**
   * Return current scheduler statistics.
   */
  getStats(): SchedulerStats {
    const now = Date.now();
    const windowStart = now - this.config.rateLimitIntervalMs;
    const recentExecutions = this.executionTimestamps.filter(
      (ts) => ts >= windowStart
    ).length;

    const completedOrFailed = this.completedCount + this.failedCount;
    const avgWait =
      completedOrFailed > 0 ? this.totalWaitTimeMs / completedOrFailed : 0;
    const avgExec =
      completedOrFailed > 0
        ? this.totalExecutionTimeMs / completedOrFailed
        : 0;

    return {
      queueSize: this.queue.length,
      activeTasks: this.activeTasks.size,
      completedTasks: this.completedCount,
      failedTasks: this.failedCount,
      totalTasksProcessed: completedOrFailed,
      averageWaitTimeMs: Math.round(avgWait),
      averageExecutionTimeMs: Math.round(avgExec),
      rateLimitRemaining: Math.max(
        0,
        this.config.rateLimitMaxPerWindow - recentExecutions
      ),
      isPaused: this.paused,
    };
  }

  /**
   * Return all currently active (running) tasks.
   */
  getActiveTasks(): ScheduledAgentTask[] {
    return Array.from(this.activeTasks.values());
  }

  /**
   * Update scheduler config at runtime.
   * Only applied to new tasks — already-queued tasks keep their original settings.
   */
  updateConfig(config: Partial<SchedulerConfig>): void {
    this.config = { ...this.config, ...config };
  }

  // ══════════════════════════════════════════════════════════
  //  Private helpers
  // ══════════════════════════════════════════════════════════

  /**
   * Internal enqueue helper — creates the ScheduledAgentTask, enforces
   * max queue size, inserts into the priority-sorted queue, and returns it.
   */
  private enqueueTask(
    request: AgentTaskRequest,
    delayMs: number,
    priority?: TaskPriority
  ): ScheduledAgentTask {
    const effectivePriority = (priority ?? this.config.defaultPriority) as TaskPriority;
    const now = Date.now();

    const task: ScheduledAgentTask = {
      id: generateTaskId(),
      sessionId: request.session_id,
      goal: request.goal,
      priority: effectivePriority,
      status: "queued",
      request,
      scheduledAt: now,
      executeAt: now + delayMs,
      startedAt: null,
      completedAt: null,
      retryCount: 0,
      maxRetries: 2,
      rateLimitWaitUntil: 0,
    };

    // Enforce max queue size — evict lowest-priority task if needed
    if (this.queue.length >= this.config.maxQueueSize) {
      const lowestPriorityTask = this.queue[this.queue.length - 1];
      if (lowestPriorityTask.priority < effectivePriority) {
        lowestPriorityTask.status = "cancelled";
        this.queue.pop();
      } else {
        throw new Error(
          `Scheduler queue is full (${this.config.maxQueueSize}). ` +
            `Cannot enqueue task with priority ${effectivePriority} — ` +
            `existing tasks have equal or higher priority.`
        );
      }
    }

    // Insert in sorted position (highest priority first, then earliest scheduledAt)
    const insertIndex = this.queue.findIndex(
      (existing) =>
        existing.priority < effectivePriority ||
        (existing.priority === effectivePriority &&
          existing.scheduledAt > task.scheduledAt)
    );
    if (insertIndex === -1) {
      this.queue.push(task);
    } else {
      this.queue.splice(insertIndex, 0, task);
    }

    return task;
  }

  /**
   * Pick the highest-priority task that is eligible for execution.
   * A task is eligible when:
   * - executeAt <= Date.now() (delay has elapsed)
   * - rateLimitWaitUntil <= Date.now() (rate-limit cooldown passed)
   */
  private pickNextTask(): ScheduledAgentTask | null {
    const now = Date.now();

    for (const task of this.queue) {
      if (task.executeAt <= now && task.rateLimitWaitUntil <= now) {
        return task;
      }
    }

    return null;
  }

  /**
   * Check whether a new task can be started given rate limits and concurrency.
   */
  private canExecute(): boolean {
    // Concurrency check
    if (this.activeTasks.size >= this.config.maxConcurrentTasks) {
      return false;
    }

    // Rate-limit check (sliding window)
    const now = Date.now();
    const windowStart = now - this.config.rateLimitIntervalMs;
    this.pruneStaleTimestamps();
    const recentCount = this.executionTimestamps.filter(
      (ts) => ts >= windowStart
    ).length;

    return recentCount < this.config.rateLimitMaxPerWindow;
  }

  /**
   * Remove timestamps older than the rate-limit window.
   */
  private pruneStaleTimestamps(): void {
    const cutoff = Date.now() - this.config.rateLimitIntervalMs;
    this.executionTimestamps = this.executionTimestamps.filter(
      (ts) => ts >= cutoff
    );
  }

  /**
   * Core processing loop — picks the next eligible task and executes it
   * if concurrency and rate limits allow. Handles retries on failure.
   */
  private async processQueue(): Promise<void> {
    // Pick tasks while we have capacity
    while (this.canExecute()) {
      const task = this.pickNextTask();
      if (!task) break;

      this.executeTask(task);
    }
  }

  /**
   * Fire-and-forget execution of a single task. Moves it from queue to
   * activeTasks, calls the onExecute callback, and handles success/failure.
   */
  private executeTask(task: ScheduledAgentTask): void {
    // Remove from queue
    const queueIndex = this.queue.indexOf(task);
    if (queueIndex !== -1) {
      this.queue.splice(queueIndex, 1);
    }

    // Transition to running
    task.status = "running";
    task.startedAt = Date.now();
    this.activeTasks.set(task.id, task);

    // Record the start timestamp for rate limiting
    this.executionTimestamps.push(Date.now());

    // Fire the callback and handle the result
    const onExecute = this.onExecute;
    if (!onExecute) {
      this.failTask(task, "No execution callback configured (set scheduler.onExecute)");
      return;
    }

    // We intentionally don't await here — the task runs in the background
    void onExecute(task)
      .then((response) => {
        const now = Date.now();
        task.status = "completed";
        task.completedAt = now;
        task.result = response;

        // Stats
        this.completedCount += 1;
        if (task.startedAt !== null) {
          this.totalWaitTimeMs += task.startedAt - task.scheduledAt;
          this.totalExecutionTimeMs += now - task.startedAt;
        }
        this.activeTasks.delete(task.id);
      })
      .catch((error: unknown) => {
        const errorMessage =
          error instanceof Error ? error.message : String(error);
        this.handleTaskFailure(task, errorMessage);
      });
  }

  /**
   * Handle a failed task — retry if retries remain, otherwise mark as failed.
   */
  private handleTaskFailure(task: ScheduledAgentTask, error: string): void {
    task.error = error;

    if (task.retryCount < task.maxRetries) {
      task.retryCount += 1;
      task.status = "queued";
      task.startedAt = null;

      // Set rate-limit wait to introduce retry delay
      task.rateLimitWaitUntil =
        Date.now() + this.config.retryDelayMs * task.retryCount;

      // Re-insert into queue at its original priority
      const insertIndex = this.queue.findIndex(
        (existing) =>
          existing.priority < task.priority ||
          (existing.priority === task.priority &&
            existing.scheduledAt > task.scheduledAt)
      );
      if (insertIndex === -1) {
        this.queue.push(task);
      } else {
        this.queue.splice(insertIndex, 0, task);
      }

      this.activeTasks.delete(task.id);
    } else {
      this.failTask(task, error);
    }
  }

  /**
   * Mark a task as failed, update stats, and release the active slot.
   */
  private failTask(task: ScheduledAgentTask, error: string): void {
    task.status = "failed";
    task.error = error;
    task.completedAt = Date.now();

    this.failedCount += 1;
    if (task.startedAt !== null) {
      this.totalWaitTimeMs += task.startedAt - task.scheduledAt;
      this.totalExecutionTimeMs += Date.now() - task.startedAt;
    }
    this.activeTasks.delete(task.id);
  }
}

// ══════════════════════════════════════════════════════════════
//  Singleton accessors
// ══════════════════════════════════════════════════════════════

/**
 * Return the global scheduler instance, or `undefined` if not yet initialised.
 */
export function getScheduler(): AgentScheduler | undefined {
  return (globalThis as unknown as GlobalScheduler)[SCHEDULER_GLOBAL_KEY];
}

/**
 * Initialise and return the global singleton AgentScheduler.
 *
 * If a scheduler already exists on `globalThis`, it is returned unchanged
 * regardless of the provided config. To reconfigure, call `.updateConfig()`.
 *
 * @param config - Optional partial config overrides.
 */
export function initScheduler(
  config?: Partial<SchedulerConfig>
): AgentScheduler {
  const g = globalThis as unknown as GlobalScheduler;

  if (!g[SCHEDULER_GLOBAL_KEY]) {
    g[SCHEDULER_GLOBAL_KEY] = new AgentScheduler(config);
  }

  return g[SCHEDULER_GLOBAL_KEY]!;
}
