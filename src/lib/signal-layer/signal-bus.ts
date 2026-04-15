/**
 * Phoenix Signal Layer — Signal Bus
 *
 * Central signal hub for the entire platform.
 * All observable events (semantic, health, policy, infrastructure)
 * flow through this single point of control.
 *
 * Features:
 *  1. TTL-based deduplication — re-log after configurable cooldown
 *  2. Health score correlation — every signal tagged with system health
 *  3. Progressive escalation — warnings auto-escalate if persistent
 *  4. Ring buffer history — bounded event stream for dashboard consumption
 *  5. Resolution tracking — signals can be marked as resolved
 *
 * v1.0
 */

import type {
  SystemEvent,
  SignalBusConfig,
  SignalBusSnapshot,
  SignalSeverity,
  SignalEmitOptions,
  SignalCategory,
  DedupEntry,
} from "./types";
import { DEFAULT_SIGNAL_BUS_CONFIG, SEVERITY_RANK } from "./types";

// ─── Event ID Generator ────────────────────────────────────────

function generateEventId(): string {
  const ts = Date.now().toString(36);
  const rand = Math.random().toString(36).slice(2, 7);
  return `sig_${ts}_${rand}`;
}

// ─── Dedup Key ─────────────────────────────────────────────────

function dedupKey(source: string, rule: string): string {
  return `${source}/${rule}`;
}

// ─── Category Inference ────────────────────────────────────────

function inferCategory(source: string): SignalCategory {
  const s = source.toLowerCase();
  if (s.includes("health") || s.includes("provider")) return "health";
  if (s.includes("circuit") || s.includes("recovery")) return "recovery";
  if (s.includes("policy") || s.includes("adaptive")) return "policy";
  if (s.includes("execution") || s.includes("agent")) return "execution";
  if (s.includes("kernel") || s.includes("scheduler") || s.includes("supervisor")) return "infrastructure";
  return "semantic";
}

// ─── Console Output ────────────────────────────────────────────

const CONSOLE_PREFIX: Record<SignalSeverity, string> = {
  operational: "[SIGNAL:OP]",
  warn: "[SIGNAL:WARN]",
  error: "[SIGNAL:ERROR]",
  critical: "[SIGNAL:CRITICAL]",
};

function outputToConsole(event: SystemEvent): void {
  const prefix = CONSOLE_PREFIX[event.severity];
  const durationStr = event.activeDurationMs > 0
    ? ` (active: ${formatDuration(event.activeDurationMs)})`
    : "";
  const suppressedStr = event.suppressedCount > 0
    ? ` [+${event.suppressedCount} suppressed]`
    : "";
  const healthStr = ` [health:${event.healthScore}]`;
  const fullMsg = `${prefix} ${event.source}/${event.rule}${durationStr}${suppressedStr}${healthStr} ${event.message}`;

  switch (event.severity) {
    case "operational":
      console.info(fullMsg);
      break;
    case "warn":
      console.warn(fullMsg);
      break;
    case "error":
    case "critical":
      console.error(fullMsg);
      break;
  }
}

// ─── Duration Formatter ────────────────────────────────────────

function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  if (ms < 3_600_000) return `${Math.floor(ms / 60_000)}m ${Math.floor((ms % 60_000) / 1000)}s`;
  return `${Math.floor(ms / 3_600_000)}h ${Math.floor((ms % 3_600_000) / 60_000)}m`;
}

// ─── Signal Bus Class ──────────────────────────────────────────

export class SignalBus {
  private config: SignalBusConfig;
  private buffer: SystemEvent[] = [];
  private dedupCache: Map<string, DedupEntry> = new Map();
  private totalEmitted = 0;
  private totalSuppressed = 0;
  private lastHealthScore = 100;

  constructor(config?: Partial<SignalBusConfig>) {
    this.config = { ...DEFAULT_SIGNAL_BUS_CONFIG, ...config };
  }

  // ── Public API ───────────────────────────────────────────────

