// ============================================================
// Phoenix v8 Telemetry — Module Entry Point
//
// Singleton initialization and re-exports for the telemetry subsystem.
//
// Initialization order:
//   1. PlatformEventBus — pub/sub event layer
//   2. ExecutionTracer — span-based execution tracing
//   3. MetricsCollector — counters, gauges, histograms
//   4. TraceStore — ring buffer for completed traces
//
// All subsystems are lazily initialized on first access via
// globalThis singleton pattern (survives HMR in development).
// ============================================================

import type { TelemetryStatus, PlatformEventType, PlatformEvent } from "@/lib/platform/types";
import { runtimeLog } from "@/lib/runtime-supervisor";
import { PlatformEventBus } from "./eventBus";
import { ExecutionTracer } from "./tracer";
import { MetricsCollector } from "./metrics";
import { TraceStore } from "./store";

// ── Singleton Keys ─────────────────────────────────────────

const EVENT_BUS_KEY = "__phoenixEventBus";
const TRACER_KEY = "__phoenixTracer";
const METRICS_KEY = "__phoenixMetrics";
const TRACE_STORE_KEY = "__phoenixTraceStore";
const TELEMETRY_INIT_KEY = "__phoenixTelemetryInit";

// ── Singleton Accessors ────────────────────────────────────

/**
 * Get or create the PlatformEventBus singleton.
 */
export function getEventBus(): PlatformEventBus {
  const g = globalThis as Record<string, unknown>;
  if (!g[EVENT_BUS_KEY]) {
    g[EVENT_BUS_KEY] = new PlatformEventBus();
  }
  return g[EVENT_BUS_KEY] as PlatformEventBus;
}

/**
 * Get or create the ExecutionTracer singleton.
 */
export function getTracer(): ExecutionTracer {
  const g = globalThis as Record<string, unknown>;
  if (!g[TRACER_KEY]) {
    g[TRACER_KEY] = new ExecutionTracer(getEventBus());
  }
  return g[TRACER_KEY] as ExecutionTracer;
}

/**
 * Get or create the MetricsCollector singleton.
 */
export function getMetrics(): MetricsCollector {
  const g = globalThis as Record<string, unknown>;
  if (!g[METRICS_KEY]) {
    g[METRICS_KEY] = new MetricsCollector();
  }
  return g[METRICS_KEY] as MetricsCollector;
}

/**
 * Get or create the TraceStore singleton.
 */
export function getTraceStore(): TraceStore {
  const g = globalThis as Record<string, unknown>;
  if (!g[TRACE_STORE_KEY]) {
    g[TRACE_STORE_KEY] = new TraceStore();
  }
  return g[TRACE_STORE_KEY] as TraceStore;
}

// ── Initialization ─────────────────────────────────────────

/**
 * Initialize the Phoenix v8 Telemetry subsystem.
 *
 * Creates all singleton instances, wires the tracer to the event bus,
 * and logs initialization status. Safe to call multiple times (idempotent).
 */
export function initTelemetry(): void {
  const g = globalThis as Record<string, unknown>;
  if (g[TELEMETRY_INIT_KEY]) return;

  // Create all subsystems (order matters: event bus before tracer)
  const eventBus = getEventBus();
  const tracer = getTracer();
  const metrics = getMetrics();
  const store = getTraceStore();

  // Wire tracer to event bus
  tracer.setEventBus(eventBus);

  g[TELEMETRY_INIT_KEY] = true;

  runtimeLog("info", "Phoenix v8 Telemetry initialized", {
    component: "Telemetry",
  });
}

// ── Status ─────────────────────────────────────────────────

/**
 * Get the current telemetry subsystem status.
 *
 * Aggregates stats from all four subsystems into a single snapshot.
 *
 * @returns TelemetryStatus with event/span/trace/metric counts
 */
export function getTelemetryStatus(): TelemetryStatus {
  const eventBus = getEventBus();
  const tracer = getTracer();
  const metrics = getMetrics();
  const store = getTraceStore();

  const tracerStats = tracer.getStats();
  const recentExecutions = tracer.getRecentExecutions(100);

  // Count event types from recent history
  const recentEvents = eventBus.getHistory({ limit: 200 });
  const eventTypeCounts = new Map<PlatformEventType, number>();
  for (const event of recentEvents) {
    eventTypeCounts.set(event.type, (eventTypeCounts.get(event.type) ?? 0) + 1);
  }
  const recentEventTypes = Array.from(eventTypeCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([type, count]) => ({ type, count }));

  // Identify slow operations from completed traces
  const slowOps: Array<{ name: string; avgDurationMs: number; count: number }> = [];
  const spanDurations = new Map<string, { totalMs: number; count: number }>();
  for (const trace of recentExecutions) {
    for (const span of trace.spans) {
      if (span.durationMs !== undefined) {
        const key = span.type;
        const existing = spanDurations.get(key);
        if (existing) {
          existing.totalMs += span.durationMs;
          existing.count++;
        } else {
          spanDurations.set(key, { totalMs: span.durationMs, count: 1 });
        }
      }
    }
  }
  for (const [name, data] of spanDurations) {
    slowOps.push({
      name,
      avgDurationMs: Math.round(data.totalMs / data.count),
      count: data.count,
    });
  }
  slowOps.sort((a, b) => b.avgDurationMs - a.avgDurationMs);

  // Telemetry uptime (approximate — from first singleton creation)
  // We track this as time since init or module load
  const startTime = (globalThis as Record<string, unknown>)[TELEMETRY_INIT_KEY]
    ? Date.now()
    : Date.now();
  const uptimeSeconds = 0; // Will be set externally if needed

  void startTime; // Used for uptime calculation

  return {
    totalEvents: eventBus.getHistoryCount(),
    totalSpans: tracerStats.totalSpans,
    activeSpans: tracerStats.activeSpans,
    completedTraces: tracerStats.completedTraces,
    metricsCount: metrics.getMetricCount(),
    recentEventTypes,
    topSlowOperations: slowOps.slice(0, 5),
    uptimeSeconds,
  };
}

// ── emitEvent — Primary API for external modules ──────────

/**
 * Emit a platform event through the event bus (non-blocking).
 *
 * This is the primary API for external modules (e.g. the Execution Engine)
 * to emit events without directly importing the event bus singleton.
 *
 * Handler dispatch is deferred via `queueMicrotask()` so the caller
 * is never blocked. See {@link PlatformEventBus.emit} for details.
 *
 * @param event - The complete PlatformEvent to emit
 */
export function emitEvent(event: PlatformEvent): void {
  const bus = getEventBus();
  bus.emit(event);
}

// ── Re-exports ─────────────────────────────────────────────

export { PlatformEventBus } from "./eventBus";
export { ExecutionTracer } from "./tracer";
export { MetricsCollector } from "./metrics";
export { TraceStore } from "./store";

export type { EventHandler, HistoryQueryOptions } from "./eventBus";
export type { TraceQueryOptions } from "./store";
