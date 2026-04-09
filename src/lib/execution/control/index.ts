// ============================================================
// Phoenix v10.4–v10.6 — Control Plane Barrel
//
// Agent Control Plane:
//   ExecutionRegistry  → Observe (runtime index)
//   ExecutionController → Control (operator actions)
//   ExecutionScheduler → Schedule (timing authority)
//
// Design rule: Control uses Engine. Engine ignores Control.
// ============================================================

export { ExecutionRegistry } from "./ExecutionRegistry";
export type { ExecutionSummary, RegistryStats } from "./ExecutionRegistry";

export { ExecutionController } from "./ExecutionController";
export type { ControllerResult } from "./ExecutionController";

export { ExecutionScheduler, DEFAULT_SCHEDULER_CONFIG } from "./ExecutionScheduler";
export type {
  ExecutionSchedulerConfig,
  SchedulerStats,
  SchedulerTaskType,
} from "./ExecutionScheduler";
