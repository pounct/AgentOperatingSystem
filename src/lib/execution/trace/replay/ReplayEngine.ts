// ============================================================
// Phoenix Replay Engine — Deterministic Execution Replay
//
// Reconstructs execution state from validated TraceEvent[].
// Never calls external systems. Uses recorded data only.
//
// Properties:
//   - Deterministic: same trace → same result (always)
//   - Idempotent: replay(trace) = replay(trace) (always)
//   - Step-by-step: supports incremental replay for time-travel debug
//   - Pure: no side effects, no external calls, no I/O
//
// Architecture:
//   Trace (validated) → ReplayEngine → ReplayState + ReplayResult
//
// The replay engine reconstructs state FROM the trace.
// It does NOT re-execute the original code.
// This is the critical distinction — see Trace Spec Replay Model.
//
// Reference: docs/phoenix-execution-trace-spec.md
// ============================================================

import type { TraceEvent } from "../validator/types";
import type {
  ReplayEngineConfig,
  ReplayState,
  ReplayDecision,
  ReplayMutation,
  ReplayAnomaly,
  ReplayResult,
  ReplayProgress,
  ReplayLifecycleState,
} from "./types";

/** Terminal lifecycle states */
const TERMINAL_STATES: ReadonlySet<string> = new Set([
  "failed",
  "completed",
  "cancelled",
]);

/**
 * ReplayEngine — deterministic execution state reconstructor.
 *
 * Replays a validated trace to reconstruct execution state.
 * The replay is purely observational:
 *   - Never calls Brain, Tools, Memory, or external services
 *   - Never re-evaluates policies
 *   - Never re-runs phases
 *   - Uses recorded trace data only
 *
 * Supports two modes:
 *   - Full replay: replayAll() → ReplayResult
 *   - Step-by-step: step() → ReplayProgress (for time-travel debug)
 *
 * @example
 * ```ts
 * // Full replay
 * const engine = new ReplayEngine(validatedTrace);
 * const result = engine.replayAll();
 * console.log(result.finalState);    // "failed"
 * console.log(result.decisions);     // [...]
 * console.log(result.anomalies);     // []
 *
 * // Step-by-step replay (time-travel debug)
 * const stepEngine = new ReplayEngine(validatedTrace);
 * let progress: ReplayProgress;
 * while (!(progress = stepEngine.step()).complete) {
 *   if (progress.anomaly) {
 *     console.error("Anomaly at step", progress.event);
 *     break;
 *   }
 * }
 * ```
 */
export class ReplayEngine {
  /** Trace events to replay */
  private readonly trace: TraceEvent[];

  /** Configuration */
  private readonly config: Required<ReplayEngineConfig>;

  /** Current replay position (event index) */
  private currentIndex: number;

  /** Reconstructed state */
  private state: ReplayState;

  /** Anomalies detected so far */
  private anomalies: ReplayAnomaly[];

  /**
   * Create a new ReplayEngine.
   *
   * @param trace - Validated trace events (should be validated by TraceValidator first)
   * @param config - Optional replay configuration
   */
  constructor(trace: TraceEvent[], config?: ReplayEngineConfig) {
    this.trace = trace;
    this.config = {
      stopOnAnomaly: config?.stopOnAnomaly ?? false,
      maxAnomalies: config?.maxAnomalies ?? 50,
    };
    this.currentIndex = 0;
    this.anomalies = [];
    this.state = this.createInitialState();
  }

  // ══════════════════════════════════════════════════════════
  // FULL REPLAY
  // ══════════════════════════════════════════════════════════

  /**
   * Replay the entire trace and return the final result.
   *
   * Processes all events and produces a complete ReplayResult
   * with decisions, mutations, anomalies, and final state.
   *
   * @returns Complete replay result
   */
  replayAll(): ReplayResult {
    this.reset();

    while (this.currentIndex < this.trace.length) {
      if (!this.processNext()) break;
    }

    return this.buildResult();
  }

  // ══════════════════════════════════════════════════════════
  // STEP-BY-STEP REPLAY
  // ══════════════════════════════════════════════════════════

