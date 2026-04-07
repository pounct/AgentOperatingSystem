"use client";

import { useState, useEffect } from "react";
import { motion } from "framer-motion";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Shield, Activity, Gauge, Zap, AlertTriangle,
  CheckCircle2, XCircle, Clock, RefreshCw, Cpu,
  Layers, Eye, Radio, ThermometerSun,
  GitBranch, Timer, Brain, Camera, Network,
} from "lucide-react";
import type { NavSection } from "@/components/dashboard/Sidebar";

// ── Types ───────────────────────────────────────────────────

interface HealthData {
  version: string;
  uptime_seconds: number;
  supervisor: {
    pid: number;
    uptime_seconds: number;
    loops: LoopData[];
  };
  platform: {
    safety_layer: {
      circuit_breaker: CircuitBreakerData;
      watchdog: WatchdogData | null;
      admission: AdmissionData | null;
      pressure: PressureData | null;
      rate_limiter: RateLimiterData | null;
      failure_classifier: FailureClassifierData | null;
      dependency_graph: DependencyGraphData | null;
      snapshot: SnapshotData | null;
    };
    execution: ExecutionData;
  };
}

interface LoopData {
  name: string;
  running: boolean;
  priority: string;
  base_interval_ms: number;
  current_interval_ms: number;
  total_runs: number;
  total_errors: number;
  consecutive_errors: number;
  backoff_active: boolean;
  jitter_percent: number;
}

interface CircuitLoopData {
  name: string;
  state: string;
  failure_count: number;
  remaining_cooldown_ms: number;
  total_opens: number;
  total_closes: number;
}

interface CircuitBreakerData {
  active: boolean;
  monitored: number;
  open: number;
  half_open: number;
  closed: number;
  loops: CircuitLoopData[];
}

interface WatchdogData {
  active: boolean;
  total_checks: number;
  total_stale_detected: number;
  total_restarts: number;
  monitored_count: number;
  stale_count: number;
}

interface AdmissionData {
  active: boolean;
  total_checks: number;
  decisions: Record<string, number>;
  current_pressure: string;
  watermarks: Record<string, number>;
}

interface PressureData {
  active: boolean;
  current_level: string;
  total_assessments: number;
  level_counts: Record<string, number>;
}

interface ExecutionData {
  total_executions: number;
  running_executions: number;
  completed_executions: number;
  failed_executions: number;
  store_size: number;
  budget: { active: boolean; active_budgets: number } | null;
  journal: { active: boolean; total_entries: number; execution_count: number } | null;
  gc: { total_sweeps: number; total_removed: number } | null;
}

// v8.7 - Restart Rate Limiter
interface RateLimiterData {
  totalAllowed: number;
  totalRateLimited: number;
  globalRateLimited: boolean;
  globalCurrentCount: number;
  config: {
    maxRestartsPerWindow: number;
    windowMs: number;
    globalMaxRestartsPerWindow: number;
    minRestartIntervalMs: number;
  };
  loops: Array<{
    loopName: string;
    currentCount: number;
    rateLimited: boolean;
    totalAllowed: number;
    totalRateLimited: number;
  }>;
}

// v8.7 - Failure Classifier
interface FailureClassifierData {
  totalClassified: number;
  byCategory: Array<{
    category: string;
    count: number;
    lastSeenAt: number;
    lastStrategy: string | null;
    averageRecoveryTimeMs: number;
  }>;
}

// v8.9 - Dependency Graph
interface DependencyGraphData {
  totalEdges: number;
  totalNodes: number;
  pausedLoops: string[];
  criticalFailures: Array<{
    dependency: string;
    affectedDependents: string[];
  }>;
}

// v8.8 - Runtime Snapshot
interface SnapshotData {
  sequence: number;
  lastCapturedAt: number;
  snapshotCount: number;
}

// ── Helpers ─────────────────────────────────────────────────

function priorityColor(p: string) {
  if (p === "critical") return "bg-rose-500/10 text-rose-600 border-rose-500/20";
  if (p === "normal") return "bg-amber-500/10 text-amber-600 border-amber-500/20";
  return "bg-slate-500/10 text-slate-500 border-slate-500/20";
}

