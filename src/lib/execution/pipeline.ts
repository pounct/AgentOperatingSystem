// ============================================================
// Phoenix v9.8 — Execution Pipeline
//
// The ExecutionPipeline orchestrates phase execution with
// explicit ordering, flow control, and lifecycle hooks.
//
// Architecture:
//   ExecutionEngine.tick() → pipeline.run(cycle)
//   pipeline.run() → sort by order → hooks.before → phase.run → hooks.after
//
// v9.6 — Phase ordering: explicit `order` field, sorted before run
// v9.7 — PhaseResult richer: `next` flow control (stop/continue/repeat/jump)
// v9.8 — Phase hooks: beforePhase/afterPhase lifecycle callbacks
//
// This is the Phase Pipeline Pattern — used by Kubernetes
// controllers, Temporal workflows, and serious orchestrators.
//
// v10 test: Can you add DelegationPhase without modifying
// ExecutionEngine? If yes → architecture is mature.
// ============================================================

import type { ExecutionRecord } from "@/lib/platform/types";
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

// ── Phase Result (v9.7 — richer contract) ──────────────────

/**
 * Flow control directive for the pipeline.
 *
 * - `"stop"`    → pipeline stops (default when handled=true)
 * - `"continue"`→ pipeline continues to next phase
 * - `"repeat"`  → pipeline re-runs this same phase (max 3 iterations)
 * - `"jump"`    → pipeline jumps to phase named in `jumpTo`
 */
export type PhaseNextAction = "continue" | "stop" | "repeat" | "jump";

/**
 * Result of a phase execution (v9.7 richer contract).
 *
 * handled=false → phase had nothing to do, pipeline continues
 * handled=true  → phase did work, pipeline behavior controlled by `next`:
 *   - `next: "stop"` (default) → pipeline stops, returns record
 *   - `next: "continue"` → pipeline continues to next phase
 *   - `next: "repeat"` → pipeline re-runs this phase (max 3)
 *   - `next: "jump"` → pipeline jumps to phase named in `jumpTo`
 *
 * This contract is forward-compatible: new actions can be added
 * without modifying existing phases.
 */
export type PhaseResult =
  | { handled: false }
  | {
      handled: true;
      record: ExecutionRecord | null;
      next?: PhaseNextAction;
      jumpTo?: string;
    };

// ── Phase Hook (v9.8 — lifecycle callbacks) ────────────────

/**
 * PhaseHook — lifecycle callbacks for pipeline phases.
 *
 * Hooks enable cross-cutting concerns (telemetry, tracing,
 * debugging, shadow execution) WITHOUT modifying phases.
 *
 * Hooks are called for every phase in every pipeline run.
 * They receive the phase, cycle, and (for afterPhase) the result.
 *
 * @example
 * ```ts
 * const telemetryHook: PhaseHook = {
 *   name: "telemetry",
 *   beforePhase(phase, cycle) {
 *     traceStart(phase.name, cycle.executionId);
 *   },
 *   afterPhase(phase, cycle, result, durationMs) {
 *     traceEnd(phase.name, cycle.executionId, durationMs, result.handled);
 *   },
 * };
 * ```
 */
export interface PhaseHook {
  /** Hook name (for observability and deduplication) */
  readonly name: string;

  /**
   * Called BEFORE a phase runs.
   * Use for: tracing start, metrics setup, logging, shadow execution init.
   * Must NOT modify cycle or context.
   */
  beforePhase?(
    phase: ExecutionPhase,
    cycle: ExecutionCycle
  ): Promise<void> | void;

  /**
   * Called AFTER a phase runs (success or failure).
   * Use for: tracing end, metrics recording, result logging, shadow comparison.
   * Must NOT modify cycle or context.
   *
   * @param result - The phase result (or a synthetic { handled: false } on error)
   * @param durationMs - Phase execution duration in milliseconds
   */
  afterPhase?(
    phase: ExecutionPhase,
    cycle: ExecutionCycle,
    result: PhaseResult,
    durationMs: number
  ): Promise<void> | void;
}

// ── Execution Phase Interface (v9.6 — with ordering) ───────

/**
 * ExecutionPhase — the contract for all pipeline phases.
 *
 * A phase is a stateless service with ONE responsibility.
 * It receives the cycle (state) and context (operations).
 * It returns whether it handled the tick + flow control.
 *
 * v9.6: Added `order` field — phases are sorted by order before
 * each pipeline run. This prevents registration-order bugs.
 *
 * v9.7: PhaseResult now includes `next` for flow control
 * (stop/continue/repeat/jump).
 *
 * Implementation rules:
 *   - MUST be stateless (no mutable instance fields)
 *   - MUST NOT import from engine.ts or kernel/
 *   - MAY import from contracts/, cycle.ts, engineBridge.ts
 *   - MUST check cycle.isTerminal before doing work
 *   - MUST return appropriate `next` action when handled=true
 *
 * @example
 * ```ts
 * class BudgetPhase implements ExecutionPhase {
 *   readonly name = "budget";
 *   readonly order = 50; // runs before planning (100)
 *   async run(cycle: ExecutionCycle, ctx: PhaseContext): Promise<PhaseResult> {
 *     if (cycle.isTerminal) return { handled: false };
 *     const budget = checkBudget(cycle.executionId);
 *     if (budget.exhausted) {
 *       await ctx.failExecution(cycle.executionId, "Budget exhausted");
 *       return {
 *         handled: true,
 *         record: ctx.store.get(cycle.executionId),
 *         next: "stop",
 *       };
 *     }
 *     return { handled: false };
 *   }
 * }
 * ```
 */
