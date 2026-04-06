// ============================================================
// Phoenix Agent OS v7 — Agent Execution State Machine
//
// Formal state machine for managing the agent session lifecycle.
// All transitions are explicitly defined with guards, and every
// transition is audit-logged for debugging and observability.
//
// Terminal states: COMPLETED, FAILED, CANCELLED
// ============================================================

import type {
  ExecutionState,
  StateTransition,
  StateTransitionContext,
  StateTransitionLog,
  StateMachineSnapshot,
} from "./types";

// ════════════════════════════════════════════════════════════
// Constants
// ════════════════════════════════════════════════════════════

/** Maximum number of retries before the retry guard blocks further attempts. */
const DEFAULT_MAX_RETRIES = 3;

/** States from which no further transitions are allowed (except via reset). */
const TERMINAL_STATES: ReadonlySet<ExecutionState> = new Set<ExecutionState>([
  "COMPLETED",
  "FAILED",
  "CANCELLED",
]);

/** Every non-terminal state can transition to CANCELLED. */
const CANCELABLE_FROM_ALL: ExecutionState[] = [
  "CREATED",
  "PLANNED",
  "DAG_READY",
  "EXECUTING",
  "STEP_RUNNING",
  "STEP_WAITING_DEPS",
  "STEP_PARALLEL_EXEC",
  "TOOL_SANDBOXED",
  "REFLECTING",
  "RETRYING",
  "REVISING_PLAN",
  "PAUSED",
  "SCHEDULED",
];

// ════════════════════════════════════════════════════════════
// Transition Definitions
// ════════════════════════════════════════════════════════════

/**
 * Builds the complete set of valid state transitions.
 * Guards are functions that receive the transition context and
 * return `true` if the transition is allowed.
 */
function buildTransitionDefinitions(): StateTransition[] {
  const maxRetries = DEFAULT_MAX_RETRIES;

  const definitions: StateTransition[] = [
    // ── Initialization ──────────────────────────────────
    {
      from: "CREATED",
      to: "PLANNED",
      description: "Goal received, starting to decompose into a plan",
    },
    {
      from: "CREATED",
      to: "SCHEDULED",
      description: "Task queued in the scheduler for later execution",
    },

    // ── Scheduler path ──────────────────────────────────
    {
      from: "SCHEDULED",
      to: "PLANNED",
      description: "Dequeued from scheduler, beginning plan phase",
    },

    // ── Planning → DAG ──────────────────────────────────
    {
      from: "PLANNED",
      to: "DAG_READY",
      description: "Plan built, DAG constructed and ready for execution",
    },

    // ── Execution lifecycle ─────────────────────────────
    {
      from: "DAG_READY",
      to: "EXECUTING",
      description: "DAG resolved, beginning step execution",
    },
    {
      from: "EXECUTING",
      to: "STEP_RUNNING",
      description: "Starting execution of the current step",
    },
    {
      from: "EXECUTING",
      to: "COMPLETED",
      description: "All steps in the plan executed successfully",
    },
    {
      from: "EXECUTING",
      to: "FAILED",
      description: "Unrecoverable error during execution",
    },
    {
      from: "EXECUTING",
      to: "PAUSED",
      description: "Execution paused for human escalation or review",
    },

    // ── Step-level states ───────────────────────────────
    {
      from: "STEP_RUNNING",
      to: "REFLECTING",
      description: "Step completed, entering reflection phase",
    },
    {
      from: "STEP_RUNNING",
      to: "RETRYING",
      description: "Step failed, preparing to retry",
      guard: (ctx: StateTransitionContext): boolean =>
        (ctx.retryCount ?? 0) < maxRetries,
    },
    {
      from: "STEP_RUNNING",
      to: "TOOL_SANDBOXED",
      description: "Tool call initiated, entering sandbox",
    },
    {
      from: "STEP_RUNNING",
      to: "STEP_WAITING_DEPS",
      description: "Step blocked waiting for dependency completion",
    },

    // ── Dependency waiting ──────────────────────────────
    {
      from: "STEP_WAITING_DEPS",
      to: "STEP_RUNNING",
      description: "All dependencies satisfied, resuming step execution",
    },
    {
      from: "STEP_WAITING_DEPS",
      to: "STEP_PARALLEL_EXEC",
      description: "Parallel group ready, entering parallel execution",
    },

    // ── Parallel execution ──────────────────────────────
    {
      from: "STEP_PARALLEL_EXEC",
      to: "REFLECTING",
      description: "All parallel steps completed, entering reflection",
    },

    // ── Tool sandbox ───────────────────────────────────
    {
      from: "TOOL_SANDBOXED",
      to: "REFLECTING",
      description: "Tool execution completed successfully",
    },
    {
      from: "TOOL_SANDBOXED",
      to: "RETRYING",
      description: "Tool execution failed, preparing to retry",
      guard: (ctx: StateTransitionContext): boolean =>
        (ctx.retryCount ?? 0) < maxRetries,
    },

    // ── Reflection → next action ────────────────────────
    {
      from: "REFLECTING",
      to: "EXECUTING",
      description: "Reflection satisfactory, continuing to next step",
    },
    {
      from: "REFLECTING",
      to: "RETRYING",
      description: "Reflection indicates retry needed for current step",
    },
    {
      from: "REFLECTING",
      to: "REVISING_PLAN",
      description: "Reflection triggered plan revision (revise_plan action)",
    },

    // ── Retry loop ──────────────────────────────────────
    {
      from: "RETRYING",
      to: "STEP_RUNNING",
      description: "Retrying step execution with adjusted parameters",
    },

    // ── Plan revision ───────────────────────────────────
    {
      from: "REVISING_PLAN",
      to: "PLANNED",
      description: "Plan revised, re-entering planning phase",
    },
  ];

  // Add CANCELLED transitions from every non-terminal state
  for (const fromState of CANCELABLE_FROM_ALL) {
    definitions.push({
      from: fromState,
      to: "CANCELLED",
      description: `Session cancelled from ${fromState}`,
    });
  }

  return definitions;
}

