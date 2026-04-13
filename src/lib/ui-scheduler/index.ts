/**
 * Phoenix UI Scheduler — Index
 *
 * Central exports for the UI scheduling system.
 *
 * Architecture:
 *   Page = Scheduler
 *   Components = Jobs
 *   dynamic() = Queue
 *   Admission = Backpressure gate
 *   Prefetch = Idle optimization
 */

export { UIScheduler, initUIScheduler, getUIScheduler } from "./scheduler";
export {
  SECTION_REGISTRY,
  getSectionDef,
  getTotalEstimatedSize,
  getSectionsByPriority,
} from "./registry";
export type { SectionDefinition } from "./registry";
export { sectionPreloadMap, getSectionPreload } from "./preload";
export {
  useSchedulerMetrics,
  useRegisterAllSections,
  useIdlePrefetch,
} from "./hooks";
export type {
  UISchedulerConfig,
  UISchedulerMetrics,
  UISchedulerEvent,
  ScheduledSection,
  SectionLoadState,
  UISchedulerPriority,
  AdmissionDecision,
} from "./types";
export { DEFAULT_UI_SCHEDULER_CONFIG, PRIORITY_WEIGHT } from "./types";
