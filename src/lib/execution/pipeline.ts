// ============================================================
// Phoenix v9.5 — Execution Pipeline
//
// The ExecutionPipeline orchestrates phase execution.
// Each tick runs the pipeline, which iterates through
// registered phases in order.
//
// Architecture:
//   ExecutionEngine.tick() → pipeline.run(cycle)
//   pipeline.run() → for each phase → phase.run(cycle, ctx)
//
// Key design decisions:
//   - Phases are ordered (registration order matters)
//   - Each phase decides if it applies (returns handled/not)
//   - Pipeline stops when a phase yields a result
//   - New features = new phases (register, never modify engine)
//
// This is the Phase Pipeline Pattern — used by Kubernetes
// controllers, Temporal workflows, and serious orchestrators.
//
// v10 test: Can you add DelegationPhase without modifying
// ExecutionEngine? If yes → architecture is mature.
// ============================================================

import type { ExecutionRecord } from "@/lib/platform/types";
import type { BrainReflection } from "@/lib/contracts";
import type { ExecutionCycle } from "./cycle";

// ── Phase Context (engine operations delegated to phases) ───

import type {
  ExecutionStepRecord,
  ExecutionContext,
  PlatformEventType,
} from "@/lib/platform/types";
import type { JournalEntryType } from "./executionJournal";
import type { ExecutionStore } from "./store";

/**
 * PhaseContext — engine operations available to phases.
 *
 * This is the dependency injection mechanism.
 * Phases never import the engine directly.
 * They receive operations through this context.
 *
 * Separated from ExecutionCycle because:
 *   - Cycle = execution-specific state (data)
 *   - Context = engine operations (behavior)
 */
export interface PhaseContext {
  readonly store: ExecutionStore;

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

// ── Phase Result ───────────────────────────────────────────

/**
 * Result of a phase execution.
 *
 * - `handled: false` → phase had nothing to do, pipeline continues
 * - `handled: true`  → phase did work, pipeline stops and returns record
 */
export type PhaseResult =
  | { handled: false }
  | { handled: true; record: ExecutionRecord | null };

// ── Execution Phase Interface ──────────────────────────────

/**
 * ExecutionPhase — the contract for all pipeline phases.
 *
 * A phase is a stateless service with ONE responsibility.
 * It receives the cycle (state) and context (operations).
 * It returns whether it handled the tick.
 *
 * Implementation rules:
 *   - MUST be stateless (no mutable instance fields)
 *   - MUST NOT import from engine.ts or kernel/
 *   - MAY import from contracts/, cycle.ts, engineBridge.ts
 *   - MUST check cycle.isTerminal before doing work
 *   - MUST call cycle.markHandled() if it handles the tick
 *
 * @example
 * ```ts
 * class BudgetPhase implements ExecutionPhase {
 *   readonly name = "budget";
 *   async run(cycle: ExecutionCycle, ctx: PhaseContext): Promise<PhaseResult> {
 *     if (cycle.isTerminal) return { handled: false };
 *     const budget = checkBudget(cycle.executionId);
 *     if (budget.exhausted) {
 *       await ctx.failExecution(cycle.executionId, "Budget exhausted");
 *       cycle.record = ctx.store.get(cycle.executionId)!;
 *       return { handled: true, record: cycle.record };
 *     }
 *     return { handled: false };
 *   }
 * }
 * ```
 */
export interface ExecutionPhase {
  /** Unique phase name (for observability and ordering) */
  readonly name: string;

  /**
   * Execute the phase against the current cycle.
   *
   * @param cycle - Shared execution state (read/write)
   * @param ctx - Engine operations (read-only)
   * @returns Whether this phase handled the tick
   */
  run(cycle: ExecutionCycle, ctx: PhaseContext): Promise<PhaseResult>;
}

// ── Execution Pipeline ─────────────────────────────────────

/**
 * ExecutionPipeline — orchestrates ordered phase execution.
 *
 * The pipeline is the core runtime pattern. It:
 *   1. Receives a cycle (execution state)
 *   2. Iterates through registered phases
 *   3. Stops when a phase handles the tick
 *   4. Returns the final execution record
 *
 * Adding new behavior = registering a new phase.
 * Modifying engine = NEVER (after initial pipeline setup).
 *
 * Default phase order:
 *   1. PlanningPhase — creates plan if missing
 *   2. ReflectionPhase — reflects on last step if needed
 *   3. DecisionPhase — decides next action
 *
 * Future phases (v10+):
 *   - BudgetPhase — pre-check budgets before any brain work
 *   - DelegationPhase — handle multi-agent delegation
 *   - RecoveryPhase — handle failure recovery policies
 *   - SafetyPhase — admission gates and circuit breakers
 */
export class ExecutionPipeline {
  private phases: ExecutionPhase[] = [];

  /**
   * Register a phase. Order matters — first matching phase wins.
   *
   * @param phase - The phase to register
   * @returns this (for chaining)
   */
  register(phase: ExecutionPhase): this {
    this.phases.push(phase);
    return this;
  }

  /**
   * Get registered phases (for observability).
   */
  getPhases(): readonly ExecutionPhase[] {
    return this.phases;
  }

  /**
   * Run the pipeline against an execution cycle.
   *
   * Iterates through phases in registration order.
   * Stops when a phase returns `handled: true`.
   * If no phase handles the tick, returns current record.
   *
   * @param cycle - The execution cycle (created by engine)
   * @param ctx - Engine operations (created by engine)
   * @returns The updated execution record, or null
   */
  async run(
    cycle: ExecutionCycle,
    ctx: PhaseContext
  ): Promise<ExecutionRecord | null> {
    // Terminal states — skip pipeline entirely
    if (cycle.isTerminal) {
      return cycle.record;
    }

    // Run each phase until one handles the tick
    for (const phase of this.phases) {
      try {
        const result = await phase.run(cycle, ctx);

        if (result.handled) {
          cycle.markHandled(phase.name);
          return result.record ?? ctx.store.get(cycle.executionId);
        }
      } catch (err) {
        // Phase failure should NOT crash the pipeline
        // Log and continue to next phase
        const { runtimeLog } = await import("@/lib/runtime-supervisor");
        runtimeLog("error", `Phase "${phase.name}" failed: ${err instanceof Error ? err.message : String(err)}`, {
          component: "ExecutionPipeline",
          phase: phase.name,
          executionId: cycle.executionId,
        });
      }
    }

    // No phase handled — return current record
    return ctx.store.get(cycle.executionId);
  }
}
