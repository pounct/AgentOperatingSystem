// ============================================================
// Phoenix v8 Telemetry — Metrics Collector
//
// In-process metrics collection supporting three metric types:
//   - Counters: monotonically increasing values (e.g. requests total)
//   - Gauges: point-in-time values (e.g. active connections)
//   - Histograms: value distributions with percentile calculation
//
// Metrics are identified by name and optionally labeled for
// dimensional queries (e.g. model="gpt-4", provider="openai").
// ============================================================

import type { MetricType, MetricSummary } from "@/lib/platform/types";
import { runtimeLog } from "@/lib/runtime-supervisor";

/** Internal counter record */
interface CounterRecord {
  value: number;
  labels?: Record<string, string>;
  updatedAt: number;
}

/** Internal gauge record */
interface GaugeRecord {
  value: number;
  labels?: Record<string, string>;
  updatedAt: number;
}

/** Internal histogram record */
interface HistogramRecord {
  values: number[];
  labels?: Record<string, string>;
  updatedAt: number;
}

/**
 * Metrics Collector — in-process counters, gauges, and histograms.
 *
 * Provides a simple but powerful metrics API inspired by Prometheus/OpenTelemetry:
 *  - `incrementCounter()` — monotonically increasing counters
 *  - `setGauge()` — point-in-time values
 *  - `recordHistogram()` — value distributions with percentile summaries
 *
 * All metrics support optional string labels for dimensional queries.
 *
 * @example
 * ```ts
 * const metrics = new MetricsCollector();
 * metrics.incrementCounter("requests.total", 1, { method: "POST" });
 * metrics.setGauge("connections.active", 42);
 * metrics.recordHistogram("request.duration_ms", 150);
 * ```
 */
export class MetricsCollector {
  /** Counter metrics */
  private counters: Map<string, CounterRecord>;

  /** Gauge metrics */
  private gauges: Map<string, GaugeRecord>;

  /** Histogram metrics */
  private histograms: Map<string, HistogramRecord>;

  constructor() {
    this.counters = new Map();
    this.gauges = new Map();
    this.histograms = new Map();
  }

  // ── Recording ────────────────────────────────────────────

  /**
   * Increment a counter metric.
   *
   * Counters are monotonically increasing — use for totals like
   * "requests served" or "errors encountered".
   *
   * @param name - Metric name (e.g. "requests.total")
   * @param value - Amount to add (default 1)
   * @param labels - Optional dimensional labels
   */
  incrementCounter(
    name: string,
    value: number = 1,
    labels?: Record<string, string>
  ): void {
    const key = this.metricKey(name, labels);
    const existing = this.counters.get(key);

    if (existing) {
      existing.value += value;
      existing.updatedAt = Date.now();
    } else {
      this.counters.set(key, {
        value,
        labels,
        updatedAt: Date.now(),
      });
    }

    runtimeLog("debug", `Counter "${name}" += ${value}`, {
      component: "Metrics",
    });
  }

  /**
   * Set a gauge metric to a specific value.
   *
   * Gauges represent point-in-time values like "active connections"
   * or "memory usage MB". The value can go up or down.
   *
   * @param name - Metric name (e.g. "connections.active")
   * @param value - The gauge value
   * @param labels - Optional dimensional labels
   */
  setGauge(
    name: string,
    value: number,
    labels?: Record<string, string>
  ): void {
    const key = this.metricKey(name, labels);
    const existing = this.gauges.get(key);

    if (existing) {
      existing.value = value;
      existing.updatedAt = Date.now();
    } else {
      this.gauges.set(key, {
        value,
        labels,
        updatedAt: Date.now(),
      });
    }

    runtimeLog("debug", `Gauge "${name}" = ${value}`, {
      component: "Metrics",
    });
  }

  /**
   * Record a value in a histogram metric.
   *
   * Histograms collect individual values for distribution analysis.
   * Use for durations, sizes, or any value where you need percentiles.
   *
   * @param name - Metric name (e.g. "request.duration_ms")
   * @param value - The observed value
   * @param labels - Optional dimensional labels
   */
  recordHistogram(
    name: string,
    value: number,
    labels?: Record<string, string>
  ): void {
    const key = this.metricKey(name, labels);
    const existing = this.histograms.get(key);

    if (existing) {
      existing.values.push(value);
      existing.updatedAt = Date.now();
    } else {
      this.histograms.set(key, {
        values: [value],
        labels,
        updatedAt: Date.now(),
      });
    }

    runtimeLog("debug", `Histogram "${name}" recorded ${value}`, {
      component: "Metrics",
    });
  }

