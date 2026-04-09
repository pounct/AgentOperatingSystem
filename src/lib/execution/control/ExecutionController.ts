// ============================================================
// Phoenix v10.5 — Execution Controller (Runtime Control API)
//
// The second Control Plane component. Provides operator-level
// control over executions WITHOUT touching the engine's
// internal pipeline logic.
//
// Architecture:
//   ExecutionController
//     ├─ ExecutionOutcome (decision model)
//     ├─ ExecutionEngine (lifecycle enforcement)
//     └─ EngineBridge (journaling/telemetry)
//
// Design rules:
//   - Controller produces ExecutionOutcome for every action
//   - Controller maps outcomes to engine lifecycle calls
//   - Controller NEVER bypasses engine's applyOutcome logic
//   - Engine NEVER knows about Controller (no reverse dep)
//
// This prevents God Engine v2:
//   Engine = execution worker only (brainTick, pipeline)
//   Controller = admin interface (pause, resume, retry, fail)
//
// Usage:
//   controller.pause(id)    → ExecutionOutcome → engine.pauseExecution()
//   controller.resume(id)   → ExecutionOutcome → engine.startExecution()
//   controller.fail(id)     → ExecutionOutcome → engine.failExecution()
//   controller.retry(id)    → ExecutionOutcome → (future: scheduler)
//   controller.cancel(id)   → ExecutionOutcome → engine.cancelExecution()
//
// Single Execution Authority preserved:
//   All decisions flow through ExecutionOutcome.
//   Controller produces outcomes. Engine applies them.
// ============================================================

import type { ExecutionRecord } from "@/lib/platform/types";
import type { ExecutionEngine } from "../engine";
import type { ExecutionOutcome, ExecutionAuthority } from "../ExecutionOutcome";
import { journal } from "../engineBridge";
import { runtimeLog } from "@/lib/runtime-supervisor";

// ── Controller Result ────────────────────────────────────────

/**
 * Result of a controller action.
 *
 * Combines the ExecutionOutcome with the resulting record
 * for callers that need both the decision and the state.
 */
export interface ControllerResult {
  /** The decision that was applied */
  readonly outcome: ExecutionOutcome;
  /** The execution record after the action (null if not found) */
  readonly record: ExecutionRecord | null;
  /** Whether the action succeeded */
  readonly success: boolean;
}

// ── Execution Controller ─────────────────────────────────────

/**
 * ExecutionController — operator-level control over executions.
 *
 * v10.5: The control plane component that lets operators
 * pause, resume, fail, retry, and cancel executions.
 *
 * Key design decisions:
 *   1. Every action produces an ExecutionOutcome
 *      → Single decision model for all authority sources
 *   2. Controller calls engine lifecycle methods
 *      → Engine remains sole authority for state transitions
 *   3. Controller journals every decision
 *      → Full audit trail for operator actions
 *   4. Controller validates before calling engine
 *      → Reduces unnecessary engine calls
 *
 * Dependency direction:
 *   Controller → Engine (for lifecycle transitions)
 *   Controller → ExecutionOutcome (for decision model)
 *   Controller → EngineBridge (for journaling)
 *   Engine ⤫ Controller (NO reverse dependency)
 *
 * @example
 * ```ts
 * const controller = new ExecutionController(engine);
 *
 * // Pause an execution for human review
 * const result = await controller.pause(executionId);
 * if (result.success) {
 *   console.log(`Paused: ${result.outcome.reason}`);
 * }
 *
 * // Retry a failed execution
 * const retryResult = await controller.retry(executionId);
 * ```
 */
export class ExecutionController {
  private engine: ExecutionEngine;

  constructor(engine: ExecutionEngine) {
    this.engine = engine;
  }

  // ══════════════════════════════════════════════════════════
  // LIFECYCLE CONTROL
  // ══════════════════════════════════════════════════════════

