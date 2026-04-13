"use client";

import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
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
  useSchedulerMetrics,
  getUIScheduler,
  getSectionsByPriority,
  DEFAULT_UI_SCHEDULER_CONFIG,
} from "@/lib/ui-scheduler";
import type {
  ScheduledSection,
  SectionLoadState,
  UISchedulerPriority,
} from "@/lib/ui-scheduler";
import {
  Timer,
  Activity,
  Layers,
  Zap,
  Cpu,
  MemoryStick,
  AlertTriangle,
} from "lucide-react";

// ─── Helpers ──────────────────────────────────────────────────────

function formatUptime(ms: number): string {
  const totalSeconds = Math.floor(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) return `${hours}h ${minutes}m ${seconds}s`;
  if (minutes > 0) return `${minutes}m ${seconds}s`;
  return `${seconds}s`;
}

function getBackpressureColor(pct: number): string {
  if (pct < 50) return "bg-emerald-500";
  if (pct < 80) return "bg-amber-500";
  return "bg-rose-500";
}

function getHeapColor(utilization: number): string {
  if (utilization < 60) return "bg-emerald-500";
  if (utilization < 80) return "bg-amber-500";
  return "bg-rose-500";
}

function getPriorityBadgeStyle(priority: UISchedulerPriority): string {
  switch (priority) {
    case "critical":
      return "bg-rose-100 text-rose-700 dark:bg-rose-900/30 dark:text-rose-400 border-rose-200 dark:border-rose-800";
    case "high":
      return "bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400 border-amber-200 dark:border-amber-800";
    case "normal":
      return "bg-teal-100 text-teal-700 dark:bg-teal-900/30 dark:text-teal-400 border-teal-200 dark:border-teal-800";
    case "low":
      return "bg-slate-100 text-slate-600 dark:bg-slate-800/30 dark:text-slate-400 border-slate-200 dark:border-slate-700";
  }
}

function getStateBadgeStyle(state: SectionLoadState): string {
  switch (state) {
    case "queued":
      return "bg-slate-100 text-slate-600 dark:bg-slate-800/30 dark:text-slate-400 border-slate-200 dark:border-slate-700";
    case "loading":
      return "bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400 border-amber-200 dark:border-amber-800";
    case "loaded":
      return "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800";
    case "prefetched":
      return "bg-emerald-50 text-emerald-600 dark:bg-emerald-950/30 dark:text-emerald-500 border-emerald-200 dark:border-emerald-800";
    case "failed":
      return "bg-rose-100 text-rose-700 dark:bg-rose-900/30 dark:text-rose-400 border-rose-200 dark:border-rose-800";
  }
}

// ─── Animation Variants ───────────────────────────────────────────

const containerVariants = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: {
      staggerChildren: 0.07,
      delayChildren: 0.05,
    },
  },
};

const itemVariants = {
  hidden: { opacity: 0, y: 16 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.35, ease: "easeOut" },
  },
};

// ─── Types ────────────────────────────────────────────────────────

interface MemoryData {
  rss: string;
  heapTotal: string;
  heapUsed: string;
  heapUtilization: number;
  external: string;
  arrayBuffers: string;
  timestamp: number;
}

// ─── Skeleton Loader ─────────────────────────────────────────────

function DashboardSkeleton() {
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {Array.from({ length: 3 }).map((_, i) => (
          <Skeleton key={i} className="h-44 rounded-xl" />
        ))}
      </div>
      <Skeleton className="h-56 rounded-xl" />
      <Skeleton className="h-64 rounded-xl" />
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Skeleton className="h-48 rounded-xl" />
        <Skeleton className="h-48 rounded-xl" />
      </div>
    </div>
  );
}

// ─── Sub-Components ───────────────────────────────────────────────