  // ── Queries ──────────────────────────────────────────────

  /**
   * Get the current value of a counter.
   *
   * @param name - Metric name
   * @returns Counter value, or 0 if not found
   */
  getCounter(name: string): number {
    return this.counters.get(name)?.value ?? 0;
  }

  /**
   * Get the current value of a gauge.
   *
   * @param name - Metric name
   * @returns Gauge value, or 0 if not found
   */
  getGauge(name: string): number {
    return this.gauges.get(name)?.value ?? 0;
  }

  /**
   * Get a statistical summary of a histogram.
   *
   * Computes: count, last, min, max, avg, p50, p95, p99.
   * Returns null if the histogram does not exist or has no values.
   *
   * Percentile calculation:
   *   - Sort values ascending
   *   - index = Math.floor(count * percentile)
   *   - Clamped to valid array bounds
   *
   * @param name - Metric name
   * @returns MetricSummary or null if not found/empty
   */
  getHistogramSummary(name: string): MetricSummary | null {
    const record = this.histograms.get(name);
    if (!record || record.values.length === 0) return null;

    const sorted = [...record.values].sort((a, b) => a - b);
    const count = sorted.length;
    const last = sorted[count - 1];
    const min = sorted[0];
    const max = sorted[count - 1];
    const sum = sorted.reduce((acc, v) => acc + v, 0);
    const avg = sum / count;

    // Percentile helper: index = floor(count * p), clamped to [0, count-1]
    const percentile = (p: number): number => {
      const idx = Math.min(Math.floor(count * p), count - 1);
      return sorted[idx];
    };

    return {
      name,
      type: "histogram" as MetricType,
      count,
      last,
      min,
      max,
      avg,
      p50: percentile(0.50),
      p95: percentile(0.95),
      p99: percentile(0.99),
      labels: record.labels,
    };
  }

  /**
   * Get a summary of all recorded metrics.
   *
   * Returns summaries for:
   *  - All counters (count = 1, last = value)
   *  - All gauges (count = 1, last = value)
   *  - All histograms (full percentile summary)
   *
   * @returns Array of MetricSummary objects
   */
  getAllMetrics(): MetricSummary[] {
    const summaries: MetricSummary[] = [];

    // Counters
    for (const [name, record] of this.counters) {
      summaries.push({
        name,
        type: "counter" as MetricType,
        count: 1,
        last: record.value,
        labels: record.labels,
      });
    }

    // Gauges
    for (const [name, record] of this.gauges) {
      summaries.push({
        name,
        type: "gauge" as MetricType,
        count: 1,
        last: record.value,
        labels: record.labels,
      });
    }

    // Histograms
    for (const [name] of this.histograms) {
      const summary = this.getHistogramSummary(name);
      if (summary) {
        summaries.push(summary);
      }
    }

    return summaries;
  }

  /**
   * Get the total number of unique metrics across all types.
   *
   * @returns Sum of counter + gauge + histogram counts
   */
  getMetricCount(): number {
    return this.counters.size + this.gauges.size + this.histograms.size;
  }

  // ── Helpers ──────────────────────────────────────────────

  /**
   * Generate a composite metric key from name and labels.
   *
   * Labels are sorted and concatenated to ensure consistent keys
   * regardless of insertion order.
   *
   * @param name - Base metric name
   * @param labels - Optional labels
   * @returns Composite key string
   */
  private metricKey(name: string, labels?: Record<string, string>): string {
    if (!labels || Object.keys(labels).length === 0) {
      return name;
    }
    const sortedLabels = Object.entries(labels)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => `${k}=${v}`)
      .join(",");
    return `${name}{${sortedLabels}}`;
  }

  /**
   * Clear all metrics.
   */
  clear(): void {
    this.counters.clear();
    this.gauges.clear();
    this.histograms.clear();
    runtimeLog("info", "Metrics cleared — all counters, gauges, and histograms removed", {
      component: "Metrics",
    });
  }
}