// ════════════════════════════════════════════════════════════
// Helper — unique ID generator
// ════════════════════════════════════════════════════════════

let idCounter = 0;

/** Generate a compact unique ID for transition log entries. */
function generateTransitionId(): string {
  return `tx_${Date.now().toString(36)}_${(++idCounter).toString(36)}`;
}

// ════════════════════════════════════════════════════════════
// AgentStateMachine Class
// ════════════════════════════════════════════════════════════

/**
 * Formal state machine for an agent session.
 *
 * Manages the complete execution lifecycle from `CREATED` through
 * terminal states (`COMPLETED`, `FAILED`, `CANCELLED`). Every
 * state change is audit-logged with timestamps, reasons, and
 * durations for full observability.
 *
 * @example
 * ```ts
 * const sm = new AgentStateMachine("sess_abc123");
 * sm.transition("PLANNED", "Goal decomposed");
 * sm.transition("DAG_READY");
 * console.log(sm.getSnapshot());
 * ```
 */
export class AgentStateMachine {
  private state: ExecutionState;
  private sessionId: string;
  private history: StateTransitionLog[];
  private enteredAt: number;
  private transitionMap: Map<string, StateTransition[]>;

  /**
   * Create a new state machine for the given session.
   * @param sessionId - Unique identifier for the agent session
   */
  constructor(sessionId: string) {
    this.sessionId = sessionId;
    this.state = "CREATED";
    this.enteredAt = Date.now();
    this.history = [];
    this.transitionMap = this.buildTransitionMap();
  }

  /**
   * Build an indexed map of transitions keyed by source state
   * for O(1) lookup during validation.
   */
  private buildTransitionMap(): Map<string, StateTransition[]> {
    const map = new Map<string, StateTransition[]>();
    const definitions = buildTransitionDefinitions();

    for (const def of definitions) {
      const existing = map.get(def.from) ?? [];
      existing.push(def);
      map.set(def.from, existing);
    }

    return map;
  }

  /**
   * Returns the current execution state of the session.
   */
  getCurrentState(): ExecutionState {
    return this.state;
  }

  /**
   * Check whether a transition from the current state to the
   * target state is valid according to the defined transitions
   * and guards.
   *
   * @param to - The target state to check
   * @returns `true` if the transition is valid
   */
  canTransition(to: ExecutionState): boolean {
    const transitions = this.transitionMap.get(this.state);
    if (!transitions) return false;

    return transitions.some((t) => t.to === to);
  }