export interface ExecutionPhase {
  /** Unique phase name (for observability, ordering, and jump targets) */
  readonly name: string;

  /**
   * Phase execution order (v9.6).
   *
   * Phases are sorted by this value before each pipeline run.
   * Lower values run first. Use multiples of 50 for breathing room.
   *
   * Suggested order ranges:
   *   - Safety/Budget/Admission: 0–49
   *   - Planning: 100–149
   *   - Recovery: 150–199
   *   - Reflection: 200–249
   *   - Decision: 300–349
   *   - Delegation: 400–449
   *   - Cleanup/Post-processing: 500+
   */
  readonly order: number;

  /**
   * Execute the phase against the current cycle.
   *
   * @param cycle - Shared execution state (read/write)
   * @param ctx - Engine operations (read-only)
   * @returns Phase result with optional flow control
   */
  run(cycle: ExecutionCycle, ctx: PhaseContext): Promise<PhaseResult>;
}

// ── Execution Pipeline (v9.8 — hooks + ordering + flow) ─────

/** Maximum repeat iterations before forced stop (safety guard) */
const MAX_REPEAT_ITERATIONS = 3;

/**
 * ExecutionPipeline — orchestrates ordered phase execution
 * with lifecycle hooks and flow control.
 *
 * v9.6: Phases sorted by `order` field before each run.
 * v9.7: PhaseResult `next` controls pipeline flow (stop/continue/repeat/jump).
 * v9.8: PhaseHook callbacks fire before/after each phase.
 *
 * The pipeline is the core runtime pattern. It:
 *   1. Sorts phases by order (deterministic)
 *   2. Runs beforePhase hooks
 *   3. Executes phase.run()
 *   4. Runs afterPhase hooks
 *   5. Evaluates `next` flow control
 *   6. Repeats or jumps as directed
 *
 * Adding new behavior = registering a new phase.
 * Adding cross-cutting concerns = registering a hook.
 * Modifying engine = NEVER (after initial pipeline setup).
 *
 * Default phase order:
 *   100 — PlanningPhase (creates plan if missing)
 *   200 — ReflectionPhase (reflects on last step if needed)
 *   300 — DecisionPhase (decides next action)
 *
 * Future phases (v10+):
 *    50 — BudgetPhase (pre-check budgets before any brain work)
 *   400 — DelegationPhase (handle multi-agent delegation)
 *   150 — RecoveryPhase (handle failure recovery policies)
 */
export class ExecutionPipeline {
  private phases: ExecutionPhase[] = [];
  private hooks: PhaseHook[] = [];
  private sortedCache: ExecutionPhase[] | null = null;

  /**
   * Register a phase (v9.6 — order is read from phase.order).
   *
   * @param phase - The phase to register
   * @returns this (for chaining)
   */
  register(phase: ExecutionPhase): this {
    this.phases.push(phase);
    this.sortedCache = null; // invalidate sort cache
    return this;
  }

  /**
   * Register a lifecycle hook (v9.8).
   *
   * Hooks fire for every phase in every pipeline run.
   * Multiple hooks with the same name are allowed.
   *
   * @param hook - The lifecycle hook
   * @returns this (for chaining)
   */
  addHook(hook: PhaseHook): this {
    this.hooks.push(hook);
    return this;
  }

  /**
   * Remove all hooks with the given name.
   *
   * @param name - Hook name to remove
   * @returns this (for chaining)
   */
  removeHook(name: string): this {
    this.hooks = this.hooks.filter((h) => h.name !== name);
    return this;
  }

  /**
   * Get registered phases in execution order (for observability).
   */
  getPhases(): readonly ExecutionPhase[] {
    return this.getSortedPhases();
  }

  /**
   * Get registered hooks (for observability).
   */
  getHooks(): readonly PhaseHook[] {
    return this.hooks;
  }

  // ── Internal: sorted phases ──

  private getSortedPhases(): ExecutionPhase[] {
    if (!this.sortedCache) {
      this.sortedCache = [...this.phases].sort((a, b) => a.order - b.order);
    }
    return this.sortedCache;
  }

  // ── Internal: hook dispatchers ──

  private async dispatchBefore(
    phase: ExecutionPhase,
    cycle: ExecutionCycle
  ): Promise<void> {
    for (const hook of this.hooks) {
      try {
        if (hook.beforePhase) {
          await hook.beforePhase(phase, cycle);
        }
      } catch (err) {
        // Hooks must NEVER crash the pipeline
        // Log but continue
        const { runtimeLog } = await import("@/lib/runtime-supervisor");
        runtimeLog("warn", `Hook "${hook.name}" beforePhase failed: ${err instanceof Error ? err.message : String(err)}`, {
          component: "ExecutionPipeline",
          hook: hook.name,
          phase: phase.name,
          executionId: cycle.executionId,
        });
      }
    }
  }

