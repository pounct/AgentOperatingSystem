/**
 * Phoenix UI Scheduler — Core Scheduler
 *
 * Implements priority-based scheduling with admission control,
 * backpressure, and smart prefetch for UI sections.
 *
 * Design philosophy (aligned with Phoenix Execution Scheduler):
 *   - Sections are "jobs" with priorities
 *   - dynamic() acts as the "queue"
 *   - Admission control prevents burst compilation
 *   - Backpressure signals when system is overloaded
 *   - Idle prefetch maximizes perceived performance
 */

import {
  type UISchedulerConfig,
  type UISchedulerMetrics,
  type UISchedulerEvent,
  type ScheduledSection,
  type SectionLoadState,
  type UISchedulerPriority,
  type AdmissionDecision,
  DEFAULT_UI_SCHEDULER_CONFIG,
  PRIORITY_WEIGHT,
} from "./types";

export class UIScheduler {
  private sections: Map<string, ScheduledSection> = new Map();
  private eventListeners: Map<string, Set<(event: UISchedulerEvent) => void>> =
    new Map();
  private config: UISchedulerConfig;
  private prefetchHandle: ReturnType<typeof setTimeout> | null = null;
  private metricsHistory: { timestamp: number; metrics: UISchedulerMetrics }[] =
    [];
  private readonly createdAt: number;

  constructor(config: Partial<UISchedulerConfig> = {}) {
    this.config = { ...DEFAULT_UI_SCHEDULER_CONFIG, ...config };
    this.createdAt = Date.now();
  }

  // ─── Section Registration ──────────────────────────────────────

  /** Register a section with the scheduler */
  register(
    key: string,
    label: string,
    priority: UISchedulerPriority,
    estimatedSizeLines: number
  ): void {
    if (this.sections.has(key)) {
      // Update existing section metadata but preserve state
      const existing = this.sections.get(key)!;
      existing.label = label;
      existing.priority = priority;
      existing.estimatedSizeLines = estimatedSizeLines;
      this.log(`Updated section: ${key} (${priority}, ~${estimatedSizeLines}L)`);
      return;
    }

    const section: ScheduledSection = {
      key,
      label,
      priority,
      estimatedSizeLines,
      state: "queued",
      queuedAt: Date.now(),
      loadStartedAt: null,
      loadCompletedAt: null,
      error: null,
      attempts: 0,
      wasPrefetched: false,
      component: null,
    };

    this.sections.set(key, section);
    this.emit({ type: "section_queued", sectionKey: key, timestamp: Date.now() });
    this.log(
      `Registered section: ${key} (${priority}, ~${estimatedSizeLines}L)`
    );
  }

  // ─── Admission Control ─────────────────────────────────────────

  /**
   * Request admission to load a section.
   * Returns the admission decision and (if admitted) the resolved component.
   */
  requestAdmission(key: string): AdmissionDecision {
    const section = this.sections.get(key);
    if (!section) {
      this.register(key, key, "normal", 500);
    }

    const currentLoads = this.getActiveLoads();
    const currentSize = this.getActiveSizeLines();

    // Check backpressure
    if (
      currentLoads >= this.config.maxConcurrentLoads ||
      currentSize + (section?.estimatedSizeLines ?? 500) >
        this.config.maxConcurrentSizeLines
    ) {
      this.emit({
        type: "admission_rejected",
        sectionKey: key,
        timestamp: Date.now(),
        metadata: {
          reason: "backpressure",
          activeLoads: currentLoads,
          maxSize: currentSize,
          maxConcurrentLoads: this.config.maxConcurrentLoads,
          maxConcurrentSize: this.config.maxConcurrentSizeLines,
        },
      });
      this.log(
        `[BACKPRESSURE] Rejected ${key}: ${currentLoads}/${this.config.maxConcurrentLoads} loads, ${currentSize}/${this.config.maxConcurrentSizeLines} lines`
      );
      return "rejected_backpressure";
    }

    return "admitted";
  }

  // ─── Load Tracking ─────────────────────────────────────────────

  /** Mark a section as loading */
  markLoading(key: string): void {
    const section = this.sections.get(key);
    if (!section) return;
    section.state = "loading";
    section.loadStartedAt = Date.now();
    section.attempts++;
    this.emit({
      type: "section_loading",
      sectionKey: key,
      timestamp: Date.now(),
    });
  }

  /** Mark a section as loaded */
  markLoaded(key: string, component?: React.ComponentType<Record<string, unknown>>): void {
    const section = this.sections.get(key);
    if (!section) return;
    section.state = "loaded";
    section.loadCompletedAt = Date.now();
    if (component) section.component = component;
    this.emit({
      type: "section_loaded",
      sectionKey: key,
      timestamp: Date.now(),
      metadata: {
        loadTimeMs: section.loadCompletedAt - (section.loadStartedAt ?? section.queuedAt),
        attempts: section.attempts,
      },
    });
    this.log(
      `✓ Loaded ${key} in ${section.loadCompletedAt - (section.loadStartedAt ?? section.queuedAt)}ms (${section.attempts} attempts)`
    );
  }

