// ============================================================
// Phoenix v9.5 — Engine Bridge
//
// Shared infrastructure functions used by both the
// ExecutionEngine and ExecutionModules. Extracted from
// engine.ts to enable modular architecture without
// circular imports.
//
// Contains:
//   - Telemetry bridge (lazy-loaded event emission)
//   - Safety layer bridge (budget, monitor, journal)
//   - Utility functions (beat, stopBeat, journal, consume*)
//
// All calls are fire-and-forget — failures never disrupt
// execution flow. This is runtime infrastructure.
// ============================================================

import type {
  PlatformEvent,
  PlatformEventType,
  ExecutionContext,
} from "@/lib/platform/types";
import { runtimeLog } from "@/lib/runtime-supervisor";
import type { JournalEntryType } from "./executionJournal";

// ── Telemetry Bridge ────────────────────────────────────────
// Lazy-loaded, cached reference to the telemetry event bus.
// Uses dynamic import so the engine works even when telemetry
// has not been initialized yet.

type TelemetryEmitFn = (event: PlatformEvent) => void;

let _telemetryEmit: TelemetryEmitFn | null = null;
let _telemetryAttempted = false;

/**
 * Attempt to load the telemetry emit function (once).
 * Subsequent calls return the cached result immediately.
 */
export async function loadTelemetry(): Promise<TelemetryEmitFn | null> {
  if (_telemetryAttempted) return _telemetryEmit;
  _telemetryAttempted = true;

  try {
    const mod = await import("@/lib/telemetry");
    if (mod && typeof mod.emitEvent === "function") {
      _telemetryEmit = mod.emitEvent as TelemetryEmitFn;
    }
  } catch {
    runtimeLog("debug", "Telemetry module not available — events will be skipped", {
      component: "EngineBridge",
    });
  }

  return _telemetryEmit;
}

/**
 * Emit a telemetry event if the telemetry bus is available.
 * Failures are silently caught to never disrupt execution flow.
 */
export async function emitEvent(
  type: PlatformEventType,
  context: ExecutionContext,
  data?: Record<string, unknown>,
  durationMs?: number
): Promise<void> {
  const emit = await loadTelemetry();
  if (!emit) return;

  try {
    const event: PlatformEvent = {
      id: crypto.randomUUID(),
      type,
      timestamp: Date.now(),
      context,
      data,
      durationMs,
    };
    emit(event);
  } catch {
    // Ignore emission errors — telemetry is best-effort
  }
}

// ── Safety Layer Bridge ─────────────────────────────────────
// Lazy-loaded references to v8.5 modules.
// All calls are fire-and-forget — failures never disrupt execution.

let _budgetModule: typeof import("./executionBudget") | null = null;
let _monitorModule: typeof import("./executionMonitor") | null = null;
let _journalModule: typeof import("./executionJournal") | null = null;
let _safetyAttempted = false;

export async function loadSafetyLayer(): Promise<void> {
  if (_safetyAttempted) return;
  _safetyAttempted = true;
  try {
    const [budget, monitor, journal] = await Promise.all([
      import("./executionBudget"),
      import("./executionMonitor"),
      import("./executionJournal"),
    ]);
    _budgetModule = budget;
    _monitorModule = monitor;
    _journalModule = journal;
  } catch {
    runtimeLog("debug", "Safety layer not available — budget/monitor/journal disabled", {
      component: "EngineBridge",
    });
  }
}

/** Fire-and-forget: update heartbeat for an execution */
export function beat(executionId: string): void {
  void loadSafetyLayer().then(() => {
    _monitorModule?.getExecutionMonitor()?.updateHeartbeat(executionId);
  });
}

/** Fire-and-forget: remove heartbeat for a terminal execution */
export function stopBeat(executionId: string): void {
  void loadSafetyLayer().then(() => {
    _monitorModule?.getExecutionMonitor()?.removeHeartbeat(executionId);
  });
}

/** Fire-and-forget: append a journal entry */
export function journal(
  executionId: string,
  type: JournalEntryType,
  data?: Record<string, unknown>,
  stepId?: string
): void {
  void loadSafetyLayer().then(() => {
    _journalModule?.getExecutionJournal()?.append(executionId, type, data, stepId);
  });
}

/** Fire-and-forget: consume tokens from budget, returns false if exhausted */
export async function consumeBudgetTokens(
  executionId: string,
  input: number,
  output: number
): Promise<boolean> {
  await loadSafetyLayer();
  const budget = _budgetModule?.getExecutionBudget();
  if (!budget) return true;
  const result = budget.consumeTokens(executionId, input, output);
  if (!result.success) {
    runtimeLog("error", `Budget exhausted: ${result.exhaustedBy} (execution: ${executionId.slice(0, 8)})`, {
      component: "EngineBridge",
    });
    journal(executionId, "budget.exhausted", { exhaustedBy: result.exhaustedBy, budget: result.budget });
  }
  return result.success;
}

/** Fire-and-forget: consume steps from budget */
export async function consumeBudgetSteps(
  executionId: string,
  count: number = 1
): Promise<boolean> {
  await loadSafetyLayer();
  const budget = _budgetModule?.getExecutionBudget();
  if (!budget) return true;
  const result = budget.consumeSteps(executionId, count);
  return result.success;
}
