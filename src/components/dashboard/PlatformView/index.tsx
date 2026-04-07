"use client";

import { useState, useEffect, useCallback } from "react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Cpu,
  Play,
  CheckCircle,
  XCircle,
  Clock,
  Zap,
  Activity,
  Layers,
  BarChart3,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  Timer,
  Database,
  Eye,
  Shield,
  ShieldCheck,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { motion } from "framer-motion";

// ============================================================
// Types
// ============================================================

interface PlatformStatus {
  platform: string;
  version: string;
  architecture: string;
  kernel: {
    state: string;
    serviceCount: number;
    runningCount: number;
    failedCount: number;
    startedAt: number;
    services: PlatformServiceInfo[];
  };
  execution: {
    totalExecutions: number;
    runningExecutions: number;
    completedExecutions: number;
    failedExecutions: number;
    totalStepsExecuted: number;
    averageDurationMs: number;
    totalTokensUsed: { input: number; output: number };
  };
  telemetry: {
    totalEvents: number;
    totalSpans: number;
    activeSpans: number;
    completedTraces: number;
    metricsCount: number;
    recentEventTypes: Array<{ type: string; count: number }>;
    topSlowOperations: Array<{ name: string; avgDurationMs: number; count: number }>;
    uptimeSeconds: number;
  };
  supervisor: {
    pid: number;
    uptimeSeconds: number;
    loops: Array<{
      name: string;
      running: boolean;
      priority: string;
      totalRuns: number;
      totalErrors: number;
      backoffActive: boolean;
    }>;
  };
}

interface PlatformServiceInfo {
  name: string;
  version: string;
  state: string;
  priority: number;
  dependencies: string[];
  health: { status: string; message?: string } | null;
  startedAt: number | null;
  error?: string;
}

interface ExecutionRecord {
  id: string;
  sessionId: string;
  goal: string;
  status: string;
  strategy: string;
  totalSteps: number;
  currentStep: number;
  completedSteps: number;
  tokensUsed: { input: number; output: number };
  durationMs: number;
  error: string | null;
  createdAt: number;
  startedAt: number | null;
  completedAt: number | null;
  steps: Array<{
    id: string;
    index: number;
    description: string;
    status: string;
    action: string;
    output: string;
    durationMs: number;
    tokensUsed: { input: number; output: number };
    toolCalls: number;
    reflections: number;
  }>;
}

interface ExecutionsResponse {
  executions: ExecutionRecord[];
  pagination: {
    total: number;
    limit: number;
    offset: number;
    returned: number;
  };
  stats: {
    totalExecutions: number;
    runningExecutions: number;
    completedExecutions: number;
    failedExecutions: number;
    totalStepsExecuted: number;
    averageDurationMs: number;
    totalTokensUsed: { input: number; output: number };
  };
}

interface HealthSafetyLayer {
  watchdog: {
    active: boolean;
    total_checks: number;
    total_stale_detected: number;
    total_restarts: number;
    monitored_count: number;
    stale_count: number;
  } | null;
  admission: {
    active: boolean;
    total_checks: number;
    decisions: { ALLOW: number; REJECT: number; DELAY: number; DEGRADE: number };
    current_pressure: string;
    watermarks: {
      slowThreshold: number;
      rejectThreshold: number;
      emergencyThreshold: number;
      maxRunningExecutions: number;
    };
  } | null;
  pressure: {
    active: boolean;
    current_level: string;
    total_assessments: number;
    level_counts: { low: number; medium: number; high: number; critical: number; emergency: number };
  } | null;
}

interface ExecutionSafety {
  monitor: { active: boolean; total_checks: number; total_stuck: number; total_cancelled: number; monitored_count: number; stuck_count: number; heartbeat_timeout_ms: number } | null;
  budget: { active: boolean; active_budgets: number } | null;
  journal: { active: boolean; total_entries: number; execution_count: number; total_evicted: number } | null;
}

// ============================================================
// Animation
// ============================================================

const container = {
  hidden: { opacity: 0 },
  show: { opacity: 1, transition: { staggerChildren: 0.06 } },
};
const item = {
  hidden: { opacity: 0, y: 10 },
  show: { opacity: 1, y: 0 },
};

// ============================================================
// Helpers
// ============================================================

function getKernelStateColor(state: string) {
  switch (state) {
    case "running": return "bg-emerald-500";
    case "initializing": return "bg-amber-500";
    case "stopping": return "bg-amber-500";
    case "stopped": return "bg-neutral-400";
    case "failed": return "bg-rose-500";
    default: return "bg-neutral-400";
  }
}