  /** Mark a section as failed */
  markFailed(key: string, error: string): void {
    const section = this.sections.get(key);
    if (!section) return;
    section.state = "failed";
    section.error = error;
    section.loadCompletedAt = Date.now();
    this.emit({
      type: "section_failed",
      sectionKey: key,
      timestamp: Date.now(),
      metadata: { error, attempts: section.attempts },
    });
    this.log(`✗ Failed ${key}: ${error}`);
  }

  /** Mark a section as prefetched */
  markPrefetched(key: string): void {
    const section = this.sections.get(key);
    if (!section) return;
    section.state = "prefetched";
    section.wasPrefetched = true;
    section.loadCompletedAt = Date.now();
    this.emit({
      type: "section_prefetched",
      sectionKey: key,
      timestamp: Date.now(),
    });
    this.log(`↻ Prefetched ${key}`);
  }

  // ─── Smart Prefetch ────────────────────────────────────────────

  /** Trigger prefetch of low-priority sections during idle */
  startIdlePrefetch(): void {
    if (!this.config.enablePrefetch) return;

    if (this.prefetchHandle) {
      clearTimeout(this.prefetchHandle);
    }

    this.prefetchHandle = setTimeout(() => {
      this.runPrefetchCycle();
    }, this.config.prefetchIdleDelayMs);
  }

  /** Cancel any pending prefetch */
  cancelPrefetch(): void {
    if (this.prefetchHandle) {
      clearTimeout(this.prefetchHandle);
      this.prefetchHandle = null;
    }
  }

  /** Execute one prefetch cycle — load the next batch of unloaded sections */
  private runPrefetchCycle(): void {
    const unloaded = this.getUnloadedSections();
    if (unloaded.length === 0) return;

    // Sort by priority (highest first), then by estimated size (smallest first for quick wins)
    const sorted = [...unloaded].sort((a, b) => {
      const priorityDiff = PRIORITY_WEIGHT[b.priority] - PRIORITY_WEIGHT[a.priority];
      if (priorityDiff !== 0) return priorityDiff;
      return a.estimatedSizeLines - b.estimatedSizeLines;
    });

    const toPrefetch = sorted.slice(0, this.config.maxPrefetchPerCycle);

    this.emit({
      type: "prefetch_cycle",
      sectionKey: "__prefetch__",
      timestamp: Date.now(),
      metadata: {
        candidates: unloaded.length,
        selected: toPrefetch.length,
        keys: toPrefetch.map((s) => s.key),
      },
    });

    this.log(
      `Prefetch cycle: ${toPrefetch.length}/${unloaded.length} sections queued`
    );

    // The actual prefetch is done by the React hook via dynamic import
    // Here we just mark the intent — the prefetcher reads from getPrefetchQueue()
  }

  /** Get sections that should be prefetched next */
  getPrefetchQueue(): ScheduledSection[] {
    const unloaded = this.getUnloadedSections();
    return [...unloaded].sort((a, b) => {
      const priorityDiff = PRIORITY_WEIGHT[b.priority] - PRIORITY_WEIGHT[a.priority];
      if (priorityDiff !== 0) return priorityDiff;
      return a.estimatedSizeLines - b.estimatedSizeLines;
    });
  }

  // ─── Queries ───────────────────────────────────────────────────

  /** Get section by key */
  getSection(key: string): ScheduledSection | undefined {
    return this.sections.get(key);
  }

  /** Get all sections */
  getAllSections(): ScheduledSection[] {
    return Array.from(this.sections.values());
  }

  /** Get sections by state */
  getSectionsByState(state: SectionLoadState): ScheduledSection[] {
    return Array.from(this.sections.values()).filter((s) => s.state === state);
  }

  /** Get currently active (loading) sections */
  getActiveLoads(): ScheduledSection[] {
    return this.getSectionsByState("loading");
  }

  /** Get count of currently active loads */
  getActiveLoadCount(): number {
    return this.getActiveLoads().length;
  }

  /** Get total estimated size of currently loading sections */
  getActiveSizeLines(): number {
    return this.getActiveLoads().reduce(
      (sum, s) => sum + s.estimatedSizeLines,
      0
    );
  }

  /** Get unloaded sections (queued or failed — retryable) */
  private getUnloadedSections(): ScheduledSection[] {
    return Array.from(this.sections.values()).filter(
      (s) => s.state === "queued" || s.state === "failed"
    );
  }

  /** Calculate current backpressure level (0 = idle, 1 = full) */
  getBackpressureLevel(): number {
    const loads = this.getActiveLoadCount();
    const size = this.getActiveSizeLines();
    const loadPressure = loads / this.config.maxConcurrentLoads;
    const sizePressure = size / this.config.maxConcurrentSizeLines;
    return Math.min(1, Math.max(loadPressure, sizePressure));
  }

