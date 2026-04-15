"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { motion, AnimatePresence } from "framer-motion";
import {
  Radio,
  AlertTriangle,
  AlertCircle,
  Info,
  ShieldAlert,
  Activity,
  Trash2,
  RefreshCw,
  Pause,
  Play,
  ChevronDown,
  Clock,
  Zap,
  Heart,
  BarChart3,
  Filter,
  CheckCircle,
} from "lucide-react";
import type { SystemEvent, SignalBusSnapshot, SignalSeverity } from "@/lib/signal-layer/types";

// ─── Types ────────────────────────────────────────────────────

interface SignalStreamState {
  snapshot: SignalBusSnapshot | null;
  events: SystemEvent[];
  loading: boolean;
  error: string | null;
  paused: boolean;
  filter: {
    severity: SignalSeverity | "all";
    category: string;
  };
}

// ─── Severity Config ───────────────────────────────────────────

const SEVERITY_CONFIG: Record<SignalSeverity, {
  icon: typeof Info;
  color: string;
  bgColor: string;
  borderColor: string;
  label: string;
  pulse?: boolean;
}> = {
  operational: {
    icon: Info,
    color: "text-sky-500",
    bgColor: "bg-sky-500/10",
    borderColor: "border-sky-500/30",
    label: "OPERATIONAL",
  },
  warn: {
    icon: AlertTriangle,
    color: "text-amber-500",
    bgColor: "bg-amber-500/10",
    borderColor: "border-amber-500/30",
    label: "WARN",
  },
  error: {
    icon: AlertCircle,
    color: "text-rose-500",
    bgColor: "bg-rose-500/10",
    borderColor: "border-rose-500/30",
    label: "ERROR",
  },
  critical: {
    icon: ShieldAlert,
    color: "text-red-600 dark:text-red-400",
    bgColor: "bg-red-500/10",
    borderColor: "border-red-500/30",
    label: "CRITICAL",
    pulse: true,
  },
};

const CATEGORY_LABELS: Record<string, string> = {
  semantic: "Semantic",
  health: "Health",
  policy: "Policy",
  recovery: "Recovery",
  execution: "Execution",
  infrastructure: "Infra",
  external: "External",
};

// ─── Helpers ──────────────────────────────────────────────────