  private async dispatchAfter(
    phase: ExecutionPhase,
    cycle: ExecutionCycle,
    result: PhaseResult,
    durationMs: number
  ): Promise<void> {
    for (const hook of this.hooks) {
      try {
        if (hook.afterPhase) {
          await hook.afterPhase(phase, cycle, result, durationMs);
        }
      } catch (err) {
        const { runtimeLog } = await import("@/lib/runtime-supervisor");
        runtimeLog("warn", `Hook "${hook.name}" afterPhase failed: ${err instanceof Error ? err.message : String(err)}`, {
          component: "ExecutionPipeline",
          hook: hook.name,
          phase: phase.name,
          executionId: cycle.executionId,
        });
      }
    }
  }

  // ── Pipeline execution ──

  /**
   * Run the pipeline against an execution cycle.
   *
   * v9.6: Phases sorted by order before execution.
   * v9.7: PhaseResult `next` controls flow (stop/continue/repeat/jump).
   * v9.8: Hooks fire before/after each phase.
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

    const phases = this.getSortedPhases();
    let phaseIndex = 0;

    // Track repeat iterations per phase (safety guard)
    const repeatCounts = new Map<string, number>();

    while (phaseIndex < phases.length) {
      const phase = phases[phaseIndex];
      const phaseStart = Date.now();

      // v9.8 — beforePhase hooks
      await this.dispatchBefore(phase, cycle);

      let result: PhaseResult;

      try {
        result = await phase.run(cycle, ctx);
      } catch (err) {
        // Phase failure → synthetic { handled: false }
        // Log and continue to next phase
        const { runtimeLog } = await import("@/lib/runtime-supervisor");
        runtimeLog("error", `Phase "${phase.name}" failed: ${err instanceof Error ? err.message : String(err)}`, {
          component: "ExecutionPipeline",
          phase: phase.name,
          executionId: cycle.executionId,
        });

        result = { handled: false };

        // v9.8 — afterPhase hook (even on error)
        const durationMs = Date.now() - phaseStart;
        await this.dispatchAfter(phase, cycle, result, durationMs);

        phaseIndex++;
        continue;
      }

      const durationMs = Date.now() - phaseStart;

      // v9.8 — afterPhase hooks
      await this.dispatchAfter(phase, cycle, result, durationMs);

      // Unhandled → continue to next phase
      if (!result.handled) {
        phaseIndex++;
        continue;
      }

      // Handled → evaluate flow control (v9.7)
      const nextAction = result.next ?? "stop";

      switch (nextAction) {
        case "stop":
          // Default behavior: pipeline stops, return record
          cycle.markHandled(phase.name);
          return result.record ?? ctx.store.get(cycle.executionId);

        case "continue":
          // Phase handled but pipeline continues to next phase
          // Useful for phases that want to record state but not block
          cycle.markHandled(phase.name);
          phaseIndex++;
          break;

        case "repeat": {
          // Re-run this same phase (max 3 iterations to prevent infinite loops)
          const count = (repeatCounts.get(phase.name) ?? 0) + 1;
          repeatCounts.set(phase.name, count);

          if (count >= MAX_REPEAT_ITERATIONS) {
            const { runtimeLog } = await import("@/lib/runtime-supervisor");
            runtimeLog("warn", `Phase "${phase.name}" hit max repeat (${MAX_REPEAT_ITERATIONS}), stopping`, {
              component: "ExecutionPipeline",
              phase: phase.name,
              executionId: cycle.executionId,
            });
            cycle.markHandled(phase.name);
            return result.record ?? ctx.store.get(cycle.executionId);
          }
          // Stay on same phaseIndex — loop will re-run
          break;
        }

        case "jump": {
          // Jump to a named phase
          const targetName = result.jumpTo;
          if (!targetName) {
            const { runtimeLog } = await import("@/lib/runtime-supervisor");
            runtimeLog("warn", `Phase "${phase.name}" returned "jump" without jumpTo, stopping`, {
              component: "ExecutionPipeline",
              phase: phase.name,
              executionId: cycle.executionId,
            });
            cycle.markHandled(phase.name);
            return result.record ?? ctx.store.get(cycle.executionId);
          }

          const targetIndex = phases.findIndex((p) => p.name === targetName);
          if (targetIndex === -1) {
            const { runtimeLog } = await import("@/lib/runtime-supervisor");
            runtimeLog("warn", `Phase "${phase.name}" jumped to unknown phase "${targetName}", stopping`, {
              component: "ExecutionPipeline",
              phase: phase.name,
              jumpTo: targetName,
              executionId: cycle.executionId,
            });
            cycle.markHandled(phase.name);
            return result.record ?? ctx.store.get(cycle.executionId);
          }

          cycle.markHandled(phase.name);
          phaseIndex = targetIndex;
          break;
        }
      }
    }

    // No phase handled — return current record
    return ctx.store.get(cycle.executionId);
  }
}
