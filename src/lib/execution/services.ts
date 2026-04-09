// ============================================================
// Phoenix v10.0 — Phase Services (Micro-Facades)
//
// PhaseServices replaces the flat PhaseContext God Object with
// capability-based micro-facades. Each facade owns ONE type
// of responsibility.
//
// Architecture:
//   Phase → PhaseContext → micro-facades → engine/store
//
// Rule: One facade = one responsibility type.
//   - StepManager         → step CRUD (add, update)
//   - ExecutionLifecycle  → execution state transitions (start, complete, fail)
//   - ExecutionQuery      → read-only execution state
//   - TelemetryWriter     → journaling + event emission
//   - ContextFactory      → execution context building
//
// This prevents the God Object v2 pattern where a single
// ExecutionFacade grows to 80 methods.
//
// v10 test: Can a phase access only what it needs?
// If yes → coupling is visible → design is clean.
// ============================================================

import type {
  ExecutionRecord,
  ExecutionStepRecord,
  ExecutionContext,
  PlatformEventType,
} from "@/lib/platform/types";
import type { JournalEntryType } from "./executionJournal";

// ── Step Manager (step CRUD) ────────────────────────────────

/**
 * StepManager — step create and update operations.
 *
 * Responsibility: ONE — step data manipulation.
 * Does NOT start/complete/fail steps (that's ExecutionLifecycle).
 */
export interface StepManager {
  add(
    executionId: string,
    step: Omit<ExecutionStepRecord, "id">
  ): Promise<ExecutionStepRecord | null>;

  update(
    executionId: string,
    stepId: string,
    updates: Partial<ExecutionStepRecord>
  ): Promise<ExecutionStepRecord | null>;
}

// ── Execution Lifecycle (state transitions) ─────────────────

/**
 * ExecutionLifecycle — execution and step state transitions.
 *
 * Responsibility: ONE — moving execution state forward.
 * Does NOT query state (that's ExecutionQuery).
 * Does NOT manage step data (that's StepManager).
 */
export interface ExecutionLifecycle {
  startStep(
    executionId: string,
    stepId: string
  ): Promise<ExecutionRecord | null>;

  completeExecution(
    executionId: string,
    result?: string
  ): Promise<ExecutionRecord | null>;

  failExecution(
    executionId: string,
    error: string
  ): Promise<ExecutionRecord | null>;
}

// ── Execution State (read/write state access) ─────────────────

/**
 * ExecutionState — execution record state access.
 *
 * Responsibility: ONE — reading and writing execution record data.
 * Does NOT perform lifecycle transitions (that's ExecutionLifecycle).
 * Does NOT manage step data (that's StepManager).
 *
 * Used for lightweight metadata mutations like:
 *   - Updating brainPlan after planning
 *   - Clearing plan on revision
 *   - Switching brainType on delegation
 */
export interface ExecutionState {
  get(id: string): ExecutionRecord | undefined;

  update(
    id: string,
    updates: Partial<ExecutionRecord>
  ): ExecutionRecord | undefined;
}

// ── Telemetry Writer (observability) ────────────────────────

/**
 * TelemetryWriter — journaling and event emission.
 *
 * Responsibility: ONE — writing observability data.
 * Does NOT read telemetry (hooks handle that).
 */
export interface TelemetryWriter {
  journal(
    executionId: string,
    type: JournalEntryType,
    data?: Record<string, unknown>,
    stepId?: string
  ): void;

  emitEvent(
    type: PlatformEventType,
    context: ExecutionContext,
    data?: Record<string, unknown>,
    durationMs?: number
  ): Promise<void>;
}

// ── Context Factory (context building) ──────────────────────

/**
 * ContextFactory — builds execution contexts for telemetry.
 *
 * Responsibility: ONE — creating ExecutionContext objects.
 */
export interface ContextFactory {
  build(record: ExecutionRecord, stepId?: string): ExecutionContext;
}

// ── Phase Services (composed facade) ────────────────────────

/**
 * PhaseServices — the services bag that phases receive.
 *
 * Composed of micro-facades. Each facade owns ONE responsibility.
 * Phases access only the facades they need.
 *
 * Design rule:
 *   - If a new capability is needed, add a NEW facade.
 *   - NEVER add methods to existing facades.
 *   - NEVER expose the engine directly.
 *
 * @example
 * ```ts
 * // Planning phase only needs these:
 * ctx.stepManager.add(...)
 * ctx.executionQuery.get(...)
 * ctx.telemetry.journal(...)
 * ctx.contextFactory.build(...)
 * ```
 */
export interface PhaseServices {
  /** Step data manipulation (add, update) */
  readonly stepManager: StepManager;

  /** Execution and step state transitions */
  readonly executionLifecycle: ExecutionLifecycle;

  /** Read/write execution record state access */
  readonly executionState: ExecutionState;

  /** Journaling and event emission */
  readonly telemetry: TelemetryWriter;

  /** Execution context building */
  readonly contextFactory: ContextFactory;
}