  /**
   * Process the next trace event and return progress.
   *
   * Returns a snapshot of the reconstructed state after
   * processing one event. Useful for time-travel debugging:
   * step through events one at a time, inspecting state.
   *
   * @returns Progress snapshot (complete=true when all events processed)
   */
  step(): ReplayProgress {
    if (this.currentIndex >= this.trace.length) {
      return {
        state: this.snapshotState(),
        event: null,
        complete: true,
        anomaly: null,
      };
    }

    const anomaly = this.processNext();

    return {
      state: this.snapshotState(),
      event: this.currentIndex > 0
        ? {
            type: this.trace[this.currentIndex - 1].type,
            sequence: this.trace[this.currentIndex - 1].sequence,
            timestamp: this.trace[this.currentIndex - 1].timestamp,
          }
        : null,
      complete: this.currentIndex >= this.trace.length,
      anomaly,
    };
  }

  /**
   * Jump to a specific event index and replay from there.
   *
   * Resets state and replays from event 0 up to (and including)
   * the target index. This is NOT random access — it replays
   * from the beginning to ensure deterministic reconstruction.
   *
   * @param targetIndex - Event index to replay up to (0-based)
   * @returns State snapshot at the target index
   */
  jumpTo(targetIndex: number): ReplayState {
    if (targetIndex < 0) targetIndex = 0;
    if (targetIndex >= this.trace.length) targetIndex = this.trace.length - 1;

    this.reset();

    while (this.currentIndex <= targetIndex && this.currentIndex < this.trace.length) {
      if (!this.processNext()) break;
    }

    return this.snapshotState();
  }

  /**
   * Get the current reconstructed state snapshot.
   *
   * @returns Immutable snapshot of current replay state
   */
  getState(): ReplayState {
    return this.snapshotState();
  }

  // ══════════════════════════════════════════════════════════
  // INTERNAL — EVENT PROCESSING
  // ══════════════════════════════════════════════════════════

  /**
   * Process the next trace event.
   *
   * Updates reconstructed state based on event type:
   *   - execution.state → update lifecycle state
   *   - execution.outcome → record decision
   *   - execution.mutation → record mutation + update state
   *   - execution.started/completed/failed/paused → update lifecycle
   *
   * @returns Anomaly if detected, null otherwise. Also returns null if stopOnAnomaly triggered.
   */
  private processNext(): ReplayAnomaly | null {
    const event = this.trace[this.currentIndex];
    this.currentIndex++;

    let anomaly: ReplayAnomaly | null = null;

    switch (event.type) {
      case "execution.state": {
        const newState = event.payload?.state as string | undefined;
        if (newState) {
          anomaly = this.transitionState(newState as ReplayLifecycleState, event);
        }
        break;
      }

      case "execution.outcome": {
        this.recordDecision(event);
        break;
      }

      case "execution.mutation": {
        anomaly = this.recordMutation(event);
        // Mutations may also imply a state change
        const to = event.payload?.to as string | undefined;
        if (to) {
          const stateAnomaly = this.transitionState(to as ReplayLifecycleState, event);
          if (!anomaly && stateAnomaly) anomaly = stateAnomaly;
        }
        break;
      }

      case "execution.started":
        anomaly = this.transitionState("running", event);
        break;

      case "execution.completed":
        anomaly = this.transitionState("completed", event);
        break;

      case "execution.failed":
        anomaly = this.transitionState("failed", event);
        break;

      case "execution.paused":
        anomaly = this.transitionState("paused", event);
        break;

      case "execution.resumed":
        anomaly = this.transitionState("running", event);
        break;

      // Informational events — no state change, just track
      case "step.created":
      case "step.started":
      case "step.completed":
      case "step.failed":
      case "tool.requested":
      case "tool.completed":
      case "tool.failed":
      case "policy.evaluated":
      case "policy.denied":
      case "model.requested":
      case "model.completed":
      case "model.failed":
      case "memory.read":
      case "memory.write":
      case "reflection.evaluated":
      case "heartbeat":
        // No state change — purely observational
        break;

      default:
        // Unknown event type — not an error, just untracked
        break;
    }

    // Check if we should stop due to anomaly
    if (anomaly) {
      this.anomalies.push(anomaly);
      if (this.config.stopOnAnomaly) {
        return null; // Stop processing
      }
      if (this.anomalies.length >= this.config.maxAnomalies) {
        return null; // Stop — too many anomalies
      }
    }

    return anomaly;
  }

