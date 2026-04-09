// ============================================================
// Phoenix v10.2 — Policy Context
//
// The services bag that policies receive for evaluation.
//
// Key design: reuses PhaseServices facades — zero new
// dependencies. Policies use the same seams as phases.
//
// ContextFactory is intentionally excluded — policies don't
// build contexts, they evaluate state.
//
// Architecture:
//   PolicyContext = subset of PhaseServices
//   (only the facades policies need)
// ============================================================

import type { ExecutionState } from "../services";
import type { StepManager } from "../services";
import type { ExecutionLifecycle } from "../services";
import type { TelemetryWriter } from "../services";

/**
 * PolicyContext — the services bag injected into policies.
 *
 * A deliberately SMALLER surface than PhaseContext.
 * Policies don't need ContextFactory (they don't build contexts).
 * This enforces the principle: policies read + decide, engine enforces.
 *
 * All facades are the same instances used by phases — no
 * separate injection or configuration needed.
 */
export interface PolicyContext {
  /** Read/write execution record state access */
  readonly executionState: ExecutionState;

  /** Step data manipulation (add, update) */
  readonly stepManager: StepManager;

  /** Execution and step state transitions */
  readonly executionLifecycle: ExecutionLifecycle;

  /** Journaling and event emission */
  readonly telemetry: TelemetryWriter;
}
