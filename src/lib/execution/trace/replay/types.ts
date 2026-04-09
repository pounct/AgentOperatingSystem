// ============================================================
// Phoenix Replay Engine — Types
//
// Types for deterministic replay of validated traces.
// The replay engine reconstructs execution state from
// TraceEvent[] without calling any external systems.
//
// Design rules:
//   - Never calls Brain, Tools, Memory, or external services
//   - Uses recorded trace data only (deterministic)
//   - Replay of same trace always produces same result
//
// Reference: docs/phoenix-execution-trace-spec.md (Replay Model)
// ============================================================

// ── Replay Lifecycle State ────────────────────────────────

/** Reconstructed execution states during replay */
export type ReplayLifecycleState =
  | "initialized"
  | "running"
  | "paused"
  | "failed"
  | "completed"
  | "cancelled";

// ── Replay Decision ───────────────────────────────────────

/**
 * A decision observed during replay.
 * Extracted from execution.outcome events in the trace.
 */
export interface ReplayDecision {
  /** Sequence number of the outcome event */
  sequence: number;
  /** The action decided: continue, pause, fail, retry */
  action: string;
  /** Who made the decision: policy, phase, engine */
  authority: string;
  /** Why the decision was made */
  reason?: string;
  /** Original event timestamp */
  timestamp: number;
}

// ── Replay Mutation ───────────────────────────────────────

/**
 * A state mutation observed during replay.
 * Extracted from execution.mutation events in the trace.
 */
export interface ReplayMutation {
  /** Sequence number of the mutation event */
  sequence: number;
  /** Previous state (if known) */
  from?: string;
  /** New state after mutation */
  to: string;
  /** Authority that performed the mutation */
  authority: string;
  /** Original event timestamp */
  timestamp: number;
}

// ── Replay Anomaly ────────────────────────────────────────

/**
 * An anomaly detected during replay.
 *
 * Anomalies are structural inconsistencies found while
 * stepping through the trace. They are NOT validation errors
 * (those are caught by TraceValidator). Anomalies are
 * unexpected patterns that may indicate runtime issues.
 *
 * Examples:
 *   - Multiple terminal states (double-fail)
 *   - Transition after terminal
 *   - Outcome without corresponding mutation
 */
export interface ReplayAnomaly {
  code: string;
  message: string;
  sequence: number;
  timestamp: number;
}

// ── Replay State (snapshot) ───────────────────────────────

/**
 * Reconstructed execution state at a point during replay.
 *
 * This is the "state@t" that enables time-travel debugging.
 * Every property is derived from trace events only.
 */
export interface ReplayState {
  /** Current lifecycle state */
  lifecycleState: ReplayLifecycleState;
  /** Index of the last processed trace event */
  eventIndex: number;
  /** Number of decisions observed so far */
  decisionCount: number;
  /** Number of mutations observed so far */
  mutationCount: number;
  /** Whether the execution has reached a terminal state */
  isTerminal: boolean;
  /** All decisions observed up to this point */
  decisions: ReplayDecision[];
  /** All mutations observed up to this point */
  mutations: ReplayMutation[];
}

// ── Replay Result ─────────────────────────────────────────

/**
 * Full result of replaying a trace.
 *
 * Contains the final reconstructed state, all observed
 * decisions and mutations, and any anomalies detected.
 */
export interface ReplayResult {
  /** Whether replay completed without anomalies */
  clean: boolean;
  /** Final reconstructed execution state */
  finalState: ReplayLifecycleState;
  /** Total events replayed */
  eventsReplayed: number;
  /** All decisions observed during replay */
  decisions: ReplayDecision[];
  /** All mutations observed during replay */
  mutations: ReplayMutation[];
  /** Anomalies detected during replay (empty = clean) */
  anomalies: ReplayAnomaly[];
  /** Execution ID from the trace */
  executionId: string;
}

// ── Replay Progress ───────────────────────────────────────

/**
 * Progress snapshot during step-by-step replay.
 * Returned after each step() call.
 */
export interface ReplayProgress {
  /** Current replay state snapshot */
  state: ReplayState;
  /** The event that was just processed */
  event: {
    type: string;
    sequence: number;
    timestamp: number;
  } | null;
  /** Whether replay is complete (all events processed) */
  complete: boolean;
  /** Anomaly detected on this step (if any) */
  anomaly: ReplayAnomaly | null;
}

// ── Replay Engine Config ──────────────────────────────────

/**
 * Configuration for the ReplayEngine.
 *
 * @param stopOnAnomaly - If true, stops replay at first anomaly (default: false)
 * @param maxAnomalies  - Maximum anomalies before auto-stop (default: 50)
 */
export interface ReplayEngineConfig {
  stopOnAnomaly?: boolean;
  maxAnomalies?: number;
}