function getServiceStateColor(state: string) {
  switch (state) {
    case "RUNNING": return "bg-emerald-500/10 text-emerald-700 border-emerald-500/30";
    case "STARTING": case "INITIALIZING": return "bg-amber-500/10 text-amber-700 border-amber-500/30";
    case "READY": return "bg-sky-500/10 text-sky-700 border-sky-500/30";
    case "STOPPING": case "STOPPED": return "bg-neutral-100 text-neutral-600 border-neutral-300";
    case "FAILED": return "bg-rose-500/10 text-rose-700 border-rose-500/30";
    default: return "bg-neutral-100 text-neutral-600 border-neutral-300";
  }
}

function getHealthDot(status: string | null) {
  switch (status) {
    case "healthy": return "bg-emerald-500";
    case "degraded": return "bg-amber-500";
    case "unhealthy": return "bg-rose-500";
    default: return "bg-neutral-400";
  }
}

function getExecutionStatusColor(status: string) {
  switch (status) {
    case "COMPLETED": return "bg-emerald-500/10 text-emerald-700 border-emerald-500/30";
    case "EXECUTING": case "RUNNING": return "bg-sky-500/10 text-sky-700 border-sky-500/30";
    case "FAILED": return "bg-rose-500/10 text-rose-700 border-rose-500/30";
    case "CANCELLED": return "bg-orange-500/10 text-orange-700 border-orange-500/30";
    case "REFLECTING": return "bg-violet-500/10 text-violet-700 border-violet-500/30";
    default: return "bg-neutral-100 text-neutral-600 border-neutral-300";
  }
}

function getStepStatusColor(status: string) {
  switch (status) {
    case "completed": return "text-emerald-600";
    case "running": return "text-sky-600";
    case "failed": return "text-rose-600";
    case "reflecting": return "text-violet-600";
    default: return "text-neutral-500";
  }
}

