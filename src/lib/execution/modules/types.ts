// ============================================================
// Phoenix v9.5 — Execution Module Types
//
// Shared types and interfaces for execution modules.
// Modules are stateless services that receive dependencies
// through TickContext on each tick() call.
//
// Architecture rule:
//   ExecutionEngine = dispatcher (orchestration only)
//   Modules = stateless services (one responsibility each)
//   TickContext = dependency injection (no circular imports)
// ============================================================

import type {
  ExecutionRecord,
  ExecutionStepRecord,
  ExecutionContext,
  PlatformEventType,
} from "@/lib/platform/types";
import type { JournalEntryType } from "../executionJournal";
import type { ExecutionStore } from "../store";
import type {
  BrainPlan,
  BrainReflection,
  ExecutionStateView,
} from "@/lib/contracts";
import type { BrainInvoker } from "../brainInvoker";

// ── Tick Context ──────────────────────────────────────────

/**
 * Dependency injection context for execution modules.
 *
 * Modules receive this on every tick() call instead of
 * importing the engine directly. This prevents circular
 * dependencies and keeps modules stateless.
 *
 * The engine creates this context from its own state.
 */
export interface TickContext {
  /** Read-only access to the execution store */
  readonly store: ExecutionStore;

  // ── Engine Operations (delegated from ExecutionEngine) ──

  addStep(
    executionId: string,
    step: Omit<ExecutionStepRecord, "id">
  ): Promise<ExecutionStepRecord | null>;

  updateStep(
    executionId: string,
    stepId: string,
    updates: Partial<ExecutionStepRecord>
  ): Promise<ExecutionStepRecord | null>;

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

  // ── Infrastructure (from engineBridge) ──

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

  buildContext(
    record: ExecutionRecord,
    stepId?: string
  ): ExecutionContext;
}

// ── Phase Types ───────────────────────────────────────────

/** Input to a planning tick */
export interface PlanningTickInput {
  executionId: string;
  record: ExecutionRecord;
  brainType: string;
  stateView: ExecutionStateView;
  invoker: BrainInvoker;
}

/** Input to a decision tick */
export interface DecisionTickInput {
  executionId: string;
  record: ExecutionRecord;
  brainType: string;
  stateView: ExecutionStateView;
  invoker: BrainInvoker;
}

/** Input to a reflection tick */
export interface ReflectionTickInput {
  executionId: string;
  record: ExecutionRecord;
  brainType: string;
  stateView: ExecutionStateView;
  step: ExecutionStepRecord;
  invoker: BrainInvoker;
}

// ── Step Resolver Types ───────────────────────────────────

/** Input to step resolution */
export interface StepResolverInput {
  record: ExecutionRecord;
  plan: BrainPlan;
}