  /**
   * Emit a signal through the unified signal layer.
   *
   * This is the single entry point for all system signals.
   * Handles deduplication, escalation, and buffering.
   */
  emit(
    source: string,
    rule: string,
    message: string,
    options?: SignalEmitOptions
  ): SystemEvent {
    const now = Date.now();
    const key = dedupKey(source, rule);
    const baseSeverity = options?.severity ?? this.inferBaseSeverity(rule);
    const category = options?.category ?? inferCategory(source);
    const healthScore = options?.healthScore ?? this.lastHealthScore;
    const isResolution = options?.isResolution ?? false;

    // Handle resolution — remove from dedup cache, emit resolution event
    if (isResolution) {
      this.dedupCache.delete(key);
      const event: SystemEvent = {
        id: generateEventId(),
        timestamp: now,
        category,
        source,
        rule,
        message,
        severity: "operational",
        baseSeverity: "operational",
        healthScore,
        suppressedCount: 0,
        activeDurationMs: 0,
        isResolution: true,
        context: options?.context,
      };
      this.pushToBuffer(event);
      this.totalEmitted++;
      if (this.config.consoleOutput) outputToConsole(event);
      return event;
    }

    // ── Deduplication with TTL ──────────────────────────────────
    const entry = this.dedupCache.get(key);

    if (entry && !entry.resolved) {
      const timeSinceLastLog = now - entry.lastLoggedAt;
      entry.occurrenceCount++;

      // Still within TTL — suppress
      if (timeSinceLastLog < this.config.dedupTtlMs) {
        this.totalSuppressed++;
        return null as unknown as SystemEvent; // suppressed
      }

      // TTL expired — re-emit with escalation check
      const escalated = this.computeEscalation(key, entry, now);
      const activeDuration = now - entry.firstSeenAt;

      entry.lastLoggedAt = now;
      entry.currentSeverity = escalated;

      const event: SystemEvent = {
        id: generateEventId(),
        timestamp: now,
        category,
        source,
        rule: escalated !== baseSeverity
          ? (this.config.escalation.rules[key]?.escalatedMessage ?? message)
          : message,
        severity: escalated,
        baseSeverity,
        healthScore,
        suppressedCount: entry.occurrenceCount - 1,
        activeDurationMs: activeDuration,
        isResolution: false,
        context: options?.context,
      };

      this.pushToBuffer(event);
      this.totalEmitted++;
      if (this.config.consoleOutput) outputToConsole(event);
      return event;
    }

    // ── New signal ──────────────────────────────────────────────
    const newEntry: DedupEntry = {
      firstSeenAt: now,
      lastLoggedAt: now,
      occurrenceCount: 1,
      currentSeverity: baseSeverity,
      resolved: false,
    };

    // Evict oldest dedup entries if at capacity
    if (this.dedupCache.size >= this.config.maxDedupEntries) {
      let oldestKey = "";
      let oldestTime = Infinity;
      for (const [k, v] of this.dedupCache) {
        if (v.firstSeenAt < oldestTime) {
          oldestTime = v.firstSeenAt;
          oldestKey = k;
        }
      }
      if (oldestKey) this.dedupCache.delete(oldestKey);
    }

    this.dedupCache.set(key, newEntry);

    const event: SystemEvent = {
      id: generateEventId(),
      timestamp: now,
      category,
      source,
      rule,
      message,
      severity: baseSeverity,
      baseSeverity,
      healthScore,
      suppressedCount: 0,
      activeDurationMs: 0,
      isResolution: false,
      context: options?.context,
    };

    this.pushToBuffer(event);
    this.totalEmitted++;
    if (this.config.consoleOutput) outputToConsole(event);
    return event;
  }

  /**
   * Update the system health score — used for correlation on all future signals.
   */
  setHealthScore(score: number): void {
    this.lastHealthScore = Math.max(0, Math.min(100, score));
  }

  /**
   * Resolve an active signal — clears dedup entry and emits resolution event.
   */
  resolve(source: string, rule: string, message?: string): SystemEvent | null {
    const key = dedupKey(source, rule);
    const entry = this.dedupCache.get(key);
    if (!entry || entry.resolved) return null;

    entry.resolved = true;
    entry.occurrenceCount++;
    entry.lastLoggedAt = Date.now();

    const resolutionMsg = message ?? `Resolved: ${source}/${rule} (was active ${formatDuration(Date.now() - entry.firstSeenAt)})`;

    return this.emit(source, rule, resolutionMsg, {
      isResolution: true,
    });
  }

  /**
   * Get the signal bus snapshot for API / dashboard.
   */
  getSnapshot(): SignalBusSnapshot {
    const activeSignals: Array<{
      source: string;
      rule: string;
      severity: SignalSeverity;
      occurrenceCount: number;
      activeDurationMs: number;
    }> = [];

    const now = Date.now();
    for (const [key, entry] of this.dedupCache) {
      if (!entry.resolved) {
        const [source, rule] = key.split("/");
        activeSignals.push({
          source,
          rule,
          severity: entry.currentSeverity,
          occurrenceCount: entry.occurrenceCount,
          activeDurationMs: now - entry.firstSeenAt,
        });
      }
    }

    // Sort by severity desc, then occurrence desc
    activeSignals.sort((a, b) => {
      const rankDiff = SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity];
      if (rankDiff !== 0) return rankDiff;
      return b.occurrenceCount - a.occurrenceCount;
    });