  /**
   * Transition the lifecycle state and check for anomalies.
   */
  private transitionState(
    newState: ReplayLifecycleState,
    event: TraceEvent
  ): ReplayAnomaly | null {
    const prevState = this.state.lifecycleState;

    // Check for transition after terminal (anomaly)
    if (this.state.isTerminal && prevState === newState) {
      return {
        code: "DUPLICATE_TERMINAL",
        message: `Duplicate terminal state: ${prevState}`,
        sequence: event.sequence,
        timestamp: event.timestamp,
      };
    }

    if (this.state.isTerminal && prevState !== newState) {
      return {
        code: "TRANSITION_AFTER_TERMINAL",
        message: `Transition after terminal: ${prevState} → ${newState}`,
        sequence: event.sequence,
        timestamp: event.timestamp,
      };
    }

    this.state.lifecycleState = newState;
    this.state.isTerminal = TERMINAL_STATES.has(newState);

    return null;
  }

  /**
   * Record a decision from an execution.outcome event.
   */
  private recordDecision(event: TraceEvent): void {
    const decision: ReplayDecision = {
      sequence: event.sequence,
      action: String(event.payload?.action ?? "unknown"),
      authority: String(event.payload?.authority ?? "unknown"),
      reason: event.payload?.reason as string | undefined,
      timestamp: event.timestamp,
    };

    this.state.decisions.push(decision);
    this.state.decisionCount = this.state.decisions.length;
  }

  /**
   * Record a mutation from an execution.mutation event.
   * Checks authority consistency with I1/I2.
   */
  private recordMutation(event: TraceEvent): ReplayAnomaly | null {
    const authority = String(event.payload?.authority ?? "unknown");

    // I2 check: only engine can mutate
    if (authority !== "engine") {
      return {
        code: "NON_ENGINE_MUTATION",
        message: `Mutation by non-engine authority: ${authority}`,
        sequence: event.sequence,
        timestamp: event.timestamp,
      };
    }

    const mutation: ReplayMutation = {
      sequence: event.sequence,
      from: event.payload?.from as string | undefined,
      to: String(event.payload?.to ?? "unknown"),
      authority,
      timestamp: event.timestamp,
    };

    this.state.mutations.push(mutation);
    this.state.mutationCount = this.state.mutations.length;

    return null;
  }

  // ══════════════════════════════════════════════════════════
  // INTERNAL — STATE MANAGEMENT
  // ══════════════════════════════════════════════════════════

  /**
   * Create initial replay state.
   */
  private createInitialState(): ReplayState {
    return {
      lifecycleState: "initialized",
      eventIndex: 0,
      decisionCount: 0,
      mutationCount: 0,
      isTerminal: false,
      decisions: [],
      mutations: [],
    };
  }

  /**
   * Reset replay to beginning.
   */
  private reset(): void {
    this.currentIndex = 0;
    this.anomalies = [];
    this.state = this.createInitialState();
  }

  /**
   * Create an immutable snapshot of current state.
   */
  private snapshotState(): ReplayState {
    return {
      lifecycleState: this.state.lifecycleState,
      eventIndex: this.currentIndex - 1, // Last processed event
      decisionCount: this.state.decisionCount,
      mutationCount: this.state.mutationCount,
      isTerminal: this.state.isTerminal,
      decisions: [...this.state.decisions],
      mutations: [...this.state.mutations],
    };
  }

  /**
   * Build final replay result.
   */
  private buildResult(): ReplayResult {
    return {
      clean: this.anomalies.length === 0,
      finalState: this.state.lifecycleState,
      eventsReplayed: this.currentIndex,
      decisions: [...this.state.decisions],
      mutations: [...this.state.mutations],
      anomalies: [...this.anomalies],
      executionId: this.trace[0]?.executionId ?? "unknown",
    };
  }

  // ══════════════════════════════════════════════════════════
  // PUBLIC — INSPECTION
  // ══════════════════════════════════════════════════════════

  /**
   * Get the execution ID from the trace.
   */
  getExecutionId(): string {
    return this.trace[0]?.executionId ?? "unknown";
  }

  /**
   * Get total event count in the trace.
   */
  getEventCount(): number {
    return this.trace.length;
  }

  /**
   * Get anomalies detected so far (during step-by-step replay).
   */
  getAnomalies(): ReplayAnomaly[] {
    return [...this.anomalies];
  }
}
