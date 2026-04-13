/**
 * Phoenix UI Scheduler — Types
 *
 * Formal scheduling system for UI section loading.
 * Aligns UI rendering with Phoenix runtime scheduler philosophy:
 *   Page = Scheduler, Components = Jobs, dynamic() = Queue
 */

/** Priority levels matching Phoenix execution priorities */
export type UISchedulerPriority = "critical" | "high" | "normal" | "low";

/** Priority weight map (higher = loaded first) */
export const PRIORITY_WEIGHT: Record<UISchedulerPriority, number> = {
  critical: 40,
  high: 30,
  normal: 20,
  low: 10,
};

/** Load state of a scheduled section */
export type SectionLoadState =
  | "queued"
  | "loading"
  | "loaded"
  | "failed"
  | "prefetched";

/** A registered section in the scheduler */
export interface ScheduledSection {
  /** Unique section key matching NavSection */
  key: string;
  /** Display name */
  label: string;
  /** Scheduler priority */
  priority: UISchedulerPriority;
  /** Estimated module size in lines (for budget calculation) */
  estimatedSizeLines: number;
  /** Current load state */
  state: SectionLoadState;
  /** Time the section was queued */
  queuedAt: number;
  /** Time loading started */
  loadStartedAt: number | null;
  /** Time loading completed */
  loadCompletedAt: number | null;
  /** Error if loading failed */
  error: string | null;
  /** Number of load attempts */
  attempts: number;
  /** Whether this section was prefetched during idle */
  wasPrefetched: boolean;
  /** Component module reference (set when loaded) */
  component: React.ComponentType<Record<string, unknown>> | null;
}

/** Scheduler configuration */
export interface UISchedulerConfig {
  /** Max concurrent section loads (admission control) */
  maxConcurrentLoads: number;
  /** Max total lines that can be compiled simultaneously */
  maxConcurrentSizeLines: number;
  /** Whether to enable smart prefetch during idle */
  enablePrefetch: boolean;
  /** Delay (ms) before prefetching after idle */
  prefetchIdleDelayMs: number;
  /** Max prefetch per idle cycle */
  maxPrefetchPerCycle: number;
  /** Whether to log scheduling decisions */
  verbose: boolean;
}

/** Default configuration */
export const DEFAULT_UI_SCHEDULER_CONFIG: UISchedulerConfig = {
  maxConcurrentLoads: 3,
  maxConcurrentSizeLines: 4000,
  enablePrefetch: true,
  prefetchIdleDelayMs: 2000,
  maxPrefetchPerCycle: 2,
  verbose: false,
};

/** Admission decision */
export type AdmissionDecision = "admitted" | "queued" | "rejected_backpressure";

/** Scheduler metrics snapshot */
export interface UISchedulerMetrics {
  /** Total registered sections */
  totalSections: number;
  /** Sections by state */
  byState: Record<SectionLoadState, number>;
  /** Currently loading count */
  activeLoads: number;
  /** Currently loading total estimated size */
  activeSizeLines: number;
  /** Admission decisions: admitted / queued / rejected */
  totalAdmitted: number;
  totalQueued: number;
  totalRejected: number;
  /** Prefetch stats */
  totalPrefetched: number;
  /** Total load time across all completed loads (ms) */
  totalLoadTimeMs: number;
  /** Average load time (ms) */
  avgLoadTimeMs: number;
  /** Current backpressure level (0-1, 1 = fully loaded) */
  backpressureLevel: number;
  /** Sections by priority breakdown */
  byPriority: Record<UISchedulerPriority, number>;
  /** Memory budget utilization (if monitoring is active) */
  memoryUtilization: number | null;
  /** Scheduler uptime (ms) */
  uptimeMs: number;
}

/** Event emitted by the scheduler */
export interface UISchedulerEvent {
  type:
    | "section_queued"
    | "section_loading"
    | "section_loaded"
    | "section_failed"
    | "section_prefetched"
    | "admission_rejected"
    | "prefetch_cycle"
    | "backpressure_change";
  sectionKey: string;
  timestamp: number;
  metadata?: Record<string, unknown>;
}