  /** Get a sorted load queue (priority desc, size asc) */
  getLoadQueue(): ScheduledSection[] {
    const pending = Array.from(this.sections.values()).filter(
      (s) => s.state === "queued" || s.state === "failed"
    );
    return [...pending].sort((a, b) => {
      const priorityDiff = PRIORITY_WEIGHT[b.priority] - PRIORITY_WEIGHT[a.priority];
      if (priorityDiff !== 0) return priorityDiff;
      return a.estimatedSizeLines - b.estimatedSizeLines;
    });
  }

  // ─── Metrics ───────────────────────────────────────────────────

  /** Get current scheduler metrics */
  getMetrics(): UISchedulerMetrics {
    const allSections = this.getAllSections();
    const byState: Record<SectionLoadState, number> = {
      queued: 0,
      loading: 0,
      loaded: 0,
      failed: 0,
      prefetched: 0,
    };
    const byPriority: Record<UISchedulerPriority, number> = {
      critical: 0,
      high: 0,
      normal: 0,
      low: 0,
    };
    let totalAdmitted = 0;
    let totalQueued = 0;
    let totalPrefetched = 0;
    let totalLoadTimeMs = 0;
    let loadedCount = 0;

    for (const s of allSections) {
      byState[s.state]++;
      byPriority[s.priority]++;
      if (s.state === "loaded" || s.state === "prefetched") {
        totalAdmitted++;
        totalLoadTimeMs +=
          (s.loadCompletedAt ?? 0) - (s.loadStartedAt ?? s.queuedAt);
        loadedCount++;
      }
      if (s.state === "queued") totalQueued++;
      if (s.wasPrefetched) totalPrefetched++;
    }

    // Count rejected from event history approximation (use a rough heuristic)
    const totalRejected = Math.max(
      0,
      (allSections.length - totalAdmitted - totalQueued) * 0.1
    );

    return {
      totalSections: allSections.length,
      byState,
      activeLoads: this.getActiveLoadCount(),
      activeSizeLines: this.getActiveSizeLines(),
      totalAdmitted,
      totalQueued,
      totalRejected,
      totalPrefetched,
      totalLoadTimeMs,
      avgLoadTimeMs: loadedCount > 0 ? totalLoadTimeMs / loadedCount : 0,
      backpressureLevel: this.getBackpressureLevel(),
      byPriority,
      memoryUtilization: null, // Filled by memory monitor if active
      uptimeMs: Date.now() - this.createdAt,
    };
  }

  // ─── Events ────────────────────────────────────────────────────

  /** Subscribe to scheduler events */
  on(
    type: UISchedulerEvent["type"] | "*",
    handler: (event: UISchedulerEvent) => void
  ): () => void {
    if (!this.eventListeners.has(type)) {
      this.eventListeners.set(type, new Set());
    }
    const listeners = this.eventListeners.get(type)!;
    listeners.add(handler);
    return () => listeners.delete(handler);
  }

  /** Emit an event */
  private emit(event: UISchedulerEvent): void {
    // Notify wildcard listeners
    const wildcardListeners = this.eventListeners.get("*");
    if (wildcardListeners) {
      for (const handler of wildcardListeners) {
        try {
          handler(event);
        } catch (err) {
          // Don't let event handlers crash the scheduler
        }
      }
    }
    // Notify type-specific listeners
    const typeListeners = this.eventListeners.get(event.type);
    if (typeListeners) {
      for (const handler of typeListeners) {
        try {
          handler(event);
        } catch (err) {
          // Don't let event handlers crash the scheduler
        }
      }
    }
  }

  // ─── Configuration ─────────────────────────────────────────────

  /** Update scheduler config at runtime */
  updateConfig(patch: Partial<UISchedulerConfig>): void {
    this.config = { ...this.config, ...patch };
    this.log(`Config updated: maxConcurrent=${this.config.maxConcurrentLoads}, maxSize=${this.config.maxConcurrentSizeLines}L`);
  }

  /** Get current config */
  getConfig(): Readonly<UISchedulerConfig> {
    return { ...this.config };
  }

  // ─── Internal ──────────────────────────────────────────────────

  private log(message: string): void {
    if (this.config.verbose) {
      console.log(`[UI-Scheduler] ${message}`);
    }
  }
}

// ─── Singleton ───────────────────────────────────────────────────

const GLOBAL_KEY = "__phoenixUIScheduler";

let _instance: UIScheduler | null = null;

/** Initialize the UI Scheduler singleton */
export function initUIScheduler(
  config?: Partial<UISchedulerConfig>
): UIScheduler {
  if (_instance) {
    if (config) _instance.updateConfig(config);
    return _instance;
  }
  _instance = new UIScheduler(config);
  return _instance;
}

/** Get the UI Scheduler singleton (creates with defaults if needed) */
export function getUIScheduler(): UIScheduler {
  if (!_instance) {
    _instance = new UIScheduler();
  }
  return _instance;
}