  /**
   * Pause an active execution.
   *
   * Produces an ExecutionOutcome with action: "pause".
   * The engine enforces the state transition.
   *
   * Valid transitions: EXECUTING → PAUSED
   *
   * @param executionId - The execution to pause
   * @param reason - Optional human-readable reason (for audit)
   * @returns ControllerResult with outcome and updated record
   */
  async pause(
    executionId: string,
    reason?: string
  ): Promise<ControllerResult> {
    const record = this.engine.getExecution(executionId);
    if (!record) {
      return this.notFound(executionId, "pause", reason);
    }

    // Validate: can only pause EXECUTING
    if (record.status !== "EXECUTING") {
      return this.invalidTransition(
        executionId,
        "pause",
        record.status,
        "EXECUTING",
        reason
      );
    }

    const outcome = this.createOutcome("pause", "engine", reason ?? "operator paused execution");

    // Journal the operator decision
    this.journalDecision(executionId, "controller.pause", outcome);

    // Delegate to engine lifecycle (sole authority)
    const updated = await this.engine.pauseExecution(executionId);

    return {
      outcome,
      record: updated,
      success: updated !== null,
    };
  }

  /**
   * Resume a paused execution.
   *
   * Produces an ExecutionOutcome with action: "continue".
   * The engine enforces the state transition.
   *
   * Valid transitions: PAUSED → EXECUTING
   *
   * @param executionId - The execution to resume
   * @param reason - Optional human-readable reason (for audit)
   * @returns ControllerResult with outcome and updated record
   */
  async resume(
    executionId: string,
    reason?: string
  ): Promise<ControllerResult> {
    const record = this.engine.getExecution(executionId);
    if (!record) {
      return this.notFound(executionId, "resume", reason);
    }

    // Validate: can only resume PAUSED
    if (record.status !== "PAUSED") {
      return this.invalidTransition(
        executionId,
        "resume",
        record.status,
        "PAUSED",
        reason
      );
    }

    const outcome = this.createOutcome("continue", "engine", reason ?? "operator resumed execution");

    this.journalDecision(executionId, "controller.resume", outcome);

    const updated = await this.engine.startExecution(executionId);

    return {
      outcome,
      record: updated,
      success: updated !== null,
    };
  }

  /**
   * Fail an execution (force-fail).
   *
   * Produces an ExecutionOutcome with action: "fail".
   * Use for operator-initiated failure (e.g., manual kill).
   *
   * Valid transitions: any non-terminal → FAILED
   *
   * @param executionId - The execution to fail
   * @param reason - Human-readable failure reason
   * @returns ControllerResult with outcome and updated record
   */
  async fail(
    executionId: string,
    reason: string
  ): Promise<ControllerResult> {
    const record = this.engine.getExecution(executionId);
    if (!record) {
      return this.notFound(executionId, "fail", reason);
    }

    // Validate: cannot fail terminal states
    if (record.status === "COMPLETED" || record.status === "FAILED" || record.status === "CANCELLED") {
      return this.invalidTransition(
        executionId,
        "fail",
        record.status,
        "non-terminal",
        reason
      );
    }

    const outcome = this.createOutcome("fail", "engine", reason ?? "operator failed execution");

    this.journalDecision(executionId, "controller.fail", outcome);

    const updated = await this.engine.failExecution(executionId, reason);

    return {
      outcome,
      record: updated,
      success: updated !== null,
    };
  }

  /**
   * Retry a failed execution.
   *
   * Produces an ExecutionOutcome with action: "retry".
   * Resets the execution back to CREATED status for re-execution.
   *
   * Valid transitions: FAILED → CREATED (reset for retry)
   *
   * @param executionId - The execution to retry
   * @param reason - Optional human-readable reason (for audit)
   * @returns ControllerResult with outcome and updated record
   */
  async retry(
    executionId: string,
    reason?: string
  ): Promise<ControllerResult> {
    const record = this.engine.getExecution(executionId);
    if (!record) {
      return this.notFound(executionId, "retry", reason);
    }

    // Validate: can only retry FAILED
    if (record.status !== "FAILED") {
      return this.invalidTransition(
        executionId,
        "retry",
        record.status,
        "FAILED",
        reason
      );
    }

    const outcome = this.createOutcome("retry", "engine", reason ?? "operator initiated retry");

    this.journalDecision(executionId, "controller.retry", outcome);

    // Reset to CREATED for re-execution
    const store = this.engine.getStore();
    const updated = store.update(executionId, {
      status: "CREATED",
      error: null,
      completedAt: null,
    });

    return {
      outcome,
      record: updated,
      success: updated !== null,
    };
  }

