// ============================================================
// Phoenix v8 Kernel — Service Lifecycle State Machine
//
// Manages per-service lifecycle transitions:
//   REGISTERED → INITIALIZING → READY → STARTING → RUNNING → STOPPING → STOPPED
//   Any → FAILED (emergency)
//
// All transitions are validated against a whitelist. Invalid
// transitions are rejected and logged.
// ============================================================

import type { ServiceState } from "@/lib/platform/types";
import { runtimeLog } from "@/lib/runtime-supervisor";

/** Result of a state transition attempt. */
export interface TransitionResult {
  /** Whether the transition was allowed */
  allowed: boolean;
  /** The state before the transition */
  from: ServiceState;
  /** The target state */
  to: ServiceState;
}

/**
 * Valid state transitions as a lookup table.
 *
 * Key = current state, Value = set of allowed next states.
 * FAILED is always allowed as an emergency target (handled separately).
 */
const VALID_TRANSITIONS: Map<ServiceState, Set<ServiceState>> = new Map([
  ["REGISTERED", new Set(["INITIALIZING", "FAILED"])],
  ["INITIALIZING", new Set(["READY", "FAILED"])],
  ["READY", new Set(["STARTING", "FAILED"])],
  ["STARTING", new Set(["RUNNING", "FAILED"])],
  ["RUNNING", new Set(["STOPPING", "FAILED"])],
  ["STOPPING", new Set(["STOPPED", "FAILED"])],
  // STOPPED and FAILED are terminal — no transitions out
  ["STOPPED", new Set()],
  ["FAILED", new Set()],
]);

/** All possible service states (for iteration). */
const ALL_STATES: ServiceState[] = [
  "REGISTERED",
  "INITIALIZING",
  "READY",
  "STARTING",
  "RUNNING",
  "STOPPING",
  "STOPPED",
  "FAILED",
];

/**
 * Service Lifecycle — per-service state machine.
 *
 * Tracks the current state of each service and validates transitions.
 * FAILED can be reached from any non-terminal state as an emergency.
 *
 * @example
 * ```ts
 * const lc = new ServiceLifecycle();
 * lc.register("scheduler", "REGISTERED");
 * lc.transition("scheduler", "INITIALIZING"); // { allowed: true, from: "REGISTERED", to: "INITIALIZING" }
 * ```
 */
export class ServiceLifecycle {
  /** Per-service current state. Service names are populated via `register()`. */
  private states: Map<string, ServiceState> = new Map();

  /** Per-service timestamps tracking when each state was entered. */
  private stateEnteredAt: Map<string, number> = new Map();

  /**
   * Register a service with its initial state.
   *
   * @param name - The service name
   * @param initialState - The starting state (typically "REGISTERED")
   * @throws {Error} If the service is already registered or the state is invalid
   */
  register(name: string, initialState: ServiceState): void {
    if (this.states.has(name)) {
      throw new Error(`Service "${name}" is already registered in the lifecycle`);
    }
    if (!ALL_STATES.includes(initialState)) {
      throw new Error(`Invalid initial state "${initialState}" for service "${name}"`);
    }
    this.states.set(name, initialState);
    this.stateEnteredAt.set(name, Date.now());
  }

  /**
   * Attempt a state transition for a service.
   *
   * Rules:
   *  - Transitions to FAILED are always allowed from any non-terminal state.
   *  - Otherwise, the transition must appear in VALID_TRANSITIONS.
   *  - Terminal states (STOPPED, FAILED) block all transitions.
   *
   * @param name - The service name
   * @param target - The desired target state
   * @returns Transition result indicating whether it was allowed
   */
  transition(name: string, target: ServiceState): TransitionResult {
    const current = this.states.get(name);

    if (!current) {
      runtimeLog("warn", `Transition rejected — service "${name}" not registered`, { component: "Kernel.Lifecycle" });
      return { allowed: false, from: "REGISTERED", to: target };
    }

    // FAILED is always reachable from non-terminal states (emergency)
    if (target === "FAILED" && current !== "STOPPED" && current !== "FAILED") {
      this.states.set(name, "FAILED");
      this.stateEnteredAt.set(name, Date.now());
      runtimeLog("error", `Service "${name}" entered FAILED state from ${current}`, { component: "Kernel.Lifecycle" });
      return { allowed: true, from: current, to: "FAILED" };
    }

    // Check normal transition rules
    const allowedTargets = VALID_TRANSITIONS.get(current);
    if (!allowedTargets || !allowedTargets.has(target)) {
      runtimeLog("warn", `Invalid transition for "${name}": ${current} → ${target}`, { component: "Kernel.Lifecycle" });
      return { allowed: false, from: current, to: target };
    }

    this.states.set(name, target);
    this.stateEnteredAt.set(name, Date.now());
    return { allowed: true, from: current, to: target };
  }

  /**
   * Force a state transition regardless of validity rules.
   *
   * Used internally for emergency recovery. Always logs with `[FORCE]` prefix.
   *
   * @param name - The service name
   * @param target - The forced target state
   */
  forceState(name: string, target: ServiceState): void {
    const current = this.states.get(name) ?? "REGISTERED";
    this.states.set(name, target);
    this.stateEnteredAt.set(name, Date.now());
    runtimeLog("warn", `[FORCE] Service "${name}" state: ${current} → ${target}`, { component: "Kernel.Lifecycle" });
  }

  /**
   * Get the current state of a service.
   *
   * @param name - The service name
   * @returns Current state, or "REGISTERED" if not found
   */
  getState(name: string): ServiceState {
    return this.states.get(name) ?? "REGISTERED";
  }

  /**
   * Get a copy of all service states.
   *
   * @returns Map of service name → current state
   */
  getAllStates(): Map<string, ServiceState> {
    return new Map(this.states);
  }

  /**
   * Check whether a service is currently running.
   *
   * @param name - The service name
   * @returns true if the service state is RUNNING
   */
  isRunning(name: string): boolean {
    return this.states.get(name) === "RUNNING";
  }

  /**
   * Check whether a service is in a ready-like state (READY or RUNNING).
   *
   * @param name - The service name
   * @returns true if the service is READY or RUNNING
   */
  isReady(name: string): boolean {
    const state = this.states.get(name);
    return state === "READY" || state === "RUNNING";
  }

  /**
   * Check whether a service has failed.
   *
   * @param name - The service name
   * @returns true if the service state is FAILED
   */
  isFailed(name: string): boolean {
    return this.states.get(name) === "FAILED";
  }

  /**
   * Get the timestamp when a service entered its current state.
   *
   * @param name - The service name
   * @returns Timestamp in ms, or 0 if not tracked
   */
  getStateEnteredAt(name: string): number {
    return this.stateEnteredAt.get(name) ?? 0;
  }

  /**
   * Remove all tracked service states.
   */
  clear(): void {
    this.states.clear();
    this.stateEnteredAt.clear();
  }
}