function formatTime(ts: number): string {
  const d = new Date(ts);
  return d.toLocaleTimeString("en-US", { hour12: false, hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  if (ms < 3_600_000) return `${Math.floor(ms / 60_000)}m`;
  return `${Math.floor(ms / 3_600_000)}h`;
}

function relativeTime(ts: number): string {
  const diff = Date.now() - ts;
  if (diff < 5000) return "just now";
  if (diff < 60_000) return `${Math.floor(diff / 1000)}s ago`;
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
  return `${Math.floor(diff / 3_600_000)}h ago`;
}

// ─── Component ────────────────────────────────────────────────

export function SignalStream() {
  const [state, setState] = useState<SignalStreamState>({
    snapshot: null,
    events: [],
    loading: true,
    error: null,
    paused: false,
    filter: { severity: "all", category: "all" },
  });
  const scrollRef = useRef<HTMLDivElement>(null);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const fetchSignals = useCallback(async () => {
    if (state.paused) return;

    try {
      const params = new URLSearchParams();
      params.set("limit", "100");

      if (state.filter.severity !== "all") {
        params.set("severity", state.filter.severity);
      }
      if (state.filter.category !== "all") {
        params.set("category", state.filter.category);
      }

      const res = await fetch(`/api/platform/signals?${params}`);
      const data = await res.json();

      if (res.ok) {
        setState(prev => ({
          ...prev,
          snapshot: data.snapshot,
          events: data.events,
          loading: false,
          error: null,
        }));
      } else {
        setState(prev => ({
          ...prev,
          loading: false,
          error: data.error?.message ?? "Failed to fetch signals",
        }));
      }
    } catch {
      setState(prev => ({
        ...prev,
        loading: false,
        error: "Network error",
      }));
    }
  }, [state.paused, state.filter]);

  // Refs for the polling loop (only accessed in effects/callbacks)
  const pausedRef = useRef(false);
  const filterRef = useRef(state.filter);

  useEffect(() => { pausedRef.current = state.paused; }, [state.paused]);
  useEffect(() => { filterRef.current = state.filter; }, [state.filter]);

  useEffect(() => {
    const doFetch = async () => {
      if (pausedRef.current) return;

      try {
        const params = new URLSearchParams();
        params.set("limit", "100");
        if (filterRef.current.severity !== "all") params.set("severity", filterRef.current.severity);
        if (filterRef.current.category !== "all") params.set("category", filterRef.current.category);

        const res = await fetch(`/api/platform/signals?${params}`);
        const data = await res.json();

        if (res.ok) {
          setState(prev => ({
            ...prev,
            snapshot: data.snapshot,
            events: data.events,
            loading: false,
            error: null,
          }));
        } else {
          setState(prev => ({
            ...prev,
            loading: false,
            error: data.error?.message ?? "Failed to fetch signals",
          }));
        }
      } catch {
        setState(prev => ({
          ...prev,
          loading: false,
          error: "Network error",
        }));
      }
    };

    const timer = setTimeout(doFetch, 0);
    intervalRef.current = setInterval(doFetch, 3000);
    return () => {
      clearTimeout(timer);
      if (intervalRef.current) clearInterval(intervalRef.current);
    };
  }, []);

  // Auto-scroll to bottom on new events
  useEffect(() => {
    if (scrollRef.current && !state.paused) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [state.events.length, state.paused]);

  const clearSignals = useCallback(async () => {
    await fetch("/api/platform/signals", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "clear" }),
    });
    await fetchSignals();
  }, [fetchSignals]);

  const togglePause = useCallback(() => {
    setState(prev => ({ ...prev, paused: !prev.paused }));
  }, []);

  // Filtered events
  const filteredEvents = state.events;

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      className="space-y-6"
    >
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="relative">
            <Radio className="h-5 w-5 text-primary" />
            {state.snapshot && state.snapshot.activeSignals > 0 && (
              <span className="absolute -top-1 -right-1 flex h-3 w-3">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75" />
                <span className="relative inline-flex rounded-full h-3 w-3 bg-red-500" />
              </span>
            )}
          </div>
          <div>
            <h2 className="text-lg font-semibold tracking-tight">Signal Stream</h2>
            <p className="text-xs text-muted-foreground">Unified event bus — TTL dedup, health correlation, escalation</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="sm" onClick={togglePause} className="gap-1.5 text-xs">
            {state.paused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
            {state.paused ? "Resume" : "Pause"}
          </Button>
          <Button variant="ghost" size="sm" onClick={fetchSignals} className="gap-1.5 text-xs">
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </Button>
          <Button variant="ghost" size="sm" onClick={clearSignals} className="gap-1.5 text-xs text-destructive hover:text-destructive">
            <Trash2 className="h-3.5 w-3.5" />
            Clear
          </Button>
        </div>
      </div>

      {/* Stats Row */}
      {state.snapshot && !state.loading && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <StatsMiniCard
            icon={Activity}
            label="Emitted"
            value={state.snapshot.totalEventsEmitted}
            color="text-emerald-500"
          />
          <StatsMiniCard
            icon={Filter}
            label="Suppressed"
            value={state.snapshot.totalEventsSuppressed}
            color="text-amber-500"
          />
          <StatsMiniCard
            icon={Zap}
            label="Active"
            value={state.snapshot.activeSignals}
            color={state.snapshot.activeSignals > 0 ? "text-red-500" : "text-emerald-500"}
          />
          <StatsMiniCard
            icon={BarChart3}
            label="Buffer"
            value={state.snapshot.bufferSize}
            color="text-sky-500"
          />
        </div>
      )}

      {/* Health Score + Filters */}
      <div className="flex flex-col sm:flex-row gap-3 items-start sm:items-center justify-between">
        <HealthScoreIndicator score={state.snapshot ? undefined : undefined} busSnapshot={state.snapshot} />
        <div className="flex items-center gap-2">
          {/* Severity Filter */}
          <div className="flex items-center gap-1">
            {(["all", "operational", "warn", "error", "critical"] as const).map(sev => (
              <button
                key={sev}
                onClick={() => setState(prev => ({
                  ...prev,
                  filter: { ...prev.filter, severity: sev },
                }))}
                className={cn(
                  "px-2 py-1 text-[10px] font-medium rounded-md transition-colors",
                  state.filter.severity === sev
                    ? sev === "all"
                      ? "bg-primary/10 text-primary"
                      : SEVERITY_CONFIG[sev as SignalSeverity]?.bgColor + " " + SEVERITY_CONFIG[sev as SignalSeverity]?.color
                    : "text-muted-foreground hover:bg-muted"
                )}
              >
                {sev === "all" ? "ALL" : sev.toUpperCase()}
              </button>
            ))}
          </div>
          {/* Pause indicator */}
          {state.paused && (
            <Badge variant="secondary" className="text-[10px] bg-amber-500/10 text-amber-600">
              <Pause className="h-2.5 w-2.5 mr-1" />
              PAUSED
            </Badge>
          )}
        </div>
      </div>

      {/* Top Active Signals */}
      {state.snapshot && state.snapshot.topActiveSignals.length > 0 && (
        <Card className="border-amber-500/20 bg-amber-500/5">
          <CardHeader className="pb-2 pt-3 px-4">
            <CardTitle className="text-xs font-medium flex items-center gap-2">
              <AlertTriangle className="h-3.5 w-3.5 text-amber-500" />
              Active Signals ({state.snapshot.topActiveSignals.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="px-4 pb-3">
            <div className="space-y-2">
              {state.snapshot.topActiveSignals.slice(0, 5).map(signal => {
                const sevConf = SEVERITY_CONFIG[signal.severity];
                return (
                  <div key={`${signal.source}/${signal.rule}`} className="flex items-center justify-between text-xs">
                    <div className="flex items-center gap-2">
                      <sevConf.icon className={cn("h-3.5 w-3.5", sevConf.color)} />
                      <span className="font-mono">{signal.source}/{signal.rule}</span>
                      <Badge variant="outline" className={cn("text-[9px] px-1 py-0", sevConf.borderColor)}>
                        {signal.severity}
                      </Badge>
                    </div>
                    <div className="flex items-center gap-3 text-muted-foreground">
                      <span className="tabular-nums">×{signal.occurrenceCount}</span>
                      <span className="tabular-nums flex items-center gap-1">
                        <Clock className="h-2.5 w-2.5" />
                        {formatDuration(signal.activeDurationMs)}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Event Stream */}
      <Card>
        <CardContent className="p-0">
          <div ref={scrollRef} className="max-h-[500px] overflow-y-auto">
            {state.loading ? (
              <div className="space-y-2 p-4">
                {Array.from({ length: 6 }).map((_, i) => (
                  <div key={i} className="flex gap-3">
                    <Skeleton className="h-6 w-6 rounded" />
                    <div className="flex-1 space-y-1.5">
                      <Skeleton className="h-3.5 w-48" />
                      <Skeleton className="h-3 w-64" />
                    </div>
                    <Skeleton className="h-3 w-16" />
                  </div>
                ))}
              </div>
            ) : state.error ? (
              <div className="text-center py-12 text-muted-foreground">
                <AlertCircle className="h-8 w-8 mx-auto mb-2 opacity-30" />
                <p className="text-sm">{state.error}</p>
                <Button variant="outline" size="sm" onClick={fetchSignals} className="mt-3">
                  Retry
                </Button>
              </div>
            ) : filteredEvents.length === 0 ? (
              <div className="text-center py-16 text-muted-foreground">
                <CheckCircle className="h-8 w-8 mx-auto mb-2 opacity-30" />
                <p className="text-sm font-medium">No signals</p>
                <p className="text-xs mt-1">The event stream is empty — all clear</p>
              </div>
            ) : (
              <div className="divide-y">
                <AnimatePresence mode="popLayout">
                  {filteredEvents
                    .slice()
                    .reverse()
                    .map(event => (
                      <EventRow key={event.id} event={event} />
                    ))}
                </AnimatePresence>
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Architecture Note */}
      <Card className="bg-muted/30">
        <CardContent className="p-4">
          <div className="flex items-start gap-3">
            <Radio className="h-4 w-4 text-primary mt-0.5 shrink-0" />
            <div className="text-xs text-muted-foreground space-y-1">
              <p className="font-medium text-foreground/70">Unified Signal Layer v1.0</p>
              <p><strong>TTL Dedup:</strong> Same signal re-logs after 60s cooldown (not fire-and-forget)</p>
              <p><strong>Health Correlation:</strong> Every signal tagged with system health score [health:X]</p>
              <p><strong>Progressive Escalation:</strong> Warnings auto-escalate if persistent (all_providers_dead: operational → critical after 2m)</p>
              <p><strong>Signal Taxonomy:</strong> OPERATIONAL (expected) · WARN (anomaly) · ERROR (bug) · CRITICAL (escalated)</p>
            </div>
          </div>
        </CardContent>
      </Card>
    </motion.div>
  );
}

// ─── Event Row ────────────────────────────────────────────────

function EventRow({ event }: { event: SystemEvent }) {
  const [expanded, setExpanded] = useState(false);
  const sevConf = SEVERITY_CONFIG[event.severity];
  const Icon = sevConf.icon;

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: -4 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 4 }}
      transition={{ duration: 0.15 }}
      className={cn(
        "flex items-start gap-3 px-4 py-2.5 hover:bg-muted/30 transition-colors cursor-pointer",
        event.isResolution && "bg-emerald-500/5"
      )}
      onClick={() => setExpanded(!expanded)}
    >
      {/* Icon */}
      <div className={cn(
        "w-6 h-6 rounded flex items-center justify-center shrink-0 mt-0.5",
        event.isResolution ? "bg-emerald-500/10" : sevConf.bgColor
      )}>
        {event.isResolution ? (
          <CheckCircle className="h-3.5 w-3.5 text-emerald-500" />
        ) : (
          <Icon className={cn("h-3.5 w-3.5", sevConf.color)} />
        )}
      </div>

      {/* Content */}
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 mb-0.5">
          <Badge variant="outline" className={cn("text-[9px] px-1 py-0 font-mono", !event.isResolution && sevConf.borderColor)}>
            {event.isResolution ? "RESOLVED" : sevConf.label}
          </Badge>
          <span className="text-[10px] font-mono text-muted-foreground">
            {event.source}/{event.rule}
          </span>
          {event.activeDurationMs > 0 && (
            <span className="text-[10px] text-muted-foreground flex items-center gap-0.5">
              <Clock className="h-2.5 w-2.5" />
              {formatDuration(event.activeDurationMs)}
            </span>
          )}
          {event.suppressedCount > 0 && (
            <span className="text-[10px] text-amber-500">
              +{event.suppressedCount} suppressed
            </span>
          )}
        </div>
        <p className={cn(
          "text-xs leading-relaxed",
          event.isResolution ? "text-emerald-600 dark:text-emerald-400" : ""
        )}>
          {event.message}
        </p>

        {/* Expanded context */}
        <AnimatePresence>
          {expanded && event.context && Object.keys(event.context).length > 0 && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              className="mt-2"
            >
              <pre className="text-[10px] bg-muted/50 rounded p-2 overflow-x-auto font-mono text-muted-foreground">
                {JSON.stringify(event.context, null, 2)}
              </pre>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Meta */}
      <div className="flex flex-col items-end gap-1 shrink-0">
        <span className="text-[10px] text-muted-foreground tabular-nums">
          {formatTime(event.timestamp)}
        </span>
        <span className="text-[9px] text-muted-foreground">
          {relativeTime(event.timestamp)}
        </span>
        {event.context && Object.keys(event.context).length > 0 && (
          <ChevronDown className={cn(
            "h-3 w-3 text-muted-foreground transition-transform",
            expanded && "rotate-180"
          )} />
        )}
      </div>
    </motion.div>
  );
}

// ─── Health Score Indicator ────────────────────────────────────

function HealthScoreIndicator({ busSnapshot }: { score?: undefined; busSnapshot: SignalBusSnapshot | null }) {
  // Derive health from active signals if no explicit score
  const score = busSnapshot ? Math.max(0, 100 - busSnapshot.activeSignals * 20) : null;

  if (score === null) return null;

  const color = score >= 80 ? "text-emerald-500" : score >= 50 ? "text-amber-500" : "text-red-500";
  const bgColor = score >= 80 ? "bg-emerald-500" : score >= 50 ? "bg-amber-500" : "bg-red-500";

  return (
    <div className="flex items-center gap-3">
      <Heart className={cn("h-4 w-4", color)} />
      <div className="flex items-center gap-2">
        <div className="w-24 h-1.5 bg-muted rounded-full overflow-hidden">
          <div
            className={cn("h-full rounded-full transition-all", bgColor)}
            style={{ width: `${score}%` }}
          />
        </div>
        <span className={cn("text-xs font-medium tabular-nums", color)}>
          {score}
        </span>
      </div>
    </div>
  );
}

// ─── Stats Mini Card ───────────────────────────────────────────

function StatsMiniCard({
  icon: Icon,
  label,
  value,
  color,
}: {
  icon: typeof Activity;
  label: string;
  value: number;
  color: string;
}) {
  return (
    <div className="flex items-center gap-2.5 px-3 py-2 rounded-lg bg-muted/30 border border-border/50">
      <Icon className={cn("h-4 w-4", color)} />
      <div>
        <p className="text-[10px] text-muted-foreground">{label}</p>
        <p className={cn("text-sm font-semibold tabular-nums", color)}>{value.toLocaleString()}</p>
      </div>
    </div>
  );
}