  /**
   * Cancel an execution.
   *
   * Produces an ExecutionOutcome with action: "fail" (cancellation
   * is a terminal failure from the controller's perspective).
   *
   * Valid transitions: any non-terminal → CANCELLED
   *
   * @param executionId - The execution to cancel
   * @param reason - Optional human-readable reason (for audit)
   * @returns ControllerResult with outcome and updated record
   */
  async cancel(
    executionId: string,
    reason?: string
  ): Promise<ControllerResult> {
    const record = this.engine.getExecution(executionId);
    if (!record) {
      return this.notFound(executionId, "cancel", reason);
    }

    // Validate: cannot cancel terminal states
    if (record.status === "COMPLETED" || record.status === "FAILED" || record.status === "CANCELLED") {
      return this.invalidTransition(
        executionId,
        "cancel",
        record.status,
        "non-terminal",
        reason
      );
    }

    const outcome = this.createOutcome("fail", "engine", reason ?? "operator cancelled execution");

    this.journalDecision(executionId, "controller.cancel", outcome);

    const updated = await this.engine.cancelExecution(executionId);

    return {
      outcome,
      record: updated,
      success: updated !== null,
    };
  }

  // ══════════════════════════════════════════════════════════
  // INTERNAL
  // ══════════════════════════════════════════════════════════

  /**
   * Create an ExecutionOutcome for a controller action.
   *
   * Every controller action produces an outcome — this is the
   * Single Execution Authority pattern. Even though the controller
   * calls engine methods directly (not engine.applyOutcome()),
   * the outcome is produced for:
   *   1. Journaling (audit trail)
   *   2. Observability (who decided what)
   *   3. Future priority arbitration
   *   4. Consistent decision vocabulary
   */
  private createOutcome(
    action: ExecutionOutcome["action"],
    authority: ExecutionAuthority,
    reason: string,
    metadata?: Record<string, unknown>
  ): ExecutionOutcome {
    return {
      action,
      authority,
      reason,
      metadata: {
        ...metadata,
        source: "controller",
        timestamp: Date.now(),
      },
    };
  }

  /**
   * Journal a controller decision for audit trail.
   */
  private journalDecision(
    executionId: string,
    type: string,
    outcome: ExecutionOutcome
  ): void {
    journal(executionId, type as import("../executionJournal").JournalEntryType, {
      action: outcome.action,
      authority: outcome.authority,
      reason: outcome.reason,
      source: "controller",
      timestamp: Date.now(),
    });

    runtimeLog("info", `Controller action: ${outcome.action} on ${executionId.slice(0, 8)} — ${outcome.reason ?? ""}`, {
      component: "ExecutionController",
    });
  }

  /**
   * Build a "not found" failure result.
   */
  private notFound(
    executionId: string,
    action: string,
    reason?: string
  ): ControllerResult {
    const outcome = this.createOutcome(
      "fail",
      "engine",
      reason ?? `execution ${executionId.slice(0, 8)} not found`,
      { action }
    );

    return {
      outcome,
      record: null,
      success: false,
    };
  }

  /**
   * Build an "invalid transition" failure result.
   */
  private invalidTransition(
    executionId: string,
    action: string,
    fromStatus: string,
    toStatus: string,
    reason?: string
  ): ControllerResult {
    const msg = reason ?? `invalid transition: ${fromStatus} → ${toStatus}`;
    const outcome = this.createOutcome("fail", "engine", msg, {
      action,
      fromStatus,
      toStatus,
    });

    runtimeLog("warn", `Controller: ${msg} for ${executionId.slice(0, 8)}`, {
      component: "ExecutionController",
    });

    return {
      outcome,
      record: this.engine.getExecution(executionId) ?? null,
      success: false,
    };
  }
}