function circuitColor(s: string) {
  if (s === "CLOSED") return "bg-emerald-500/10 text-emerald-600 border-emerald-500/20";
  if (s === "OPEN") return "bg-rose-500/10 text-rose-600 border-rose-500/20";
  if (s === "HALF_OPEN") return "bg-amber-500/10 text-amber-600 border-amber-500/20";
  return "bg-slate-500/10 text-slate-500 border-slate-500/20";
}

function pressureColor(l: string) {
  if (l === "critical" || l === "high") return "text-rose-500";
  if (l === "medium") return "text-amber-500";
  return "text-emerald-500";
}

function formatUptime(s: number) {
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

const stagger = {
  animate: { transition: { staggerChildren: 0.05 } },
};
const fadeUp = {
  initial: { opacity: 0, y: 12 },
  animate: { opacity: 1, y: 0, transition: { duration: 0.3 } },
};

// ── Component ───────────────────────────────────────────────

export function RuntimeObservability() {
  const [data, setData] = useState<HealthData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchHealth = async () => {
    try {
      const res = await fetch("/api/gateway/health");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      setData(json);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to fetch");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchHealth();
    const interval = setInterval(fetchHealth, 5000);
    return () => clearInterval(interval);
  }, []);

  const cb = data?.platform?.safety_layer?.circuit_breaker;
  const wd = data?.platform?.safety_layer?.watchdog;
  const adm = data?.platform?.safety_layer?.admission;
  const prs = data?.platform?.safety_layer?.pressure;
  const rl = data?.platform?.safety_layer?.rate_limiter;
  const fc = data?.platform?.safety_layer?.failure_classifier;
  const dg = data?.platform?.safety_layer?.dependency_graph;
  const snap = data?.platform?.safety_layer?.snapshot;
  const ex = data?.platform?.execution;
  const loops = data?.supervisor?.loops ?? [];
  const hasCircuitWarning = (cb?.open ?? 0) > 0 || (cb?.half_open ?? 0) > 0;

  return (
    <motion.div variants={stagger} initial="initial" animate="animate" className="space-y-6">
      {/* Header */}
      <motion.div variants={fadeUp}>
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-2xl font-bold tracking-tight">Runtime Observability</h2>
            <p className="text-sm text-muted-foreground mt-1">
              Deep runtime visibility — loops, circuit breakers, safety layer, execution flow
            </p>
          </div>
          <div className="flex items-center gap-3">
            {data && (
              <Badge variant="outline" className="font-mono text-xs">
                v{data.version}
              </Badge>
            )}
            <Badge variant="outline" className="font-mono text-xs">
              uptime {data ? formatUptime(data.uptime_seconds) : "—"}
            </Badge>
            <Badge variant="outline" className="font-mono text-xs">
              pid {data?.supervisor?.pid ?? "—"}
            </Badge>
          </div>
        </div>
      </motion.div>

      {/* Circuit Breaker Warning Banner */}
      {hasCircuitWarning && (
        <motion.div variants={fadeUp}>
          <Card className="border-rose-500/30 bg-rose-500/5">
            <CardContent className="p-4 flex items-center gap-3">
              <AlertTriangle className="h-5 w-5 text-rose-500 shrink-0" />
              <div>
                <p className="text-sm font-medium text-rose-600">
                  Circuit Breaker Alert — {cb?.open ?? 0} loop(s) OPEN, {cb?.half_open ?? 0} HALF_OPEN
                </p>
                <p className="text-xs text-rose-500/70 mt-0.5">
                  Cascading restart prevention active. Affected loops are temporarily disabled.
                </p>
              </div>
            </CardContent>
          </Card>
        </motion.div>
      )}

      {loading ? <LoadingSkeleton /> : error ? <ErrorState error={error} onRetry={fetchHealth} /> : (
        <>
          {/* Section 1: Loop Health Grid */}
          <motion.div variants={fadeUp}>
            <div className="flex items-center gap-2 mb-3">
              <Activity className="h-4 w-4 text-muted-foreground" />
              <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider">
                Loop Health ({loops.length})
              </h3>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {loops.map((loop) => (
                <LoopCard key={loop.name} loop={loop} />
              ))}
            </div>
          </motion.div>

          {/* Section 2: Circuit Breaker Matrix */}
          {cb && (
            <motion.div variants={fadeUp}>
              <div className="flex items-center gap-2 mb-3">
                <Shield className="h-4 w-4 text-muted-foreground" />
                <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider">
                  Circuit Breaker Matrix
                </h3>
                <div className="flex gap-1.5 ml-auto">
                  <Badge variant="outline" className="text-xs border-emerald-500/30 text-emerald-600">
                    {cb.closed} closed
                  </Badge>
                  <Badge variant="outline" className="text-xs border-amber-500/30 text-amber-600">
                    {cb.half_open} half-open
                  </Badge>
                  <Badge variant="outline" className="text-xs border-rose-500/30 text-rose-600">
                    {cb.open} open
                  </Badge>
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {cb.loops.map((cloop) => (
                  <CircuitCard key={cloop.name} loop={cloop} />
                ))}
              </div>
            </motion.div>
          )}

          {/* Section 3: Safety Layer Overview */}
          <motion.div variants={fadeUp}>
            <div className="flex items-center gap-2 mb-3">
              <Zap className="h-4 w-4 text-muted-foreground" />
              <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider">
                Safety Layer
              </h3>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {wd && <WatchdogCard data={wd} />}
              {adm && <AdmissionCard data={adm} />}
              {prs && <PressureCard data={prs} />}
            </div>
          </motion.div>

          {/* Section 3b: v8.7-v8.9 Resilience Mechanisms */}
          {(fc || rl || dg) && (
            <motion.div variants={fadeUp}>
              <div className="flex items-center gap-2 mb-3">
                <Network className="h-4 w-4 text-muted-foreground" />
                <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider">
                  Resilience Mechanisms (v8.7–v8.9)
                </h3>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {fc && (
                  <Card>
                    <CardHeader className="pb-2 pt-4 px-4">
                      <CardTitle className="text-sm flex items-center gap-2">
                        <Brain className="h-4 w-4 text-violet-500" />
                        Failure Classifier
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="px-4 pb-4">
                      <div className="flex items-center gap-2 mb-2">
                        <span className="font-mono text-lg font-bold">{fc.totalClassified}</span>
                        <span className="text-[10px] text-muted-foreground">classifications</span>
                      </div>
                      <div className="grid grid-cols-3 gap-1.5">
                        {fc.byCategory.filter(c => c.count > 0).slice(0, 6).map(cat => (
                          <div key={cat.category} className="text-center bg-muted/50 rounded px-1.5 py-1.5">
                            <div className="text-[9px] text-muted-foreground uppercase">{cat.category.slice(0, 4)}</div>
                            <div className="font-mono text-xs font-medium">{cat.count}</div>
                            {cat.lastStrategy && (
                              <div className="text-[8px] text-muted-foreground truncate">{cat.lastStrategy}</div>
                            )}
                          </div>
                        ))}
                      </div>
                      {fc.totalClassified === 0 && (
                        <div className="mt-2 text-[10px] text-muted-foreground bg-muted/50 rounded px-2 py-1">
                          No failures classified yet
                        </div>
                      )}
                    </CardContent>
                  </Card>
                )}
                {rl && (
                  <Card>
                    <CardHeader className="pb-2 pt-4 px-4">
                      <CardTitle className="text-sm flex items-center gap-2">
                        <Timer className="h-4 w-4 text-orange-500" />
                        Restart Rate Limiter
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="px-4 pb-4">
                      <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
                        <div className="text-muted-foreground">Allowed</div>
                        <div className="font-mono text-right text-emerald-500">{rl.totalAllowed}</div>
                        <div className="text-muted-foreground">Rate limited</div>
                        <div className={`font-mono text-right ${rl.totalRateLimited > 0 ? "text-amber-500" : ""}`}>
                          {rl.totalRateLimited}
                        </div>
                        <div className="text-muted-foreground">Global window</div>
                        <div className="font-mono text-right">{rl.globalCurrentCount}/{rl.config.globalMaxRestartsPerWindow}</div>
                        <div className="text-muted-foreground">Per-loop max</div>
                        <div className="font-mono text-right">{rl.config.maxRestartsPerWindow}/min</div>
                      </div>
                      {rl.globalRateLimited && (
                        <div className="mt-2 flex items-center gap-1.5 text-[10px] text-amber-600 bg-amber-500/5 rounded px-2 py-1">
                          <AlertTriangle className="h-3 w-3" />
                          Global rate limit active
                        </div>
                      )}
                    </CardContent>
                  </Card>
                )}
                {dg && (
                  <Card>
                    <CardHeader className="pb-2 pt-4 px-4">
                      <CardTitle className="text-sm flex items-center gap-2">
                        <GitBranch className="h-4 w-4 text-cyan-500" />
                        Dependency Graph
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="px-4 pb-4">
                      <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
                        <div className="text-muted-foreground">Nodes</div>
                        <div className="font-mono text-right">{dg.totalNodes}</div>
                        <div className="text-muted-foreground">Edges</div>
                        <div className="font-mono text-right">{dg.totalEdges}</div>
                        <div className="text-muted-foreground">Paused</div>
                        <div className={`font-mono text-right ${dg.pausedLoops.length > 0 ? "text-amber-500" : "text-emerald-500"}`}>
                          {dg.pausedLoops.length}
                        </div>
                        <div className="text-muted-foreground">Critical failures</div>
                        <div className={`font-mono text-right ${dg.criticalFailures.length > 0 ? "text-rose-500" : ""}`}>
                          {dg.criticalFailures.length}
                        </div>
                      </div>
                      {dg.pausedLoops.length > 0 && (
                        <div className="mt-2 flex items-center gap-1.5 text-[10px] text-amber-600 bg-amber-500/5 rounded px-2 py-1">
                          <AlertTriangle className="h-3 w-3" />
                          Paused: {dg.pausedLoops.join(", ")}
                        </div>
                      )}
                    </CardContent>
                  </Card>
                )}
              </div>
            </motion.div>
          )}

          {/* Section 4: Execution Flow */}
          {ex && (
            <motion.div variants={fadeUp}>
              <div className="flex items-center gap-2 mb-3">
                <Cpu className="h-4 w-4 text-muted-foreground" />
                <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider">
                  Execution Flow
                </h3>
              </div>
              <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-3">
                <MiniStat label="Total" value={ex.total_executions} icon={Layers} />
                <MiniStat label="Running" value={ex.running_executions} icon={Radio} color="text-sky-500" />
                <MiniStat label="Completed" value={ex.completed_executions} icon={CheckCircle2} color="text-emerald-500" />
                <MiniStat label="Failed" value={ex.failed_executions} icon={XCircle} color="text-rose-500" />
                <MiniStat label="Budgets" value={ex.budget?.active_budgets ?? 0} icon={Gauge} />
                <MiniStat label="Journal" value={ex.journal?.total_entries ?? 0} icon={Eye} />
                <MiniStat label="GC Sweeps" value={ex.gc?.total_sweeps ?? 0} icon={RefreshCw} />
                <MiniStat label="Snapshots" value={snap?.snapshotCount ?? 0} icon={Camera} color="text-cyan-500" />
              </div>
            </motion.div>
          )}

          {/* Section 5: Architecture State */}
          <motion.div variants={fadeUp}>
            <div className="flex items-center gap-2 mb-3">
              <Layers className="h-4 w-4 text-muted-foreground" />
              <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider">
                Architecture State
              </h3>
            </div>
            <ArchitectureStack data={data!} />
          </motion.div>
        </>
      )}
    </motion.div>
  );
}

// ── Sub-components ──────────────────────────────────────────

function LoopCard({ loop }: { loop: LoopData }) {
  const hasErrors = loop.total_errors > 0;
  const borderColor = !loop.running
    ? "border-slate-500/30"
    : loop.backoff_active
      ? "border-amber-500/30"
      : hasErrors
        ? "border-rose-500/30"
        : "border-emerald-500/20";

  const intervalRatio = loop.base_interval_ms > 0
    ? Math.round((loop.current_interval_ms / loop.base_interval_ms) * 100)
    : 100;

  return (
    <Card className={`border ${borderColor}`}>
      <CardContent className="p-3">
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-2">
            <div className={`w-2 h-2 rounded-full ${loop.running ? "bg-emerald-500" : "bg-slate-400"}`} />
            <span className="font-mono text-sm font-medium">{loop.name}</span>
          </div>
          <Badge variant="outline" className={`text-[10px] ${priorityColor(loop.priority)}`}>
            {loop.priority}
          </Badge>
        </div>
        <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
          <div className="text-muted-foreground">Runs</div>
          <div className="font-mono text-right">{loop.total_runs.toLocaleString()}</div>
          <div className="text-muted-foreground">Errors</div>
          <div className={`font-mono text-right ${loop.total_errors > 0 ? "text-rose-500" : ""}`}>
            {loop.total_errors}
          </div>
          <div className="text-muted-foreground">Consecutive</div>
          <div className={`font-mono text-right ${loop.consecutive_errors > 0 ? "text-amber-500" : ""}`}>
            {loop.consecutive_errors}
          </div>
          <div className="text-muted-foreground">Interval</div>
          <div className="font-mono text-right">
            {loop.current_interval_ms}ms
            {intervalRatio > 100 && (
              <span className="text-amber-500 ml-1">({intervalRatio}%)</span>
            )}
          </div>
          <div className="text-muted-foreground">Jitter</div>
          <div className="font-mono text-right">{loop.jitter_percent}%</div>
        </div>
        {loop.backoff_active && (
          <div className="mt-2 flex items-center gap-1.5 text-[10px] text-amber-600 bg-amber-500/5 rounded px-2 py-1">
            <AlertTriangle className="h-3 w-3" />
            Backoff active — consecutive errors detected
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function CircuitCard({ loop }: { loop: CircuitLoopData }) {
  const cooldownPct = loop.remaining_cooldown_ms > 0
    ? Math.min(100, Math.round((loop.remaining_cooldown_ms / 60_000) * 100))
    : 0;

  return (
    <Card className="border">
      <CardContent className="p-3">
        <div className="flex items-center justify-between mb-2">
          <span className="font-mono text-sm font-medium">{loop.name}</span>
          <Badge variant="outline" className={`text-[10px] ${circuitColor(loop.state)}`}>
            {loop.state}
          </Badge>
        </div>
        <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
          <div className="text-muted-foreground">Failures</div>
          <div className={`font-mono text-right ${loop.failure_count > 0 ? "text-amber-500" : ""}`}>
            {loop.failure_count} / 5
          </div>
          <div className="text-muted-foreground">Opens</div>
          <div className="font-mono text-right">{loop.total_opens}</div>
          <div className="text-muted-foreground">Closes</div>
          <div className="font-mono text-right">{loop.total_closes}</div>
        </div>
        {loop.state === "OPEN" && cooldownPct > 0 && (
          <div className="mt-2">
            <div className="flex items-center justify-between text-[10px] text-muted-foreground mb-1">
              <span>Cooldown</span>
              <span>{Math.round(loop.remaining_cooldown_ms / 1000)}s</span>
            </div>
            <div className="h-1.5 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
              <div
                className="h-full bg-rose-500 rounded-full transition-all duration-1000"
                style={{ width: `${cooldownPct}%` }}
              />
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function WatchdogCard({ data }: { data: WatchdogData }) {
  return (
    <Card>
      <CardHeader className="pb-2 pt-4 px-4">
        <CardTitle className="text-sm flex items-center gap-2">
          <Eye className="h-4 w-4 text-amber-500" />
          Runtime Watchdog
        </CardTitle>
      </CardHeader>
      <CardContent className="px-4 pb-4">
        <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
          <div className="text-muted-foreground">Checks</div>
          <div className="font-mono text-right">{data.total_checks}</div>
          <div className="text-muted-foreground">Stale detected</div>
          <div className={`font-mono text-right ${data.total_stale_detected > 0 ? "text-amber-500" : ""}`}>
            {data.total_stale_detected}
          </div>
          <div className="text-muted-foreground">Restarts</div>
          <div className="font-mono text-right">{data.total_restarts}</div>
          <div className="text-muted-foreground">Currently stale</div>
          <div className={`font-mono text-right ${data.stale_count > 0 ? "text-rose-500" : "text-emerald-500"}`}>
            {data.stale_count}
          </div>
        </div>
        <div className="mt-3 flex items-center gap-1.5 text-[10px] text-emerald-600 bg-emerald-500/5 rounded px-2 py-1">
          <CheckCircle2 className="h-3 w-3" />
          Monitoring {data.monitored_count} loops
        </div>
      </CardContent>
    </Card>
  );
}

function AdmissionCard({ data }: { data: AdmissionData }) {
  const total = Object.values(data.decisions).reduce((a, b) => a + b, 0);
  return (
    <Card>
      <CardHeader className="pb-2 pt-4 px-4">
        <CardTitle className="text-sm flex items-center gap-2">
          <Shield className="h-4 w-4 text-sky-500" />
          Admission Gate
        </CardTitle>
      </CardHeader>
      <CardContent className="px-4 pb-4">
        <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
          {(["ALLOW", "REJECT", "DELAY", "DEGRADE"] as const).map((d) => (
            <Fragment key={d}>
              <div className="text-muted-foreground">{d}</div>
              <div className={`font-mono text-right ${
                d === "REJECT" && data.decisions[d] > 0 ? "text-rose-500" :
                d === "DEGRADE" && data.decisions[d] > 0 ? "text-amber-500" : ""
              }`}>
                {data.decisions[d] ?? 0}
              </div>
            </Fragment>
          ))}
          <div className="text-muted-foreground">Pressure</div>
          <div className={`font-mono text-right font-medium ${pressureColor(data.current_pressure)}`}>
            {data.current_pressure}
          </div>
        </div>
        {total === 0 && (
          <div className="mt-3 text-[10px] text-muted-foreground bg-muted/50 rounded px-2 py-1">
            No executions admitted yet
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function PressureCard({ data }: { data: PressureData }) {
  return (
    <Card>
      <CardHeader className="pb-2 pt-4 px-4">
        <CardTitle className="text-sm flex items-center gap-2">
          <ThermometerSun className="h-4 w-4 text-amber-500" />
          Scheduler Pressure
        </CardTitle>
      </CardHeader>
      <CardContent className="px-4 pb-4">
        <div className="flex items-center gap-2 mb-3">
          <span className="text-xs text-muted-foreground">Current level:</span>
          <Badge variant="outline" className={`text-[10px] ${pressureColor(data.current_level)}`}>
            {data.current_level.toUpperCase()}
          </Badge>
          <span className="text-xs text-muted-foreground ml-auto">
            {data.total_assessments} assessments
          </span>
        </div>
        <div className="grid grid-cols-4 gap-2">
          {(["low", "medium", "high", "critical"] as const).map((l) => {
            const count = data.level_counts[l] ?? 0;
            const total = Object.values(data.level_counts).reduce((a, b) => a + b, 0);
            const pct = total > 0 ? Math.round((count / total) * 100) : 0;
            return (
              <div key={l} className="text-center">
                <div className="text-[10px] text-muted-foreground mb-1 capitalize">{l}</div>
                <div className="font-mono text-sm">{count}</div>
                <div className="text-[10px] text-muted-foreground">{pct}%</div>
              </div>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}

function MiniStat({
  label, value, icon: Icon, color,
}: {
  label: string;
  value: number;
  icon: typeof Layers;
  color?: string;
}) {
  return (
    <Card>
      <CardContent className="p-3 text-center">
        <Icon className={`h-4 w-4 mx-auto mb-1.5 ${color ?? "text-muted-foreground"}`} />
        <div className={`font-mono text-lg font-bold ${color ?? ""}`}>{value}</div>
        <div className="text-[10px] text-muted-foreground mt-0.5">{label}</div>
      </CardContent>
    </Card>
  );
}

function ArchitectureStack({ data }: { data: HealthData }) {
  const cb = data.platform.safety_layer.circuit_breaker;
  const dg2 = data.platform.safety_layer.dependency_graph;
  const fc2 = data.platform.safety_layer.failure_classifier;
  const rl2 = data.platform.safety_layer.rate_limiter;
  const snap2 = data.platform.safety_layer.snapshot;

  const layers = [
    {
      name: "Dependency Graph",
      status: dg2 ? (dg2.pausedLoops.length > 0 ? "DEGRADED" : "ACTIVE") : "INACTIVE",
      detail: dg2 ? `${dg2.totalNodes} nodes, ${dg2.totalEdges} edges` : "not loaded",
      color: dg2 ? (dg2.pausedLoops.length > 0 ? "bg-amber-500/10 border-amber-500/30 text-amber-600" : "bg-emerald-500/10 border-emerald-500/30 text-emerald-600") : "bg-slate-500/10 border-slate-500/30 text-slate-500",
    },
    {
      name: "Failure Classifier",
      status: fc2 ? "ACTIVE" : "INACTIVE",
      detail: fc2 ? `${fc2.totalClassified} classified, ${fc2.byCategory.filter(c => c.count > 0).length} categories` : "not loaded",
      color: fc2 ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-600" : "bg-slate-500/10 border-slate-500/30 text-slate-500",
    },
    {
      name: "Rate Limiter",
      status: rl2 ? (rl2.globalRateLimited ? "THROTTLED" : "ACTIVE") : "INACTIVE",
      detail: rl2 ? `${rl2.totalAllowed} allowed, ${rl2.totalRateLimited} limited` : "not loaded",
      color: rl2 ? (rl2.globalRateLimited ? "bg-amber-500/10 border-amber-500/30 text-amber-600" : "bg-emerald-500/10 border-emerald-500/30 text-emerald-600") : "bg-slate-500/10 border-slate-500/30 text-slate-500",
    },
    {
      name: "Runtime Snapshot",
      status: snap2 ? "ACTIVE" : "INACTIVE",
      detail: snap2 ? `seq #${snap2.sequence}, ${snap2.snapshotCount} captured` : "not loaded",
      color: snap2 ? "bg-sky-500/10 border-sky-500/30 text-sky-600" : "bg-slate-500/10 border-slate-500/30 text-slate-500",
    },
    {
      name: "Circuit Breaker",
      status: cb.active ? "ACTIVE" : "INACTIVE",
      detail: `${cb.monitored} loops monitored`,
      color: cb.active ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-600" : "bg-slate-500/10 border-slate-500/30 text-slate-500",
    },
    {
      name: "Safety Layer",
      status: "ACTIVE",
      detail: "watchdog · monitor · admission · budget · journal · pressure · rate-limiter · classifier · dependency-graph · snapshotter",
      color: "bg-emerald-500/10 border-emerald-500/30 text-emerald-600",
    },
    {
      name: "Core Runtime",
      status: "RUNNING",
      detail: "kernel · supervisor · scheduler",
      color: "bg-emerald-500/10 border-emerald-500/30 text-emerald-600",
    },
    {
      name: "Execution Engine",
      status: "READY",
      detail: "engine · store · policies · GC",
      color: "bg-sky-500/10 border-sky-500/30 text-sky-600",
    },
    {
      name: "Telemetry",
      status: "READY",
      detail: "events · traces · metrics",
      color: "bg-sky-500/10 border-sky-500/30 text-sky-600",
    },
    {
      name: "Gateway",
      status: "RUNNING",
      detail: "providers · models · costs",
      color: "bg-emerald-500/10 border-emerald-500/30 text-emerald-600",
    },
  ];

  return (
    <Card>
      <CardContent className="p-4">
        <div className="flex flex-col gap-1.5">
          {layers.map((layer) => (
            <div
              key={layer.name}
              className={`flex items-center justify-between rounded-md border px-3 py-2 ${layer.color}`}
            >
              <div className="flex items-center gap-2">
                <div className={`w-2 h-2 rounded-full ${
                  layer.status === "ACTIVE" || layer.status === "RUNNING"
                    ? "bg-emerald-500"
                    : layer.status === "READY"
                      ? "bg-sky-500"
                      : layer.status === "DEGRADED" || layer.status === "THROTTLED"
                        ? "bg-amber-500"
                        : "bg-slate-400"
                }`} />
                <span className="text-sm font-medium">{layer.name}</span>
              </div>
              <div className="flex items-center gap-3">
                <span className="text-[10px] text-muted-foreground hidden sm:inline">{layer.detail}</span>
                <Badge variant="outline" className="text-[10px] font-mono">{layer.status}</Badge>
              </div>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

// ── Loading / Error ─────────────────────────────────────────

function LoadingSkeleton() {
  return (
    <div className="space-y-6">
      <div className="h-8 w-48" />
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {Array.from({ length: 6 }).map((_, i) => (
          <Skeleton key={i} className="h-32 rounded-lg" />
        ))}
      </div>
    </div>
  );
}

function ErrorState({ error, onRetry }: { error: string; onRetry: () => void }) {
  return (
    <Card className="border-rose-500/30">
      <CardContent className="p-6 text-center">
        <XCircle className="h-8 w-8 text-rose-500 mx-auto mb-3" />
        <p className="text-sm font-medium text-rose-600">Failed to load runtime data</p>
        <p className="text-xs text-muted-foreground mt-1">{error}</p>
        <button onClick={onRetry} className="mt-3 text-xs text-primary underline hover:no-underline">
          Retry
        </button>
      </CardContent>
    </Card>
  );
}

// Need Fragment for AdmissionCard
import { Fragment } from "react";
