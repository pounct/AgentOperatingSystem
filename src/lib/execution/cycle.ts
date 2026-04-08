// ============================================================
// Phoenix v9.5 — Execution Cycle
//
// The ExecutionCycle is the shared state bag that phases
// read from and write to during one pipeline pass.
//
// Architecture rule:
//   Phases NEVER receive individual arguments.
//   Phases receive ONE ExecutionCycle.
//   Engine creates the cycle. Phases mutate it.
//
// This prevents argument explosion and enables phases to
// communicate through the cycle without direct coupling.
//
// The cycle is SHORT-LIVED: created per tick, discarded after.
// No persistent state in the cycle.
// ============================================================

import type {
  ExecutionRecord,
  ExecutionStepRecord,
} from "@/lib/platform/types";
import type {
  BrainPlan,
  BrainDecision,
  BrainReflection,
  ExecutionStateView,
} from "@/lib/contracts";
import type { BrainInvoker } from "./brainInvoker";

/**
 * ExecutionCycle — the shared state bag for one pipeline pass.
 *
 * Created by ExecutionEngine at the start of each tick().
 * Each phase reads/writes into this cycle.
 * The pipeline creates it once and passes it through all phases.
 *
 * Lifecycle:
 *   1. Engine creates cycle with executionId + record
 *   2. Pipeline enriches it with stateView, invoker, plan
 *   3. Phases read/write cycle fields
 *   4. Pipeline returns final record from cycle
 *   5. Cycle is discarded (no persistence)
 */
export class ExecutionCycle {
  // ── Identity (set by engine) ──

  /** Execution ID being ticked */
  readonly executionId: string;

  /** Current execution record (mutated by phases via store, NOT directly) */
  record: ExecutionRecord;

  /** Brain type assigned to this execution */
  brainType: string;

  // ── Brain Layer (set by pipeline before phases run) ──

  /** BrainInvoker instance for this tick */
  invoker: BrainInvoker | null = null;

  /** Read-only state view for brain (Golden Rule #2) */
  stateView: ExecutionStateView | null = null;

  /** Current plan (null if not yet planned) */
  plan: BrainPlan | null = null;

  /** Accumulated reflections for this execution */
  reflections: BrainReflection[];

  // ── Phase Results (set by phases during pipeline pass) ──

  /** The last step in the execution (used by reflection phase) */
  lastStep: ExecutionStepRecord | null = null;

  /** Name of the phase that handled this tick (for observability) */
  handledBy: string | null = null;

  /** Whether any phase handled this tick */
  readonly handled: boolean = false;

  // Internal mutable flag — set by phases via markHandled()
  private _handled = false;

  constructor(executionId: string, record: ExecutionRecord, brainType: string, reflections: BrainReflection[] = []) {
    this.executionId = executionId;
    this.record = record;
    this.brainType = brainType;
    this.reflections = reflections;
  }

  /**
   * Mark that a phase handled this tick.
   * Subsequent phases can check `cycle.handledBy` to skip.
   */
  markHandled(phaseName: string): void {
    if (!this._handled) {
      this._handled = true;
      this.handledBy = phaseName;
      // Use Object.defineProperty to make handled appear as true
      Object.defineProperty(this, "handled", { value: true, writable: false });
    }
  }

  /**
   * Whether the execution is in a terminal state.
   * Phases should check this and skip if true.
   */
  get isTerminal(): boolean {
    const status = this.record.status;
    return status === "COMPLETED" || status === "FAILED" || status === "CANCELLED";
  }

  /**
   * Whether there's a plan.
   */
  get hasPlan(): boolean {
    return this.plan !== null && this.plan.steps.length > 0;
  }

  /**
   * Whether a step is currently running.
   */
  get hasRunningStep(): boolean {
    return this.record.steps.some((s) => s.status === "running");
  }
}