  /**
   * Attempt to transition to a new state.
   *
   * If the transition is valid, the internal state is updated
   * and a `StateTransitionLog` entry is appended to the history.
   *
   * @param to - The target state
   * @param reason - Optional human-readable reason for the transition
   * @param metadata - Optional metadata attached to the transition log
   * @returns `true` if the transition succeeded, `false` if rejected
   * @throws {Error} If transitioning from a terminal state
   */
  transition(
    to: ExecutionState,
    reason?: string,
    metadata?: Record<string, unknown>,
  ): boolean {
    // Terminal states cannot transition
    if (TERMINAL_STATES.has(this.state)) {
      throw new Error(
        `Cannot transition from terminal state "${this.state}". ` +
        `Use reset() to restart the machine.`,
      );
    }

    const transitions = this.transitionMap.get(this.state);
    if (!transitions) return false;

    const matched = transitions.find((t) => t.to === to);
    if (!matched) return false;

    // Evaluate guard if present — no guard means always allowed
    if (matched.guard) {
      const context: StateTransitionContext = {
        sessionId: this.sessionId,
        metadata,
      };
      if (!matched.guard(context)) {
        return false;
      }
    }

    // Record duration in current state
    const now = Date.now();
    const durationInStateMs = now - this.enteredAt;

    // Append audit log
    const logEntry: StateTransitionLog = {
      id: generateTransitionId(),
      sessionId: this.sessionId,
      from: this.state,
      to,
      timestamp: now,
      reason: reason ?? matched.description,
      metadata,
      durationInStateMs,
    };

    this.history.push(logEntry);

    // Advance state
    this.state = to;
    this.enteredAt = now;

    return true;
  }

  /**
   * Force a transition to any state, bypassing all guards and
   * validity checks. This is an **emergency override** for
   * exceptional situations (e.g., kill switches, external
   * recovery).
   *
   * The transition is still audit-logged.
   *
   * @param to - The target state (any value)
   * @param reason - Required reason explaining the emergency override
   */
  forceTransition(to: ExecutionState, reason: string): void {
    const now = Date.now();
    const durationInStateMs = now - this.enteredAt;

    const logEntry: StateTransitionLog = {
      id: generateTransitionId(),
      sessionId: this.sessionId,
      from: this.state,
      to,
      timestamp: now,
      reason: `[FORCE] ${reason}`,
      metadata: { forced: true },
      durationInStateMs,
    };

    this.history.push(logEntry);
    this.state = to;
    this.enteredAt = now;
  }

  /**
   * Returns a complete snapshot of the state machine's current
   * state, timing, and full transition history.
   */
  getSnapshot(): StateMachineSnapshot {
    return {
      currentState: this.state,
      enteredAt: this.enteredAt,
      timeInStateMs: Date.now() - this.enteredAt,
      totalTransitions: this.history.length,
      history: [...this.history],
      isTerminal: TERMINAL_STATES.has(this.state),
    };
  }

  /**
   * Returns the transition history, optionally limited to the
   * most recent entries.
   *
   * @param limit - Maximum number of entries to return (most recent first). Defaults to all.
   */
  getHistory(limit?: number): StateTransitionLog[] {
    if (limit === undefined) {
      return [...this.history];
    }

    const start = Math.max(0, this.history.length - limit);
    return this.history.slice(start);
  }

  /**
   * Returns the number of milliseconds the machine has been in
   * its current state.
   */
  getTimeInCurrentState(): number {
    return Date.now() - this.enteredAt;
  }

  /**
   * Returns `true` if the machine is in a terminal state
   * (`COMPLETED`, `FAILED`, or `CANCELLED`).
   */
  isTerminal(): boolean {
    return TERMINAL_STATES.has(this.state);
  }

  /**
   * Resets the state machine back to `CREATED`, clearing all
   * history and timers. The session ID is preserved.
   *
   * This is useful when reusing a machine for a new session
   * under the same ID.
   */
  reset(): void {
    this.state = "CREATED";
    this.enteredAt = Date.now();
    this.history = [];
    idCounter = 0;
  }
}

// ════════════════════════════════════════════════════════════
// Factory & Utility Exports
// ════════════════════════════════════════════════════════════

/**
 * Creates a new `AgentStateMachine` for the given session.
 * Convenience factory function.
 *
 * @param sessionId - Unique identifier for the agent session
 * @returns A new state machine instance
 */
export function createSessionStateMachine(
  sessionId: string,
): AgentStateMachine {
  return new AgentStateMachine(sessionId);
}

/**
 * Returns all valid target states that can be reached from the
 * given source state.
 *
 * @param from - The source state
 * @returns Array of valid target `ExecutionState` values
 */
export function getValidTransitions(from: ExecutionState): ExecutionState[] {
  const definitions = buildTransitionDefinitions();
  const targets = definitions
    .filter((d) => d.from === from)
    .map((d) => d.to);

  // Deduplicate while preserving order
  return [...new Set(targets)];
}

/**
 * Checks whether a specific transition between two states is valid.
 * This is a stateless check that does not evaluate guards (since
 * guard context is not available), but confirms the transition
 * is defined.
 *
 * @param from - The source state
 * @param to - The target state
 * @returns `true` if the transition is defined
 */
export function isTransitionValid(
  from: ExecutionState,
  to: ExecutionState,
): boolean {
  const definitions = buildTransitionDefinitions();
  return definitions.some((d) => d.from === from && d.to === to);
}