/** 1. Scheduler Status Card */
function SchedulerStatusCard({ metrics }: { metrics: ReturnType<typeof useSchedulerMetrics> }) {
  return (
    <Card className="border-l-4 border-l-emerald-500">
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Activity className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
            <CardTitle className="text-sm">Scheduler Status</CardTitle>
          </div>
          <Badge className="bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800 hover:bg-emerald-100">
            Active
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-3 pt-0">
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1">
            <p className="text-[11px] font-medium text-muted-foreground uppercase tracking-wider">
              Uptime
            </p>
            <p className="text-sm font-semibold tabular-nums">
              {formatUptime(metrics.uptimeMs)}
            </p>
          </div>
          <div className="space-y-1">
            <p className="text-[11px] font-medium text-muted-foreground uppercase tracking-wider">
              Sections
            </p>
            <p className="text-sm font-semibold tabular-nums">
              {metrics.totalSections}
            </p>
          </div>
          <div className="space-y-1">
            <p className="text-[11px] font-medium text-muted-foreground uppercase tracking-wider">
              Active Loads
            </p>
            <p className="text-sm font-semibold tabular-nums">
              <span className={
                metrics.activeLoads >= DEFAULT_UI_SCHEDULER_CONFIG.maxConcurrentLoads
                  ? "text-rose-600 dark:text-rose-400"
                  : "text-foreground"
              }>
                {metrics.activeLoads}
              </span>
              <span className="text-muted-foreground">
                /{DEFAULT_UI_SCHEDULER_CONFIG.maxConcurrentLoads}
              </span>
            </p>
          </div>
          <div className="space-y-1">
            <p className="text-[11px] font-medium text-muted-foreground uppercase tracking-wider">
              Active Size
            </p>
            <p className="text-sm font-semibold tabular-nums">
              <span className={
                metrics.activeSizeLines >= DEFAULT_UI_SCHEDULER_CONFIG.maxConcurrentSizeLines
                  ? "text-rose-600 dark:text-rose-400"
                  : "text-foreground"
              }>
                {metrics.activeSizeLines.toLocaleString()}
              </span>
              <span className="text-muted-foreground">
                /{DEFAULT_UI_SCHEDULER_CONFIG.maxConcurrentSizeLines.toLocaleString()} lines
              </span>
            </p>
          </div>
          <div className="space-y-1">
            <p className="text-[11px] font-medium text-muted-foreground uppercase tracking-wider">
              Avg Load Time
            </p>
            <p className="text-sm font-semibold tabular-nums">
              {metrics.avgLoadTimeMs.toFixed(0)}ms
            </p>
          </div>
          <div className="space-y-1">
            <p className="text-[11px] font-medium text-muted-foreground uppercase tracking-wider">
              Prefetched
            </p>
            <p className="text-sm font-semibold tabular-nums">
              {metrics.totalPrefetched}
            </p>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

/** 2. Admission Control Panel */
function AdmissionControlPanel({ metrics }: { metrics: ReturnType<typeof useSchedulerMetrics> }) {
  const backpressurePct = Math.round(metrics.backpressureLevel * 100);

  return (
    <Card className="border-l-4 border-l-amber-500">
      <CardHeader className="pb-2">
        <div className="flex items-center gap-2">
          <Zap className="h-4 w-4 text-amber-600 dark:text-amber-400" />
          <CardTitle className="text-sm">Admission Control</CardTitle>
        </div>
        <CardDescription className="text-xs">
          Max {DEFAULT_UI_SCHEDULER_CONFIG.maxConcurrentLoads} concurrent loads,{" "}
          {DEFAULT_UI_SCHEDULER_CONFIG.maxConcurrentSizeLines.toLocaleString()} lines budget
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 pt-0">
        {/* Backpressure gauge */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted-foreground">
              Backpressure
            </span>
            <span className={`text-xs font-bold tabular-nums ${
              backpressurePct < 50 ? "text-emerald-600 dark:text-emerald-400"
                : backpressurePct < 80 ? "text-amber-600 dark:text-amber-400"
                : "text-rose-600 dark:text-rose-400"
            }`}>
              {backpressurePct}%
            </span>
          </div>
          <div className="relative h-2.5 w-full overflow-hidden rounded-full bg-muted">
            <div
              className={`h-full rounded-full transition-all duration-500 ${getBackpressureColor(backpressurePct)}`}
              style={{ width: `${backpressurePct}%` }}
            />
          </div>
        </div>

        {/* Admission stats */}
        <div className="grid grid-cols-3 gap-3">
          <div className="rounded-lg bg-emerald-50 dark:bg-emerald-950/20 p-2.5 text-center">
            <p className="text-lg font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
              {metrics.totalAdmitted}
            </p>
            <p className="text-[10px] font-medium text-emerald-600 dark:text-emerald-500 uppercase tracking-wider">
              Admitted
            </p>
          </div>
          <div className="rounded-lg bg-slate-50 dark:bg-slate-800/30 p-2.5 text-center">
            <p className="text-lg font-bold text-slate-700 dark:text-slate-300 tabular-nums">
              {metrics.totalQueued}
            </p>
            <p className="text-[10px] font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wider">
              Queued
            </p>
          </div>
          <div className="rounded-lg bg-rose-50 dark:bg-rose-950/20 p-2.5 text-center">
            <p className="text-lg font-bold text-rose-700 dark:text-rose-400 tabular-nums">
              {metrics.totalRejected}
            </p>
            <p className="text-[10px] font-medium text-rose-600 dark:text-rose-500 uppercase tracking-wider">
              Rejected
            </p>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

/** 3. Memory Monitor */
function MemoryMonitor({ memory, error }: { memory: MemoryData | null; error: boolean }) {
  return (
    <Card className="border-l-4 border-l-cyan-500">
      <CardHeader className="pb-2">
        <div className="flex items-center gap-2">
          <Cpu className="h-4 w-4 text-cyan-600 dark:text-cyan-400" />
          <CardTitle className="text-sm">Memory Monitor</CardTitle>
          {error && (
            <Badge variant="outline" className="text-rose-500 border-rose-300 dark:border-rose-700 text-[10px]">
              <AlertTriangle className="h-3 w-3 mr-1" />
              Error
            </Badge>
          )}
        </div>
        <CardDescription className="text-xs">
          Server process memory (refreshed every 3s)
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 pt-0">
        {memory ? (
          <>
            {/* Heap utilization bar */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-muted-foreground">
                  Heap Utilization
                </span>
                <span className={`text-xs font-bold tabular-nums ${
                  memory.heapUtilization < 60 ? "text-emerald-600 dark:text-emerald-400"
                    : memory.heapUtilization < 80 ? "text-amber-600 dark:text-amber-400"
                    : "text-rose-600 dark:text-rose-400"
                }`}>
                  {memory.heapUtilization}%
                </span>
              </div>
              <div className="relative h-2.5 w-full overflow-hidden rounded-full bg-muted">
                <div
                  className={`h-full rounded-full transition-all duration-500 ${getHeapColor(memory.heapUtilization)}`}
                  style={{ width: `${memory.heapUtilization}%` }}
                />
              </div>
            </div>

            {/* Memory stats grid */}
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-0.5">
                <p className="text-[10px] font-medium text-muted-foreground uppercase tracking-wider">
                  RSS
                </p>
                <p className="text-sm font-semibold tabular-nums">{memory.rss}</p>
              </div>
              <div className="space-y-0.5">
                <p className="text-[10px] font-medium text-muted-foreground uppercase tracking-wider">
                  Heap Used
                </p>
                <p className="text-sm font-semibold tabular-nums">{memory.heapUsed}</p>
              </div>
              <div className="space-y-0.5">
                <p className="text-[10px] font-medium text-muted-foreground uppercase tracking-wider">
                  Heap Total
                </p>
                <p className="text-sm font-semibold tabular-nums">{memory.heapTotal}</p>
              </div>
              <div className="space-y-0.5">
                <p className="text-[10px] font-medium text-muted-foreground uppercase tracking-wider">
                  External
                </p>
                <p className="text-sm font-semibold tabular-nums">{memory.external}</p>
              </div>
            </div>
          </>
        ) : (
          <div className="space-y-3">
            <Skeleton className="h-2.5 w-full rounded-full" />
            <div className="grid grid-cols-2 gap-3">
              <Skeleton className="h-5 w-20" />
              <Skeleton className="h-5 w-20" />
              <Skeleton className="h-5 w-20" />
              <Skeleton className="h-5 w-20" />
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

/** 4. Section Load State Grid */
function SectionLoadStateGrid({ sections }: { sections: ScheduledSection[] }) {
  const sortedSections = [...sections].sort((a, b) => {
    const priorityOrder: Record<UISchedulerPriority, number> = {
      critical: 0,
      high: 1,
      normal: 2,
      low: 3,
    };
    if (priorityOrder[a.priority] !== priorityOrder[b.priority]) {
      return priorityOrder[a.priority] - priorityOrder[b.priority];
    }
    return a.label.localeCompare(b.label);
  });

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-center gap-2">
          <Layers className="h-4 w-4 text-muted-foreground" />
          <CardTitle className="text-sm">Section Load States</CardTitle>
        </div>
        <CardDescription className="text-xs">
          All {sections.length} registered dashboard sections
        </CardDescription>
      </CardHeader>
      <CardContent className="pt-0">
        <div className="max-h-[480px] overflow-y-auto rounded-md border">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="text-xs font-semibold">Section</TableHead>
                <TableHead className="text-xs font-semibold text-center">Priority</TableHead>
                <TableHead className="text-xs font-semibold text-center">State</TableHead>
                <TableHead className="text-xs font-semibold text-right">Size</TableHead>
                <TableHead className="text-xs font-semibold text-right">Load Time</TableHead>
                <TableHead className="text-xs font-semibold text-center">Prefetched</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {sortedSections.map((section) => {
                const loadTime =
                  section.loadCompletedAt && section.loadStartedAt
                    ? section.loadCompletedAt - section.loadStartedAt
                    : null;

                return (
                  <TableRow key={section.key}>
                    <TableCell className="font-medium text-xs py-2">
                      {section.label}
                    </TableCell>
                    <TableCell className="text-center py-2">
                      <Badge
                        variant="outline"
                        className={`text-[10px] px-1.5 py-0 ${getPriorityBadgeStyle(section.priority)}`}
                      >
                        {section.priority}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-center py-2">
                      <Badge
                        variant="outline"
                        className={`text-[10px] px-1.5 py-0 ${getStateBadgeStyle(section.state)}`}
                      >
                        {section.state}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right tabular-nums text-xs text-muted-foreground py-2">
                      {section.estimatedSizeLines.toLocaleString()} L
                    </TableCell>
                    <TableCell className="text-right tabular-nums text-xs py-2">
                      {loadTime !== null ? (
                        <span className={
                          loadTime > 2000 ? "text-amber-600 dark:text-amber-400" : "text-foreground"
                        }>
                          {loadTime}ms
                        </span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell className="text-center text-xs py-2">
                      {section.wasPrefetched ? (
                        <span className="text-emerald-600 dark:text-emerald-400 font-medium">Yes</span>
                      ) : (
                        <span className="text-muted-foreground">No</span>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      </CardContent>
    </Card>
  );
}

/** 5. Priority Distribution */
function PriorityDistribution() {
  const priorityBreakdown = getSectionsByPriority();
  const maxCount = Math.max(
    priorityBreakdown.critical.length,
    priorityBreakdown.high.length,
    priorityBreakdown.normal.length,
    priorityBreakdown.low.length
  );

  const priorities: { key: UISchedulerPriority; label: string; colorClass: string; bgClass: string; count: number }[] = [
    { key: "critical", label: "Critical", colorClass: "bg-rose-500", bgClass: "bg-rose-100 dark:bg-rose-900/30", count: priorityBreakdown.critical.length },
    { key: "high", label: "High", colorClass: "bg-amber-500", bgClass: "bg-amber-100 dark:bg-amber-900/30", count: priorityBreakdown.high.length },
    { key: "normal", label: "Normal", colorClass: "bg-teal-500", bgClass: "bg-teal-100 dark:bg-teal-900/30", count: priorityBreakdown.normal.length },
    { key: "low", label: "Low", colorClass: "bg-slate-400", bgClass: "bg-slate-100 dark:bg-slate-800/30", count: priorityBreakdown.low.length },
  ];

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-center gap-2">
          <Timer className="h-4 w-4 text-muted-foreground" />
          <CardTitle className="text-sm">Priority Distribution</CardTitle>
        </div>
        <CardDescription className="text-xs">
          Section allocation across priority tiers
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 pt-0">
        {priorities.map((p) => {
          const widthPct = maxCount > 0 ? (p.count / maxCount) * 100 : 0;
          return (
            <div key={p.key} className="space-y-1">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className={`h-2.5 w-2.5 rounded-full ${p.colorClass}`} />
                  <span className="text-xs font-medium">{p.label}</span>
                </div>
                <span className="text-xs font-semibold tabular-nums">
                  {p.count} section{p.count !== 1 ? "s" : ""}
                </span>
              </div>
              <div className="h-3 w-full overflow-hidden rounded-full bg-muted">
                <div
                  className={`h-full rounded-full transition-all duration-700 ${p.colorClass}`}
                  style={{ width: `${widthPct}%` }}
                />
              </div>
            </div>
          );
        })}

        {/* Summary */}
        <div className="mt-3 flex items-center gap-4 pt-3 border-t">
          <span className="text-[10px] font-medium text-muted-foreground uppercase tracking-wider">
            Total Lines Budget
          </span>
          <span className="text-xs font-bold tabular-nums">
            {priorities.reduce((sum, p) => sum + p.count, 0)} sections across 4 tiers
          </span>
        </div>
      </CardContent>
    </Card>
  );
}

/** 6. Architecture Diagram */
function ArchitectureDiagram() {
  const priorityBreakdown = getSectionsByPriority();

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-center gap-2">
          <Zap className="h-4 w-4 text-muted-foreground" />
          <CardTitle className="text-sm">Scheduler Architecture</CardTitle>
        </div>
        <CardDescription className="text-xs">
          Phoenix UI Scheduler — priority-based lazy loading pipeline
        </CardDescription>
      </CardHeader>
      <CardContent className="pt-0">
        <pre className="text-xs leading-relaxed font-mono bg-muted/50 border rounded-lg p-4 overflow-x-auto whitespace-pre text-foreground">
{`Page (Scheduler)
├── Admission Control (max ${DEFAULT_UI_SCHEDULER_CONFIG.maxConcurrentLoads} concurrent, ${DEFAULT_UI_SCHEDULER_CONFIG.maxConcurrentSizeLines.toLocaleString()} lines)
├── Priority Queue
│   ├── critical (${priorityBreakdown.critical.length} section${priorityBreakdown.critical.length !== 1 ? "s" : ""})
│   ├── high (${priorityBreakdown.high.length} sections)
│   ├── normal (${priorityBreakdown.normal.length} sections)
│   └── low (${priorityBreakdown.low.length} sections)
├── Backpressure Gate
├── Idle Prefetch (${DEFAULT_UI_SCHEDULER_CONFIG.prefetchIdleDelayMs / 1000}s delay, ${DEFAULT_UI_SCHEDULER_CONFIG.maxPrefetchPerCycle}/cycle)
└── Memory Monitor`}
        </pre>
      </CardContent>
    </Card>
  );
}

// ─── Main Component ───────────────────────────────────────────────

export default function UISchedulerDashboard() {
  const metrics = useSchedulerMetrics(2000);
  const [sections, setSections] = useState<ScheduledSection[]>([]);
  const [memory, setMemory] = useState<MemoryData | null>(null);
  const [memoryError, setMemoryError] = useState(false);

  // Refresh live section data every 2s
  useEffect(() => {
    const refresh = () => {
      const scheduler = getUIScheduler();
      setSections(scheduler.getAllSections());
    };
    refresh();
    const interval = setInterval(refresh, 2000);
    return () => clearInterval(interval);
  }, []);

  // Fetch server-side memory data every 3s
  useEffect(() => {
    const fetchMemory = async () => {
      try {
        const res = await fetch("/api/platform/memory");
        if (res.ok) {
          const data = await res.json();
          setMemory(data);
          setMemoryError(false);
        }
      } catch {
        setMemoryError(true);
      }
    };
    fetchMemory();
    const interval = setInterval(fetchMemory, 3000);
    return () => clearInterval(interval);
  }, []);

  return (
    <motion.div
      variants={containerVariants}
      initial="hidden"
      animate="visible"
      className="space-y-6"
    >
      {/* Row 1: Status / Admission / Memory */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        <motion.div variants={itemVariants}>
          <SchedulerStatusCard metrics={metrics} />
        </motion.div>
        <motion.div variants={itemVariants}>
          <AdmissionControlPanel metrics={metrics} />
        </motion.div>
        <motion.div variants={itemVariants}>
          <MemoryMonitor memory={memory} error={memoryError} />
        </motion.div>
      </div>

      {/* Row 2: Section Load State Grid (full width) */}
      <motion.div variants={itemVariants}>
        <SectionLoadStateGrid sections={sections} />
      </motion.div>

      {/* Row 3: Priority Distribution + Architecture Diagram */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <motion.div variants={itemVariants}>
          <PriorityDistribution />
        </motion.div>
        <motion.div variants={itemVariants}>
          <ArchitectureDiagram />
        </motion.div>
      </div>
    </motion.div>
  );
}