function relativeTime(timestamp: number): string {
  const diff = Date.now() - timestamp;
  const seconds = Math.floor(diff / 1000);
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

function truncate(str: string, max: number): string {
  if (str.length <= max) return str;
  return str.slice(0, max) + "...";
}

function getPressureLevelColor(level: string): { badge: string; text: string } {
  switch (level) {
    case "low": return { badge: "bg-emerald-500/10 text-emerald-700 border-emerald-500/30", text: "text-emerald-600" };
    case "medium": return { badge: "bg-amber-500/10 text-amber-700 border-amber-500/30", text: "text-amber-600" };
    case "high": case "critical": case "emergency": return { badge: "bg-rose-500/10 text-rose-700 border-rose-500/30", text: "text-rose-600" };
    default: return { badge: "bg-neutral-100 text-neutral-600 border-neutral-300", text: "text-neutral-500" };
  }
}

// ============================================================
// Architecture Stack
// ============================================================

const architectureLayers = [
  { label: "Safety Layer", category: "safety" },
  { label: "Control Plane", category: "control" },
  { label: "Telemetry", category: "telemetry" },
  { label: "Orchestration", category: "orchestration" },
  { label: "Agents", category: "agents" },
  { label: "Execution Engine", category: "execution" },
  { label: "Scheduler", category: "scheduler" },
  { label: "Supervisor", category: "supervisor" },
  { label: "Gateway", category: "gateway" },
  { label: "Tools", category: "tools" },
  { label: "Memory", category: "memory" },
  { label: "Kernel", category: "kernel" },
  { label: "Storage", category: "storage" },
];

const runningServices = [
  "supervisor", "scheduler", "gateway", "telemetry",
  "execution-engine", "kernel", "safety",
];

function isServiceRunning(category: string): boolean {
  const mapping: Record<string, string> = {
    supervisor: "supervisor",
    scheduler: "scheduler",
    gateway: "gateway",
    telemetry: "telemetry",
    execution: "execution-engine",
    kernel: "kernel",
    safety: "safety",
  };
  const mapped = mapping[category];
  return mapped ? runningServices.includes(mapped) : false;
}

function getLayerColor(category: string): string {
  return isServiceRunning(category)
    ? "bg-emerald-500/10 text-emerald-700 border-emerald-500/20"
    : "bg-neutral-100 text-neutral-500 border-neutral-200";
}

// ============================================================
// Loading Skeletons
// ============================================================

function KernelStatusSkeleton() {
  return (
    <Card>
      <CardHeader className="pb-3">
        <Skeleton className="h-5 w-40 rounded" />
        <Skeleton className="h-3.5 w-56 rounded" />
      </CardHeader>
      <CardContent>
        <div className="flex items-center gap-3 mb-4">
          <Skeleton className="h-10 w-10 rounded-lg" />
          <Skeleton className="h-4 w-24 rounded" />
          <Skeleton className="h-4 w-16 rounded" />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <Skeleton key={i} className="h-20 rounded-lg" />
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

function StatsGridSkeleton() {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
      {[1, 2, 3, 4].map((i) => (
        <Card key={i} className="bg-card/50">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <Skeleton className="h-3.5 w-24 rounded" />
            <Skeleton className="h-4 w-4 rounded" />
          </CardHeader>
          <CardContent>
            <Skeleton className="h-7 w-16 mb-1.5 rounded" />
            <Skeleton className="h-3 w-32 rounded" />
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

function ExecutionsTableSkeleton() {
  return (
    <Card>
      <CardHeader className="pb-3">
        <Skeleton className="h-5 w-40 rounded" />
        <Skeleton className="h-3.5 w-56 rounded" />
      </CardHeader>
      <CardContent>
        {[1, 2, 3, 4].map((i) => (
          <Skeleton key={i} className="h-12 w-full mb-2 rounded" />
        ))}
      </CardContent>
    </Card>
  );
}

// ============================================================
// Main Component
// ============================================================

export function PlatformView() {
  const [status, setStatus] = useState<PlatformStatus | null>(null);
  const [executions, setExecutions] = useState<ExecutionRecord[]>([]);
  const [totalExecutions, setTotalExecutions] = useState(0);
  const [safetyLayer, setSafetyLayer] = useState<HealthSafetyLayer | null>(null);
  const [executionSafety, setExecutionSafety] = useState<ExecutionSafety | null>(null);
  const [expandedRow, setExpandedRow] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchAll = useCallback(async () => {
    try {
      const [statusRes, execRes, healthRes] = await Promise.all([
        fetch("/api/platform/status"),
        fetch("/api/platform/executions?limit=10"),
        fetch("/api/gateway/health"),
      ]);

      if (!statusRes.ok || !execRes.ok) {
        setError("Failed to fetch platform data");
        return;
      }

      const statusData: PlatformStatus = await statusRes.json();
      const execData: ExecutionsResponse = await execRes.json();

      setStatus(statusData);
      setExecutions(execData.executions);
      setTotalExecutions(execData.pagination.total);

      if (healthRes.ok) {
        const healthData = await healthRes.json();
        setSafetyLayer(healthData.safety_layer ?? null);
        setExecutionSafety(healthData.execution_safety ?? null);
      }

      setError(null);
    } catch (err) {
      console.error("[PlatformView] fetchAll error:", err);
      setError("Network error fetching platform data");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchAll();
    const interval = setInterval(fetchAll, 5000);
    return () => clearInterval(interval);
  }, [fetchAll]);

  if (loading) {
    return (
      <div className="space-y-6">
        <KernelStatusSkeleton />
        <StatsGridSkeleton />
        <ExecutionsTableSkeleton />
      </div>
    );
  }

  if (error || !status) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center justify-center py-16 gap-3">
          <XCircle className="h-8 w-8 text-rose-500" />
          <p className="text-sm text-muted-foreground">{error ?? "No data available"}</p>
          <Button variant="outline" size="sm" onClick={fetchAll} className="gap-2">
            <RefreshCw className="h-3.5 w-3.5" />
            Retry
          </Button>
        </CardContent>
      </Card>
    );
  }

  const kernel = status.kernel;
  const exec = status.execution;
  const telem = status.telemetry;
  const supervisor = status.supervisor;
  const totalTokens = exec.totalTokensUsed.input + exec.totalTokensUsed.output;
  const uptimeFormatted = `${Math.floor(supervisor.uptimeSeconds / 3600)}h ${Math.floor((supervisor.uptimeSeconds % 3600) / 60)}m`;

  return (
    <motion.div variants={container} initial="hidden" animate="show" className="space-y-6">
      {/* Header Banner */}
      <motion.div variants={item}>
        <div className="relative overflow-hidden rounded-xl bg-gradient-to-br from-primary/10 via-primary/5 to-transparent border border-primary/10 p-6">
          <div className="relative z-10">
            <div className="flex items-center justify-between">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-xl font-bold tracking-tight">Phoenix Platform</h2>
                  <Badge variant="outline" className="text-[10px]">v8.5</Badge>
                  <div className={cn(
                    "w-2 h-2 rounded-full",
                    kernel.state === "running" ? "bg-emerald-500 animate-pulse" : "bg-rose-500"
                  )} />
                </div>
                <p className="text-sm text-muted-foreground mt-1">
                  Agent Execution Platform -- resilient runtime with safety layer
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Badge variant="outline" className="text-[10px]">
                  PID {supervisor.pid}
                </Badge>
                <Badge variant="outline" className="text-[10px]">
                  Uptime {uptimeFormatted}
                </Badge>
                <Button variant="outline" size="sm" onClick={fetchAll} className="gap-1.5">
                  <RefreshCw className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          </div>
          <div className="absolute -right-8 -top-8 w-32 h-32 bg-primary/5 rounded-full blur-2xl" />
        </div>
      </motion.div>

      {/* Section 1: Kernel Status Card */}
      <motion.div variants={item}>
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <Cpu className="h-4 w-4 text-primary" />
              Kernel Status
            </CardTitle>
            <CardDescription>
              Platform kernel state and registered services
            </CardDescription>
          </CardHeader>
          <CardContent>
            {/* Kernel state + service count */}
            <div className="flex items-center gap-4 mb-5">
              <div className="flex items-center gap-2.5">
                <div className={cn("w-3 h-3 rounded-full", getKernelStateColor(kernel.state))} />
                <span className="font-medium text-sm capitalize">{kernel.state}</span>
              </div>
              <div className="flex items-center gap-1.5 text-sm text-muted-foreground">
                <span className="font-medium text-foreground">{kernel.runningCount}</span>
                <span>/</span>
                <span>{kernel.serviceCount}</span>
                <span>services running</span>
              </div>
              {kernel.failedCount > 0 && (
                <Badge variant="destructive" className="text-[10px]">
                  {kernel.failedCount} failed
                </Badge>
              )}
            </div>

            {/* Services grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {kernel.services.map((service) => (
                <div
                  key={service.name}
                  className="flex items-start gap-3 p-3 rounded-lg border border-border/50 hover:border-primary/20 hover:bg-muted/30 transition-colors"
                >
                  <div className="mt-0.5 shrink-0">
                    <div className={cn(
                      "w-2.5 h-2.5 rounded-full",
                      getHealthDot(service.health?.status ?? null)
                    )} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1">
                      <span className="font-medium text-sm truncate">{service.name}</span>
                      <Badge
                        variant="outline"
                        className={cn("text-[9px] shrink-0", getServiceStateColor(service.state))}
                      >
                        {service.state}
                      </Badge>
                    </div>
                    <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
                      <span>v{service.version}</span>
                      {service.dependencies.length > 0 && (
                        <span className="truncate">
                          deps: {service.dependencies.join(", ")}
                        </span>
                      )}
                    </div>
                    {service.health?.message && (
                      <p className="text-[10px] text-muted-foreground mt-1 truncate">
                        {service.health.message}
                      </p>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {/* Supervisor loops */}
            {supervisor.loops.length > 0 && (
              <div className="mt-4 pt-4 border-t">
                <p className="text-xs font-medium text-muted-foreground mb-2">Supervisor Loops</p>
                <div className="flex flex-wrap gap-2">
                  {supervisor.loops.map((loop) => (
                    <Badge key={loop.name} variant="outline" className="text-[10px] gap-1.5">
                      <span className={cn(
                        "w-1.5 h-1.5 rounded-full",
                        loop.running ? "bg-emerald-500" : "bg-neutral-400"
                      )} />
                      {loop.name}
                      <span className="text-muted-foreground">
                        {loop.totalRuns} runs
                        {loop.totalErrors > 0 && ` (${loop.totalErrors} err)`}
                        {loop.backoffActive && " [backoff]"}
                      </span>
                    </Badge>
                  ))}
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </motion.div>

      {/* Section 2: Execution Stats Grid */}
      <motion.div variants={item} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="bg-card/50 hover:shadow-md hover:border-primary/20 transition-all duration-200">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
              Total Executions
            </CardTitle>
            <div className="h-7 w-7 rounded-md bg-primary/10 flex items-center justify-center">
              <Play className="h-3.5 w-3.5 text-primary" />
            </div>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold tracking-tight">{exec.totalExecutions}</div>
            <div className="flex items-center gap-2 mt-1">
              <span className="text-[11px] text-emerald-600 font-medium">
                {exec.completedExecutions} done
              </span>
              <span className="text-[11px] text-muted-foreground">/</span>
              <span className="text-[11px] text-sky-600 font-medium">
                {exec.runningExecutions} running
              </span>
              {exec.failedExecutions > 0 && (
                <>
                  <span className="text-[11px] text-muted-foreground">/</span>
                  <span className="text-[11px] text-rose-600 font-medium">
                    {exec.failedExecutions} failed
                  </span>
                </>
              )}
            </div>
          </CardContent>
        </Card>

        <Card className="bg-card/50 hover:shadow-md hover:border-primary/20 transition-all duration-200">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
              Total Steps
            </CardTitle>
            <div className="h-7 w-7 rounded-md bg-emerald-500/10 flex items-center justify-center">
              <Layers className="h-3.5 w-3.5 text-emerald-600" />
            </div>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold tracking-tight">{exec.totalStepsExecuted}</div>
            <span className="text-[11px] text-muted-foreground">steps executed across all runs</span>
          </CardContent>
        </Card>

        <Card className="bg-card/50 hover:shadow-md hover:border-primary/20 transition-all duration-200">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
              Avg Duration
            </CardTitle>
            <div className="h-7 w-7 rounded-md bg-amber-500/10 flex items-center justify-center">
              <Timer className="h-3.5 w-3.5 text-amber-600" />
            </div>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold tracking-tight">
              {exec.averageDurationMs > 0 ? `${Math.round(exec.averageDurationMs)}ms` : "--"}
            </div>
            <span className="text-[11px] text-muted-foreground">per execution (wall clock)</span>
          </CardContent>
        </Card>

        <Card className="bg-card/50 hover:shadow-md hover:border-primary/20 transition-all duration-200">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
              Total Tokens
            </CardTitle>
            <div className="h-7 w-7 rounded-md bg-violet-500/10 flex items-center justify-center">
              <BarChart3 className="h-3.5 w-3.5 text-violet-600" />
            </div>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold tracking-tight">
              {totalTokens > 0 ? totalTokens.toLocaleString() : "0"}
            </div>
            <div className="flex items-center gap-2 mt-1">
              <span className="text-[11px] text-muted-foreground">
                in: {exec.totalTokensUsed.input.toLocaleString()}
              </span>
              <span className="text-[11px] text-muted-foreground">/</span>
              <span className="text-[11px] text-muted-foreground">
                out: {exec.totalTokensUsed.output.toLocaleString()}
              </span>
            </div>
          </CardContent>
        </Card>
      </motion.div>

      {/* Section 3: Telemetry Overview */}
      <motion.div variants={item}>
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <Activity className="h-4 w-4 text-primary" />
              Telemetry Overview
            </CardTitle>
            <CardDescription>Events, traces, metrics from the platform</CardDescription>
          </CardHeader>
          <CardContent>
            {/* Telemetry counters */}
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 mb-5">
              {[
                { label: "Events", value: telem.totalEvents, icon: Zap },
                { label: "Active Spans", value: telem.activeSpans, icon: Eye },
                { label: "Completed Traces", value: telem.completedTraces, icon: CheckCircle },
                { label: "Metrics", value: telem.metricsCount, icon: BarChart3 },
                { label: "Total Spans", value: telem.totalSpans, icon: Layers },
              ].map((metric) => (
                <div
                  key={metric.label}
                  className="flex flex-col items-center gap-1 p-3 rounded-lg bg-muted/40 border border-border/30"
                >
                  <metric.icon className="h-4 w-4 text-muted-foreground" />
                  <span className="text-lg font-bold tabular-nums">{metric.value}</span>
                  <span className="text-[10px] text-muted-foreground">{metric.label}</span>
                </div>
              ))}
            </div>

            {/* Event types + slow ops */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* Recent Event Types */}
              <div>
                <p className="text-xs font-medium text-muted-foreground mb-2">Recent Event Types</p>
                {telem.recentEventTypes.length === 0 ? (
                  <p className="text-xs text-muted-foreground/60 py-4 text-center">No events recorded yet</p>
                ) : (
                  <div className="space-y-2">
                    {telem.recentEventTypes.slice(0, 5).map((evt) => {
                      const maxCount = Math.max(...telem.recentEventTypes.slice(0, 5).map((e) => e.count), 1);
                      return (
                        <div key={evt.type} className="flex items-center gap-2">
                          <span className="text-[11px] text-muted-foreground w-44 shrink-0 truncate font-mono">
                            {evt.type}
                          </span>
                          <div className="flex-1 h-4 bg-muted/50 rounded-sm overflow-hidden">
                            <div
                              className="h-full bg-emerald-500/60 rounded-sm transition-all duration-500"
                              style={{ width: `${(evt.count / maxCount) * 100}%` }}
                            />
                          </div>
                          <span className="text-[11px] font-medium tabular-nums w-8 text-right">
                            {evt.count}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Slow Operations */}
              <div>
                <p className="text-xs font-medium text-muted-foreground mb-2">Slow Operations</p>
                {telem.topSlowOperations.length === 0 ? (
                  <p className="text-xs text-muted-foreground/60 py-4 text-center">No slow operations detected</p>
                ) : (
                  <div className="space-y-2">
                    {telem.topSlowOperations.slice(0, 3).map((op) => (
                      <div
                        key={op.name}
                        className="flex items-center justify-between p-2.5 rounded-lg bg-muted/40 border border-border/30"
                      >
                        <div>
                          <span className="text-sm font-medium">{op.name}</span>
                          <span className="text-[10px] text-muted-foreground ml-2">
                            {op.count} calls
                          </span>
                        </div>
                        <Badge variant="outline" className="text-[10px] text-amber-600 border-amber-500/30 bg-amber-500/5">
                          {Math.round(op.avgDurationMs)}ms avg
                        </Badge>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </CardContent>
        </Card>
      </motion.div>

      {/* Section 3.5: Runtime Safety Layer */}
      <motion.div variants={item}>
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <Shield className="h-4 w-4 text-primary" />
              Runtime Safety Layer
            </CardTitle>
            <CardDescription>
              v8.5 — Budget, admission, monitor, watchdog, pressure, journal
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {/* Card 1: Budget */}
              <Card className="bg-card/50 hover:shadow-md hover:border-primary/20 transition-all duration-200">
                <CardHeader className="flex flex-row items-center justify-between pb-2">
                  <CardTitle className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
                    Budget
                  </CardTitle>
                  <div className="h-7 w-7 rounded-md bg-emerald-500/10 flex items-center justify-center">
                    <Zap className="h-3.5 w-3.5 text-emerald-600" />
                  </div>
                </CardHeader>
                <CardContent>
                  <div className="flex items-center gap-2 mb-1">
                    <Badge
                      variant="outline"
                      className={executionSafety?.budget?.active
                        ? "bg-emerald-500/10 text-emerald-700 border-emerald-500/30 text-[10px]"
                        : "bg-neutral-100 text-neutral-500 border-neutral-300 text-[10px]"
                      }
                    >
                      {executionSafety?.budget?.active ? "active" : "inactive"}
                    </Badge>
                  </div>
                  <span className="text-[11px] text-muted-foreground block">Live Consumption Model</span>
                  <span className="text-[11px] text-muted-foreground block mt-0.5">
                    {executionSafety?.budget?.active_budgets ?? 0} active budgets
                  </span>
                </CardContent>
              </Card>

              {/* Card 2: Admission Gate */}
              <Card className="bg-card/50 hover:shadow-md hover:border-primary/20 transition-all duration-200">
                <CardHeader className="flex flex-row items-center justify-between pb-2">
                  <CardTitle className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
                    Admission Gate
                  </CardTitle>
                  <div className="h-7 w-7 rounded-md bg-emerald-500/10 flex items-center justify-center">
                    <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                  </div>
                </CardHeader>
                <CardContent>
                  <div className="flex items-center gap-2 mb-1">
                    <Badge
                      variant="outline"
                      className={safetyLayer?.admission?.active
                        ? "bg-emerald-500/10 text-emerald-700 border-emerald-500/30 text-[10px]"
                        : "bg-neutral-100 text-neutral-500 border-neutral-300 text-[10px]"
                      }
                    >
                      {safetyLayer?.admission?.active ? "active" : "inactive"}
                    </Badge>
                  </div>
                  <span className="text-[11px] text-muted-foreground block">Pre-Execution Control</span>
                  <span className="text-[11px] text-muted-foreground block mt-0.5">
                    {safetyLayer?.admission?.decisions.ALLOW ?? 0}/{safetyLayer?.admission?.decisions.REJECT ?? 0}/{safetyLayer?.admission?.decisions.DELAY ?? 0}/{safetyLayer?.admission?.decisions.DEGRADE ?? 0} decisions
                  </span>
                  {safetyLayer?.admission?.watermarks && (
                    <span className="text-[10px] text-muted-foreground/70 block mt-0.5">
                      slow={safetyLayer.admission.watermarks.slowThreshold} reject={safetyLayer.admission.watermarks.rejectThreshold} emergency={safetyLayer.admission.watermarks.emergencyThreshold}
                    </span>
                  )}
                </CardContent>
              </Card>

              {/* Card 3: Execution Monitor */}
              <Card className="bg-card/50 hover:shadow-md hover:border-primary/20 transition-all duration-200">
                <CardHeader className="flex flex-row items-center justify-between pb-2">
                  <CardTitle className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
                    Execution Monitor
                  </CardTitle>
                  <div className="h-7 w-7 rounded-md bg-amber-500/10 flex items-center justify-center">
                    <Eye className="h-3.5 w-3.5 text-amber-600" />
                  </div>
                </CardHeader>
                <CardContent>
                  <div className="flex items-center gap-2 mb-1">
                    {executionSafety?.monitor?.active ? (
                      <Badge variant="outline" className="bg-emerald-500/10 text-emerald-700 border-emerald-500/30 text-[10px] gap-1">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                        active
                      </Badge>
                    ) : (
                      <Badge variant="outline" className="bg-neutral-100 text-neutral-500 border-neutral-300 text-[10px]">
                        inactive
                      </Badge>
                    )}
                  </div>
                  <span className="text-[11px] text-muted-foreground block">Heartbeat Watchdog</span>
                  <span className="text-[11px] text-muted-foreground block mt-0.5">
                    timeout={executionSafety?.monitor?.heartbeat_timeout_ms ?? 0}ms, {executionSafety?.monitor?.monitored_count ?? 0} monitored, {executionSafety?.monitor?.stuck_count ?? 0} stuck
                  </span>
                </CardContent>
              </Card>

              {/* Card 4: Runtime Watchdog */}
              <Card className="bg-card/50 hover:shadow-md hover:border-primary/20 transition-all duration-200">
                <CardHeader className="flex flex-row items-center justify-between pb-2">
                  <CardTitle className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
                    Runtime Watchdog
                  </CardTitle>
                  <div className="h-7 w-7 rounded-md bg-rose-500/10 flex items-center justify-center">
                    <Activity className="h-3.5 w-3.5 text-rose-600" />
                  </div>
                </CardHeader>
                <CardContent>
                  <div className="flex items-center gap-2 mb-1">
                    {safetyLayer?.watchdog?.active ? (
                      <Badge variant="outline" className="bg-emerald-500/10 text-emerald-700 border-emerald-500/30 text-[10px] gap-1">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                        active
                      </Badge>
                    ) : (
                      <Badge variant="outline" className="bg-neutral-100 text-neutral-500 border-neutral-300 text-[10px]">
                        inactive
                      </Badge>
                    )}
                  </div>
                  <span className="text-[11px] text-muted-foreground block">Meta-Supervision</span>
                  <span className="text-[11px] text-muted-foreground block mt-0.5">
                    {safetyLayer?.watchdog?.total_checks ?? 0} checks, {safetyLayer?.watchdog?.total_stale_detected ?? 0} stale, {safetyLayer?.watchdog?.total_restarts ?? 0} restarts
                  </span>
                </CardContent>
              </Card>

              {/* Card 5: Scheduler Pressure */}
              <Card className="bg-card/50 hover:shadow-md hover:border-primary/20 transition-all duration-200">
                <CardHeader className="flex flex-row items-center justify-between pb-2">
                  <CardTitle className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
                    Scheduler Pressure
                  </CardTitle>
                  <div className="h-7 w-7 rounded-md bg-amber-500/10 flex items-center justify-center">
                    <BarChart3 className="h-3.5 w-3.5 text-amber-600" />
                  </div>
                </CardHeader>
                <CardContent>
                  <div className="flex items-center gap-2 mb-1">
                    <Badge
                      variant="outline"
                      className={cn(
                        "text-[10px]",
                        getPressureLevelColor(safetyLayer?.pressure?.current_level ?? "low").badge
                      )}
                    >
                      {safetyLayer?.pressure?.current_level ?? "unknown"}
                    </Badge>
                  </div>
                  <span className="text-[11px] text-muted-foreground block">Adaptive Backpressure</span>
                  <span className="text-[11px] text-muted-foreground block mt-0.5">
                    {safetyLayer?.pressure?.total_assessments ?? 0} assessments
                  </span>
                </CardContent>
              </Card>

              {/* Card 6: Execution Journal */}
              <Card className="bg-card/50 hover:shadow-md hover:border-primary/20 transition-all duration-200">
                <CardHeader className="flex flex-row items-center justify-between pb-2">
                  <CardTitle className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
                    Execution Journal
                  </CardTitle>
                  <div className="h-7 w-7 rounded-md bg-emerald-500/10 flex items-center justify-center">
                    <Database className="h-3.5 w-3.5 text-emerald-600" />
                  </div>
                </CardHeader>
                <CardContent>
                  <div className="flex items-center gap-2 mb-1">
                    {executionSafety?.journal?.active ? (
                      <Badge variant="outline" className="bg-emerald-500/10 text-emerald-700 border-emerald-500/30 text-[10px] gap-1">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                        active
                      </Badge>
                    ) : (
                      <Badge variant="outline" className="bg-neutral-100 text-neutral-500 border-neutral-300 text-[10px]">
                        inactive
                      </Badge>
                    )}
                  </div>
                  <span className="text-[11px] text-muted-foreground block">Append-Only Log</span>
                  <span className="text-[11px] text-muted-foreground block mt-0.5">
                    {executionSafety?.journal?.total_entries ?? 0} entries, {executionSafety?.journal?.execution_count ?? 0} executions, {executionSafety?.journal?.total_evicted ?? 0} evicted
                  </span>
                </CardContent>
              </Card>
            </div>
          </CardContent>
        </Card>
      </motion.div>

      {/* Section 4: Recent Executions Table */}
      <motion.div variants={item}>
        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between">
              <div>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Clock className="h-4 w-4 text-primary" />
                  Recent Executions
                </CardTitle>
                <CardDescription>
                  {totalExecutions} total execution records
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            {executions.length === 0 ? (
              <div className="text-center py-12 text-muted-foreground">
                <Play className="h-8 w-8 mx-auto mb-2 opacity-30" />
                <p className="text-sm">No executions recorded yet</p>
                <p className="text-xs mt-1">Execute goals via the Agent Runtime to see data here</p>
              </div>
            ) : (
              <div className="max-h-96 overflow-y-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-8" />
                      <TableHead>ID</TableHead>
                      <TableHead>Goal</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">Steps</TableHead>
                      <TableHead className="text-right">Duration</TableHead>
                      <TableHead className="text-right">Tokens</TableHead>
                      <TableHead>Created</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {executions.map((record) => {
                      const isExpanded = expandedRow === record.id;
                      const tokenTotal = record.tokensUsed.input + record.tokensUsed.output;
                      return (
                        <TableRow key={record.id} className="group">
                          <TableCell className="w-8 px-2">
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-6 w-6 opacity-0 group-hover:opacity-100 transition-opacity"
                              onClick={() => setExpandedRow(isExpanded ? null : record.id)}
                            >
                              {isExpanded
                                ? <ChevronUp className="h-3 w-3" />
                                : <ChevronDown className="h-3 w-3" />
                              }
                            </Button>
                          </TableCell>
                          <TableCell className="font-mono text-xs">
                            {truncate(record.id, 12)}
                          </TableCell>
                          <TableCell className="max-w-[200px]">
                            <span className="text-sm truncate block">{truncate(record.goal, 35)}</span>
                          </TableCell>
                          <TableCell>
                            <Badge
                              variant="outline"
                              className={cn("text-[10px]", getExecutionStatusColor(record.status))}
                            >
                              {record.status}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-right text-xs tabular-nums">
                            {record.completedSteps}/{record.totalSteps}
                          </TableCell>
                          <TableCell className="text-right text-xs tabular-nums">
                            {record.durationMs > 0 ? `${Math.round(record.durationMs)}ms` : "--"}
                          </TableCell>
                          <TableCell className="text-right text-xs tabular-nums">
                            {tokenTotal > 0 ? tokenTotal.toLocaleString() : "--"}
                          </TableCell>
                          <TableCell className="text-xs text-muted-foreground">
                            {relativeTime(record.createdAt)}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            )}
          </CardContent>
        </Card>
      </motion.div>

      {/* Section 5: Architecture Stack */}
      <motion.div variants={item}>
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <Layers className="h-4 w-4 text-primary" />
              Architecture Stack
            </CardTitle>
            <CardDescription>Phoenix v8.5 platform layers -- from safety layer to storage</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="flex flex-wrap gap-2 justify-center">
              {architectureLayers.map((layer, i) => (
                <div key={layer.category} className="flex items-center gap-2">
                  <div className={cn(
                    "flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-medium transition-all",
                    getLayerColor(layer.category)
                  )}>
                    {isServiceRunning(layer.category) && (
                      <div className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                    )}
                    {layer.label}
                  </div>
                  {i < architectureLayers.length - 1 && (
                    <ArrowRight className="h-3 w-3 text-muted-foreground/30 hidden sm:block" />
                  )}
                </div>
              ))}
            </div>
            <div className="flex items-center justify-center gap-4 mt-4 text-[10px] text-muted-foreground">
              <div className="flex items-center gap-1.5">
                <div className="w-2 h-2 rounded-full bg-emerald-500" />
                Running
              </div>
              <div className="flex items-center gap-1.5">
                <div className="w-2 h-2 rounded-full bg-neutral-400" />
                Planned
              </div>
            </div>
          </CardContent>
        </Card>
      </motion.div>
    </motion.div>
  );
}