    return {
      totalEventsEmitted: this.totalEmitted,
      totalEventsSuppressed: this.totalSuppressed,
      activeSignals: activeSignals.length,
      bufferSize: this.buffer.length,
      dedupEntries: this.dedupCache.size,
      topActiveSignals: activeSignals.slice(0, 10),
    };
  }

  /**
   * Get recent events from the ring buffer.
   */
  getRecentEvents(options?: {
    limit?: number;
    category?: SignalCategory;
    severity?: SignalSeverity;
    since?: number;
  }): SystemEvent[] {
    let events = this.buffer;

    if (options?.category) {
      events = events.filter(e => e.category === options.category);
    }
    if (options?.severity) {
      events = events.filter(e => e.severity === options.severity);
    }
    if (options?.since) {
      events = events.filter(e => e.timestamp >= options.since!);
    }

    const limit = options?.limit ?? 50;
    return events.slice(-limit);
  }

  /**
   * Get current health score.
   */
  getHealthScore(): number {
    return this.lastHealthScore;
  }

  /**
   * Clear all signals and buffer.
   */
  clear(): void {
    this.buffer = [];
    this.dedupCache.clear();
    this.totalEmitted = 0;
    this.totalSuppressed = 0;
  }

  // ── Private Methods ──────────────────────────────────────────

  private pushToBuffer(event: SystemEvent): void {
    this.buffer.push(event);
    if (this.buffer.length > this.config.maxBufferSize) {
      this.buffer.shift();
    }
  }

  /**
   * Compute escalated severity based on how long a signal has been active.
   */
  private computeEscalation(
    key: string,
    entry: DedupEntry,
    now: number
  ): SignalSeverity {
    if (!this.config.escalation.enabled) {
      return entry.currentSeverity;
    }

    const activeDuration = now - entry.firstSeenAt;
    const rule = this.config.escalation.rules[key] ?? this.config.escalation.defaultRule;
    const currentRank = SEVERITY_RANK[entry.currentSeverity];
    const maxRank = SEVERITY_RANK[rule.maxSeverity];

    // Check if escalation threshold is met
    if (activeDuration >= rule.escalateAfterMs && currentRank < maxRank) {
      // Escalate one level
      const severities: SignalSeverity[] = ["operational", "warn", "error", "critical"];
      const nextIndex = Math.min(currentRank + 1, maxRank);
      return severities[nextIndex];
    }

    return entry.currentSeverity;
  }

  /**
   * Infer base severity from rule name patterns.
   */
  private inferBaseSeverity(rule: string): SignalSeverity {
    const r = rule.toLowerCase();

    // Critical patterns — genuine system errors
    if (
      r.includes("crash") ||
      r.includes("fatal") ||
      r.includes("panic") ||
      r.includes("oom") ||
      r.includes("corruption")
    ) {
      return "error";
    }

    // Error patterns — unexpected failures
    if (
      r.includes("unhandled") ||
      r.includes("exception") ||
      r.includes("timeout_deadlock") ||
      r.includes("data_loss")
    ) {
      return "error";
    }

    // Warn patterns — anomalies that need attention
    if (
      r.includes("degraded") ||
      r.includes("backoff") ||
      r.includes("high_latency") ||
      r.includes("near_threshold") ||
      r.includes("budget_warning") ||
      r.includes("loop_error")
    ) {
      return "warn";
    }

    // Default — operational (expected runtime states)
    return "operational";
  }
}

// ─── Singleton ─────────────────────────────────────────────────

const SIGNAL_BUS_KEY = "__phoenixSignalBus";

function getGlobalBus(): SignalBus | null {
  const g = globalThis as Record<string, unknown>;
  return (g[SIGNAL_BUS_KEY] as SignalBus) ?? null;
}

function setGlobalBus(bus: SignalBus): void {
  const g = globalThis as Record<string, unknown>;
  g[SIGNAL_BUS_KEY] = bus;
}

/**
 * Get the singleton SignalBus instance.
 * Creates one if not yet initialized.
 */
export function getSignalBus(config?: Partial<SignalBusConfig>): SignalBus {
  let bus = getGlobalBus();
  if (!bus) {
    bus = new SignalBus(config);
    setGlobalBus(bus);
  }
  return bus;
}

/**
 * Convenience function — emit a signal through the singleton bus.
 */
export function emitSignal(
  source: string,
  rule: string,
  message: string,
  options?: SignalEmitOptions
): SystemEvent {
  return getSignalBus().emit(source, rule, message, options);
}
