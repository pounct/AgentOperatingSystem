"use client";

import { useState, useEffect, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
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
  Ban,
  CheckCircle,
  Timer,
  ArrowUpDown,
  Shuffle,
  AlertTriangle,
  RefreshCw,
  RotateCcw,
  ChevronDown,
  TrendingUp,
  TrendingDown,
  Minus,
  Brain,
  Activity,
  Zap,
  Eye,
  GitBranch,
  Target,
  Clock,
  Database,
  AlertCircle,
  Loader2,
  Search,
  Layers,
  Workflow,
  ShieldOff,
  Lock,
  Fingerprint,
  ShieldAlert,
  Unplug,
  Network,
  GitCompare,
  TriangleAlert,
} from "lucide-react";
import { cn } from "@/lib/utils";

// ═══════════════════════════════════════════════════════════════════════════════
// TYPES — Matching the real API response shapes from FailureIntelligenceEngine
// ═══════════════════════════════════════════════════════════════════════════════

interface IntelligenceStats {
  totalFailures: number;
  totalResolved: number;
  totalStrategyUses: number;
  strategyCount: number;
  enabledStrategies: number;
  disabledStrategies: number;
  probingStrategies: number;
  totalDecisions: number;
  activePatterns: number;
  totalPatterns: number;
  oscillationLocks: number;
  topologyChanges: number;
}

interface EffectivenessHistoryPoint {
  timestamp: number;
  rate: number;
}

interface StrategyEffectiveness {
  strategy: string;
  totalUses: number;
  successCount: number;
  failureCount: number;
  successRate: number;
  avgLatencyMs: number;
  medianLatencyMs: number;
  p95LatencyMs: number;
  trend: number; // -1 to 1, negative = degrading
  lastUsedAt: number;
  lastSuccessAt: number;
  disabled: boolean;
  disabledAt: number | null;
  disabledReason: string | null;
  cooldownMs: number;
  nextReEvalAt: number | null;
  effectivenessHistory: EffectivenessHistoryPoint[];
  disableCount: number;
  probeUses: number;
  probeSuccesses: number;
}

interface DecisionTrace {
  id: string;
  timestamp: number;
  decision: string;
  reason: string;
  evidence: Record<string, unknown>;
  component: string;
  impact: "low" | "medium" | "high";
  previousState: Record<string, unknown>;
  newState: Record<string, unknown>;
  source: "automatic" | "manual";
}

interface FailurePattern {
  id: string;
  type: string;
  description: string;
  confidence: number;
  detectedAt: number;
  components: string[];
  evidence: Record<string, unknown>;
  active: boolean;
  resolvedAt: number | null;
}

interface StructuralIssue {
  type: string;
  description: string;
  components: string[];
  severity: string;
  suggestion: string;
}

interface TopologyChange {
  id: string;
  timestamp: number;
  type: string;
  description: string;
  affectedComponents: string[];
  reason: string;
  evidence: DecisionTrace;
  reverted: boolean;
  revertedAt: number | null;
}

interface FailureRecord {
  id: string;
  timestamp: number;
  component: string;
  failureType: string;
  severity: string;
  rootCause: string;
  recoveryStrategy: string;
  outcome: string;
  latencyMs: number;
}

// ═══════════════════════════════════════════════════════════════════
// I35+I36 EPISTEMIC TYPES
// ═══════════════════════════════════════════════════════════════════

type ModelNature = "causal_graph" | "heuristic" | "statistical" | "pessimistic" | "inertial";

interface ModelPrediction {
  modelId: string;
  nature: ModelNature;
  decision: string;
  predictedOutcome: number;
  predictedLatencyMs: number;
  selfConfidence: number;
  errorHistory: number[];
  timestamp: number;
}

interface DivergenceAnalysis {
  decision: string;
  predictions: ModelPrediction[];
  divergence: number;
  mean: number;
  min: number;
  max: number;
  baseConfidence: number;
  timestamp: number;
}

interface CorrelationMatrix {
  modelIds: string[];
  correlations: number[][];
  averageCorrelation: number;
  diversityScore: number;
  timestamp: number;
}

interface EpistemicAssessment {
  decision: string;
  divergence: DivergenceAnalysis;
  correlationMatrix: CorrelationMatrix;
  baseConfidence: number;
  diversityScore: number;
  correctedConfidence: number;
  truth: {
    mean: number;
    uncertainty: number;
    label: string;
    level: "high" | "medium" | "low" | "critical";
  };
  dangerousZone: {
    isDangerous: boolean;
    conditions: string[];
    riskLevel: "safe" | "elevated" | "high" | "critical";
  };
  models: ModelPrediction[];
  timestamp: number;
}

interface EpistemicState {
  modelIds: string[];
  modelNatures: Record<string, ModelNature>;
  assessments: EpistemicAssessment[];
  globalCorrelation: CorrelationMatrix;
  globalDiversity: number;
  dangerousZoneCount: number;
  timestamp: number;
}

// ═══════════════════════════════════════════════════════════════════════════════
// CONSTANTS
// ═══════════════════════════════════════════════════════════════════════════════

const PATTERN_CONFIG: Record<
  string,
  { color: string; bg: string; icon: React.ReactNode }
> = {
  recurring_component: {
    color: "text-violet-600 dark:text-violet-400",
    bg: "bg-violet-100 dark:bg-violet-950 border-violet-200 dark:border-violet-800",
    icon: <RefreshCw className="h-3.5 w-3.5" />,
  },
  strategy_ineffective: {
    color: "text-rose-600 dark:text-rose-400",
    bg: "bg-rose-100 dark:bg-rose-950 border-rose-200 dark:border-rose-800",
    icon: <AlertCircle className="h-3.5 w-3.5" />,
  },
  cascade: {
    color: "text-orange-600 dark:text-orange-400",
    bg: "bg-orange-100 dark:bg-orange-950 border-orange-200 dark:border-orange-800",
    icon: <GitBranch className="h-3.5 w-3.5" />,
  },
  temporal_correlation: {
    color: "text-amber-600 dark:text-amber-400",
    bg: "bg-amber-100 dark:bg-amber-950 border-amber-200 dark:border-amber-800",
    icon: <Clock className="h-3.5 w-3.5" />,
  },
  structural_dependency: {
    color: "text-red-600 dark:text-red-400",
    bg: "bg-red-100 dark:bg-red-950 border-red-200 dark:border-red-800",
    icon: <Layers className="h-3.5 w-3.5" />,
  },
};

const DECISION_ICON_MAP: Record<string, React.ReactNode> = {
  disable_strategy: <Ban className="h-3.5 w-3.5" />,
  enable_strategy: <CheckCircle className="h-3.5 w-3.5" />,
  adjust_timeout: <Timer className="h-3.5 w-3.5" />,
  reorder_execution: <ArrowUpDown className="h-3.5 w-3.5" />,
  propose_topology_change: <GitBranch className="h-3.5 w-3.5" />,
  lock_oscillation: <Lock className="h-3.5 w-3.5" />,
  re_evaluate_probe: <Shuffle className="h-3.5 w-3.5" />,
  escalate_pattern: <AlertTriangle className="h-3.5 w-3.5" />,
};

const FAILURE_TYPE_COLORS: Record<string, string> = {
  TRANSIENT: "bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-800",
  RESOURCE: "bg-orange-500/15 text-orange-700 dark:text-orange-300 border-orange-200 dark:border-orange-800",
  LOGIC: "bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800",
  DEPENDENCY: "bg-violet-500/15 text-violet-700 dark:text-violet-300 border-violet-200 dark:border-violet-800",
  TIMEOUT: "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800",
};

const SEVERITY_BADGE_COLORS: Record<string, string> = {
  critical: "bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800",
  high: "bg-orange-500/15 text-orange-700 dark:text-orange-300 border-orange-200 dark:border-orange-800",
  medium: "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800",
  low: "bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800",
};

const OUTCOME_COLORS: Record<string, string> = {
  SUCCESS: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800",
  success: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800",
  FAILURE: "bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800",
  failure: "bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800",
  PENDING: "bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800",
  pending: "bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800",
};

const TOPOLOGY_TYPE_COLORS: Record<string, string> = {
  decouple: "text-sky-600 dark:text-sky-400",
  isolate: "text-orange-600 dark:text-orange-400",
  reroute: "text-emerald-600 dark:text-emerald-400",
  reorder: "text-violet-600 dark:text-violet-400",
  disable_temp: "text-rose-600 dark:text-rose-400",
};

const STRUCTURAL_SEVERITY_COLORS: Record<string, string> = {
  high: "bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800",
  medium: "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800",
  low: "bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800",
};

const MODEL_DISPLAY: Record<string, { label: string; icon: React.ReactNode; color: string }> = {
  causal_graph: { label: "Causal", icon: <GitBranch className="h-3.5 w-3.5" />, color: "text-violet-500" },
  heuristic: { label: "Heuristic", icon: <Zap className="h-3.5 w-3.5" />, color: "text-amber-500" },
  statistical: { label: "Stats", icon: <Activity className="h-3.5 w-3.5" />, color: "text-sky-500" },
  pessimistic: { label: "Pessimist", icon: <ShieldOff className="h-3.5 w-3.5" />, color: "text-rose-500" },
  inertial: { label: "Inertial", icon: <Minus className="h-3.5 w-3.5" />, color: "text-slate-400" },
};

const RISK_COLORS: Record<string, string> = {
  safe: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800",
  elevated: "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800",
  high: "bg-orange-500/15 text-orange-700 dark:text-orange-300 border-orange-200 dark:border-orange-800",
  critical: "bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800",
};

const TRUTH_COLORS: Record<string, string> = {
  high: "text-emerald-600 dark:text-emerald-400",
  medium: "text-amber-600 dark:text-amber-400",
  low: "text-orange-600 dark:text-orange-400",
  critical: "text-rose-600 dark:text-rose-400",
};

function correlationHeatColor(corr: number): string {
  const abs = Math.abs(corr);
  if (abs < 0.2) return "bg-emerald-500/30 text-emerald-700 dark:text-emerald-300";
  if (abs < 0.5) return "bg-amber-500/30 text-amber-700 dark:text-amber-300";
  return "bg-rose-500/30 text-rose-700 dark:text-rose-300";
}

// ═══════════════════════════════════════════════════════════════════════════════
// EPISTEMIC CONSTANTS
// ═══════════════════════════════════════════════════════════════════════════════

const MODEL_DISPLAY: Record<string, { label: string; icon: React.ReactNode; color: string }> = {
  causal_graph: { label: "Causal", icon: <GitBranch className="h-3.5 w-3.5" />, color: "text-violet-500" },
  heuristic: { label: "Heuristic", icon: <Zap className="h-3.5 w-3.5" />, color: "text-amber-500" },
  statistical: { label: "Stats", icon: <Activity className="h-3.5 w-3.5" />, color: "text-sky-500" },
  pessimistic: { label: "Pessimist", icon: <ShieldOff className="h-3.5 w-3.5" />, color: "text-rose-500" },
  inertial: { label: "Inertial", icon: <Minus className="h-3.5 w-3.5" />, color: "text-slate-400" },
};

const RISK_COLORS: Record<string, string> = {
  safe: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800",
  elevated: "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800",
  high: "bg-orange-500/15 text-orange-700 dark:text-orange-300 border-orange-200 dark:border-orange-800",
  critical: "bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800",
};

const TRUTH_COLORS: Record<string, string> = {
  high: "text-emerald-600 dark:text-emerald-400",
  medium: "text-amber-600 dark:text-amber-400",
  low: "text-orange-600 dark:text-orange-400",
  critical: "text-rose-600 dark:text-rose-400",
};

// ═══════════════════════════════════════════════════════════════════════════════
// ANIMATION VARIANTS
// ═══════════════════════════════════════════════════════════════════════════════

const cardVariants = {
  hidden: { opacity: 0, y: 12 },
  visible: (i: number) => ({
    opacity: 1,
    y: 0,
    transition: { delay: i * 0.06, duration: 0.35, ease: "easeOut" },
  }),
  exit: { opacity: 0, y: -8, transition: { duration: 0.2 } },
};

const fadeVariant = {
  hidden: { opacity: 0 },
  visible: { opacity: 1, transition: { duration: 0.3 } },
  exit: { opacity: 0, transition: { duration: 0.15 } },
};

// ═══════════════════════════════════════════════════════════════════════════════
// HELPERS
// ═══════════════════════════════════════════════════════════════════════════════

function relativeTime(ts: number): string {
  const diff = Date.now() - ts;
  if (diff < 60_000) return `${Math.floor(diff / 1000)}s ago`;
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`;
  return `${Math.floor(diff / 86_400_000)}d ago`;
}

function successRateColor(rate: number): string {
  if (rate >= 0.6) return "bg-emerald-500";
  if (rate >= 0.3) return "bg-amber-500";
  return "bg-rose-500";
}

function successRateTextColor(rate: number): string {
  if (rate >= 0.6) return "text-emerald-600 dark:text-emerald-400";
  if (rate >= 0.3) return "text-amber-600 dark:text-amber-400";
  return "text-rose-600 dark:text-rose-400";
}

/** Derive strategy status from the real API fields */
function getStrategyStatus(s: StrategyEffectiveness): {
  status: "active" | "probe" | "disabled" | "cooling_down";
  label: string;
  color: string;
} {
  const now = Date.now();
  if (s.disabled && s.nextReEvalAt !== null && now >= s.nextReEvalAt) {
    return { status: "probe", label: "PROBE", color: "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800" };
  }
  if (s.disabled && s.nextReEvalAt !== null && now < s.nextReEvalAt) {
    const remaining = Math.max(0, Math.ceil((s.nextReEvalAt - now) / 1000));
    return {
      status: "cooling_down",
      label: `COOLING (${remaining}s)`,
      color: "bg-orange-500/15 text-orange-700 dark:text-orange-300 border-orange-200 dark:border-orange-800",
    };
  }
  if (s.disabled) {
    return { status: "disabled", label: "DISABLED", color: "bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800" };
  }
  return { status: "active", label: "ACTIVE", color: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800" };
}

function TrendIcon({ trend }: { trend: number }) {
  if (trend > 0.05) return <TrendingUp className="h-4 w-4 text-emerald-500" />;
  if (trend < -0.05) return <TrendingDown className="h-4 w-4 text-rose-500" />;
  return <Minus className="h-4 w-4 text-slate-400" />;
}

// ═══════════════════════════════════════════════════════════════════════════════
// API FETCH
// ═══════════════════════════════════════════════════════════════════════════════

async function fetchSection<T>(section: string, limit = 50): Promise<T> {
  const params = new URLSearchParams({ section, limit: String(limit) });
  const res = await fetch(`/api/platform/intelligence?${params}`);
  if (!res.ok) throw new Error(`Failed to fetch ${section}`);
  const json = await res.json();
  return json.data as T;
}

// ═══════════════════════════════════════════════════════════════════════════════
// SKELETON LOADERS
// ═══════════════════════════════════════════════════════════════════════════════

function OverviewSkeleton() {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
      {Array.from({ length: 4 }).map((_, i) => (
        <Card key={i}>
          <CardHeader className="pb-2">
            <Skeleton className="h-4 w-28" />
          </CardHeader>
          <CardContent>
            <Skeleton className="h-8 w-20 mb-2" />
            <Skeleton className="h-3 w-36" />
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

function StrategiesSkeleton() {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      {Array.from({ length: 4 }).map((_, i) => (
        <Card key={i}>
          <CardHeader className="pb-2">
            <div className="flex justify-between items-center">
              <Skeleton className="h-5 w-40" />
              <Skeleton className="h-5 w-16" />
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            <Skeleton className="h-2 w-full" />
            <div className="grid grid-cols-4 gap-2">
              {Array.from({ length: 4 }).map((_, j) => (
                <Skeleton key={j} className="h-12" />
              ))}
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

function DecisionsSkeleton() {
  return (
    <div className="space-y-2">
      {Array.from({ length: 6 }).map((_, i) => (
        <div key={i} className="flex items-start gap-3 p-3 rounded-lg bg-muted/50">
          <Skeleton className="h-8 w-8 rounded-full shrink-0" />
          <div className="flex-1 space-y-1.5">
            <Skeleton className="h-4 w-48" />
            <Skeleton className="h-3 w-full" />
          </div>
          <Skeleton className="h-3 w-16 shrink-0" />
        </div>
      ))}
    </div>
  );
}

function PatternsSkeleton() {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      {Array.from({ length: 3 }).map((_, i) => (
        <Card key={i}>
          <CardHeader className="pb-2">
            <Skeleton className="h-5 w-36" />
          </CardHeader>
          <CardContent className="space-y-3">
            <Skeleton className="h-3 w-full" />
            <Skeleton className="h-2 w-full" />
            <div className="flex gap-1">
              <Skeleton className="h-5 w-16" />
              <Skeleton className="h-5 w-20" />
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

function HistorySkeleton() {
  return (
    <div className="space-y-2">
      {Array.from({ length: 8 }).map((_, i) => (
        <div key={i} className="flex gap-2 p-2">
          {Array.from({ length: 7 }).map((_, j) => (
            <Skeleton key={j} className="h-5 flex-1" />
          ))}
        </div>
      ))}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// MINI SPARKLINE
// ═══════════════════════════════════════════════════════════════════════════════

function MiniSparkline({ history }: { history: EffectivenessHistoryPoint[] }) {
  const points = history.slice(-10);
  if (points.length === 0) return null;
  return (
    <div className="flex items-end gap-0.5 h-8 mt-2">
      {points.map((pt, i) => {
        const h = Math.max(pt.rate * 32, 4);
        return (
          <motion.div
            key={i}
            initial={{ height: 0 }}
            animate={{ height: h }}
            transition={{ delay: i * 0.04, duration: 0.25 }}
            className={cn("w-2 rounded-sm flex-shrink-0", successRateColor(pt.rate))}
            title={`${(pt.rate * 100).toFixed(0)}%`}
          />
        );
      })}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// STRATEGY CARD
// ═══════════════════════════════════════════════════════════════════════════════

function StrategyCard({ s }: { s: StrategyEffectiveness }) {
  const [expanded, setExpanded] = useState(false);
  const statusInfo = getStrategyStatus(s);
  const uses = s.successCount + s.failureCount;

  return (
    <motion.div variants={cardVariants} initial="hidden" animate="visible" exit="exit" layout>
      <Card className="overflow-hidden">
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <CardTitle className="text-sm font-semibold truncate max-w-[260px]">
              {s.strategy}
            </CardTitle>
            <Badge variant="outline" className={cn("text-[10px]", statusInfo.color)}>
              {statusInfo.status === "cooling_down" && (
                <Timer className="h-3 w-3 mr-1 animate-pulse" />
              )}
              {statusInfo.label}
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          {/* Success rate bar */}
          <div className="space-y-1">
            <div className="flex items-center justify-between text-xs">
              <span className="text-muted-foreground">Success Rate</span>
              <span className={cn("font-bold", successRateTextColor(s.successRate))}>
                {(s.successRate * 100).toFixed(1)}%
              </span>
            </div>
            <div className="h-2 bg-muted rounded-full overflow-hidden">
              <motion.div
                className={cn("h-full rounded-full", successRateColor(s.successRate))}
                initial={{ width: 0 }}
                animate={{ width: `${s.successRate * 100}%` }}
                transition={{ duration: 0.6, ease: "easeOut" }}
              />
            </div>
          </div>

          {/* Metrics grid */}
          <div className="grid grid-cols-4 gap-2 text-center">
            <div>
              <p className="text-xs text-muted-foreground">Uses</p>
              <p className="text-sm font-semibold">
                <span className="text-emerald-500">{s.successCount}</span>
                <span className="text-muted-foreground">/</span>
                <span className="text-rose-500">{s.failureCount}</span>
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Avg</p>
              <p className="text-sm font-semibold">{s.avgLatencyMs.toFixed(0)}ms</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">P95</p>
              <p className="text-sm font-semibold">{s.p95LatencyMs.toFixed(0)}ms</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Trend</p>
              <div className="flex justify-center">
                <TrendIcon trend={s.trend} />
              </div>
            </div>
          </div>

          {/* Disabled reason */}
          {s.disabled && s.disabledReason && (
            <div className="flex items-start gap-1.5 text-xs text-rose-600 dark:text-rose-400 bg-rose-500/5 rounded px-2 py-1.5">
              <ShieldOff className="h-3 w-3 mt-0.5 shrink-0" />
              <span className="truncate">{s.disabledReason}</span>
            </div>
          )}

          {/* Cooldown remaining */}
          {s.disabled && s.nextReEvalAt !== null && Date.now() < s.nextReEvalAt && (
            <div className="flex items-center gap-1.5 text-xs text-orange-600 dark:text-orange-400">
              <Timer className="h-3 w-3" />
              Cooldown: {Math.max(0, Math.ceil((s.nextReEvalAt - Date.now()) / 1000))}s remaining
            </div>
          )}

          {/* Probe progress */}
          {s.disabled && s.nextReEvalAt !== null && Date.now() >= s.nextReEvalAt && (
            <div className="flex items-center gap-2 text-xs text-amber-600 dark:text-amber-400">
              <Shuffle className="h-3 w-3" />
              <span>Probe: {s.probeSuccesses}/{s.probeUses} successes</span>
            </div>
          )}

          {/* Expandable sparkline */}
          <Collapsible open={expanded} onOpenChange={setExpanded}>
            <CollapsibleTrigger asChild>
              <Button variant="ghost" size="sm" className="w-full text-xs h-7 gap-1">
                <ChevronDown
                  className={cn("h-3 w-3 transition-transform", expanded && "rotate-180")}
                />
                {expanded ? "Hide" : "Show"} History
              </Button>
            </CollapsibleTrigger>
            <CollapsibleContent>
              {s.effectivenessHistory.length > 0 ? (
                <MiniSparkline history={s.effectivenessHistory} />
              ) : (
                <p className="text-xs text-muted-foreground py-1">No history data</p>
              )}
            </CollapsibleContent>
          </Collapsible>
        </CardContent>
      </Card>
    </motion.div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// DECISION ROW
// ═══════════════════════════════════════════════════════════════════════════════

function DecisionRow({ decision }: { decision: DecisionTrace }) {
  const [showEvidence, setShowEvidence] = useState(false);
  const icon = DECISION_ICON_MAP[decision.decision] ?? <Activity className="h-3.5 w-3.5" />;

  const impactColor =
    decision.impact === "high"
      ? "bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800"
      : decision.impact === "medium"
        ? "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800"
        : "bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800";

  const sourceColor =
    decision.source === "automatic"
      ? "bg-violet-500/15 text-violet-700 dark:text-violet-300 border-violet-200 dark:border-violet-800"
      : "bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-800";

  return (
    <motion.div
      variants={cardVariants}
      initial="hidden"
      animate="visible"
      exit="exit"
      className="rounded-lg border bg-card p-3"
    >
      <div className="flex items-start gap-3">
        <div className="flex items-center justify-center h-8 w-8 rounded-full bg-muted shrink-0">
          {icon}
        </div>

        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap mb-1">
            <span className="text-sm font-medium">{decision.decision.replace(/_/g, " ")}</span>
            <Badge variant="outline" className={cn("text-[10px] px-1.5 py-0", impactColor)}>
              {decision.impact}
            </Badge>
            <Badge variant="outline" className={cn("text-[10px] px-1.5 py-0", sourceColor)}>
              {decision.source}
            </Badge>
            {decision.impact === "high" && (
              <motion.span
                animate={{ opacity: [1, 0.4, 1] }}
                transition={{ repeat: Infinity, duration: 2 }}
                className="h-2 w-2 rounded-full bg-rose-500"
              />
            )}
          </div>
          <p className="text-xs text-muted-foreground truncate">{decision.reason}</p>
          <p className="text-[10px] text-muted-foreground mt-0.5">
            Component: <span className="font-medium">{decision.component}</span>
          </p>
        </div>

        <span className="text-[10px] text-muted-foreground whitespace-nowrap shrink-0">
          {relativeTime(decision.timestamp)}
        </span>
      </div>

      {/* Collapsible evidence */}
      {decision.evidence && Object.keys(decision.evidence).length > 0 && (
        <Collapsible open={showEvidence} onOpenChange={setShowEvidence}>
          <CollapsibleTrigger asChild>
            <Button variant="ghost" size="sm" className="w-full text-xs h-6 mt-1 gap-1">
              <ChevronDown
                className={cn("h-3 w-3 transition-transform", showEvidence && "rotate-180")}
              />
              Evidence
            </Button>
          </CollapsibleTrigger>
          <CollapsibleContent>
            <pre className="mt-1 text-[10px] bg-muted p-2 rounded-md overflow-x-auto max-h-40 overflow-y-auto font-mono leading-relaxed">
              {JSON.stringify(decision.evidence, null, 2)}
            </pre>
          </CollapsibleContent>
        </Collapsible>
      )}
    </motion.div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// PATTERN CARD
// ═══════════════════════════════════════════════════════════════════════════════

function PatternCard({ pattern }: { pattern: FailurePattern }) {
  const [showEvidence, setShowEvidence] = useState(false);
  const config = PATTERN_CONFIG[pattern.type] ?? PATTERN_CONFIG.recurring_component;

  return (
    <motion.div variants={cardVariants} initial="hidden" animate="visible" exit="exit">
      <Card className={cn("border", config.bg)}>
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2">
              {config.icon}
              <CardTitle className={cn("text-sm font-semibold", config.color)}>
                {pattern.type.replace(/_/g, " ").toUpperCase()}
              </CardTitle>
            </div>
            <div className="flex items-center gap-1.5">
              {pattern.active && (
                <motion.span
                  animate={{ opacity: [1, 0.4, 1] }}
                  transition={{ repeat: Infinity, duration: 2 }}
                  className="h-2 w-2 rounded-full bg-emerald-500"
                />
              )}
              <Badge variant="outline" className={cn("text-[10px]", config.color, config.bg)}>
                {pattern.confidence >= 0.8 ? "HIGH" : pattern.confidence >= 0.5 ? "MED" : "LOW"} CONF
              </Badge>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-xs text-muted-foreground">{pattern.description}</p>

          {/* Confidence bar */}
          <div className="space-y-1">
            <div className="flex justify-between text-[10px] text-muted-foreground">
              <span>Confidence</span>
              <span>{(pattern.confidence * 100).toFixed(0)}%</span>
            </div>
            <Progress value={pattern.confidence * 100} className="h-1.5" />
          </div>

          {/* Components */}
          <div className="flex flex-wrap gap-1">
            {pattern.components.map((comp) => (
              <Badge key={comp} variant="secondary" className="text-[10px] px-1.5 py-0">
                {comp}
              </Badge>
            ))}
          </div>

          <p className="text-[10px] text-muted-foreground">
            Detected {relativeTime(pattern.detectedAt)}
          </p>

          {/* Evidence */}
          {pattern.evidence && Object.keys(pattern.evidence).length > 0 && (
            <Collapsible open={showEvidence} onOpenChange={setShowEvidence}>
              <CollapsibleTrigger asChild>
                <Button variant="ghost" size="sm" className="w-full text-xs h-6 gap-1">
                  <ChevronDown
                    className={cn("h-3 w-3 transition-transform", showEvidence && "rotate-180")}
                  />
                  Evidence
                </Button>
              </CollapsibleTrigger>
              <CollapsibleContent>
                <pre className="mt-1 text-[10px] bg-muted/60 p-2 rounded-md overflow-x-auto max-h-32 overflow-y-auto font-mono leading-relaxed">
                  {JSON.stringify(pattern.evidence, null, 2)}
                </pre>
              </CollapsibleContent>
            </Collapsible>
          )}
        </CardContent>
      </Card>
    </motion.div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// TOPOLOGY CARD
// ═══════════════════════════════════════════════════════════════════════════════

function TopologyCard({ change }: { change: TopologyChange }) {
  const [showDetails, setShowDetails] = useState(false);
  const typeColor = TOPOLOGY_TYPE_COLORS[change.type] ?? "text-slate-600 dark:text-slate-400";

  return (
    <motion.div variants={cardVariants} initial="hidden" animate="visible" exit="exit">
      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2">
              <Workflow className="h-4 w-4 text-orange-500" />
              <CardTitle className={cn("text-sm font-semibold", typeColor)}>
                {change.type.replace(/_/g, " ").toUpperCase()}
              </CardTitle>
            </div>
            {change.reverted && (
              <Badge variant="outline" className="text-[10px] text-rose-600 dark:text-rose-400 border-rose-200 dark:border-rose-800">
                REVERTED
              </Badge>
            )}
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-xs text-muted-foreground">{change.description}</p>

          {/* Affected components */}
          <div>
            <p className="text-[10px] text-muted-foreground uppercase tracking-wider mb-1">Affected Components</p>
            <div className="flex flex-wrap gap-1">
              {change.affectedComponents.map((comp) => (
                <Badge key={comp} variant="secondary" className="text-[10px] px-1.5 py-0">
                  {comp}
                </Badge>
              ))}
            </div>
          </div>

          {/* Reason */}
          {change.reason && (
            <div>
              <p className="text-[10px] text-muted-foreground uppercase tracking-wider mb-1">Reason</p>
              <p className="text-xs">{change.reason}</p>
            </div>
          )}

          {/* Expandable evidence */}
          <Collapsible open={showDetails} onOpenChange={setShowDetails}>
            <CollapsibleTrigger asChild>
              <Button variant="ghost" size="sm" className="w-full text-xs h-6 gap-1">
                <ChevronDown className={cn("h-3 w-3 transition-transform", showDetails && "rotate-180")} />
                Decision Trace
              </Button>
            </CollapsibleTrigger>
            <CollapsibleContent>
              <div className="mt-1 space-y-1 text-[10px] bg-muted p-2 rounded-md">
                <p><span className="text-muted-foreground">Decision:</span> {change.evidence.decision}</p>
                <p><span className="text-muted-foreground">Reason:</span> {change.evidence.reason}</p>
                <p className="text-muted-foreground">{relativeTime(change.evidence.timestamp)}</p>
              </div>
            </CollapsibleContent>
          </Collapsible>

          <Button variant="outline" size="sm" className="w-full text-xs" disabled>
            <Eye className="h-3 w-3 mr-1" />
            Review Action
          </Button>
        </CardContent>
      </Card>
    </motion.div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// STRUCTURAL ISSUE CARD
// ═══════════════════════════════════════════════════════════════════════════════

function StructuralIssueCard({ issue }: { issue: StructuralIssue }) {
  const sevColor = STRUCTURAL_SEVERITY_COLORS[issue.severity] ?? STRUCTURAL_SEVERITY_COLORS.low;

  return (
    <motion.div variants={cardVariants} initial="hidden" animate="visible" exit="exit">
      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-orange-500" />
              <CardTitle className="text-sm font-semibold">
                {issue.type.replace(/_/g, " ").toUpperCase()}
              </CardTitle>
            </div>
            <Badge variant="outline" className={cn("text-[10px] px-1.5 py-0", sevColor)}>
              {issue.severity.toUpperCase()}
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-xs text-muted-foreground">{issue.description}</p>

          <div className="flex flex-wrap gap-1">
            {issue.components.map((comp) => (
              <Badge key={comp} variant="secondary" className="text-[10px] px-1.5 py-0">
                {comp}
              </Badge>
            ))}
          </div>

          {issue.suggestion && (
            <div className="p-2 bg-emerald-500/5 rounded border border-emerald-200/50 dark:border-emerald-800/50">
              <p className="text-[10px] text-muted-foreground uppercase tracking-wider mb-0.5">Suggestion</p>
              <p className="text-xs text-emerald-700 dark:text-emerald-400">{issue.suggestion}</p>
            </div>
          )}
        </CardContent>
      </Card>
    </motion.div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// MAIN COMPONENT
// ═══════════════════════════════════════════════════════════════════════════════

export function FailureIntelligence() {
  // Data state
  const [stats, setStats] = useState<IntelligenceStats | null>(null);
  const [strategies, setStrategies] = useState<StrategyEffectiveness[]>([]);
  const [decisions, setDecisions] = useState<DecisionTrace[]>([]);
  const [patterns, setPatterns] = useState<FailurePattern[]>([]);
  const [structuralIssues, setStructuralIssues] = useState<StructuralIssue[]>([]);
  const [topologyChanges, setTopologyChanges] = useState<TopologyChange[]>([]);
  const [failures, setFailures] = useState<FailureRecord[]>([]);
  const [epistemicState, setEpistemicState] = useState<EpistemicState | null>(null);

  // UI state
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState("strategies");
  const [lastRefresh, setLastRefresh] = useState<number>(Date.now());

  const fetchData = useCallback(async () => {
    try {
      setError(null);
      const results = await Promise.allSettled([
        fetchSection<IntelligenceStats>("stats"),
        fetchSection<StrategyEffectiveness[]>("strategies"),
        fetchSection<DecisionTrace[]>("decisions"),
        fetchSection<FailurePattern[]>("patterns"),
        fetchSection<StructuralIssue[]>("structural"),
        fetchSection<TopologyChange[]>("topology"),
        fetchSection<FailureRecord[]>("failures"),
        fetchSection<EpistemicState>("epistemic"),
      ]);

      if (results[0].status === "fulfilled") setStats(results[0].value);
      if (results[1].status === "fulfilled") setStrategies(results[1].value);
      if (results[2].status === "fulfilled") setDecisions(results[2].value);
      if (results[3].status === "fulfilled") setPatterns(results[3].value);
      if (results[4].status === "fulfilled") setStructuralIssues(results[4].value);
      if (results[5].status === "fulfilled") setTopologyChanges(results[5].value);
      if (results[6].status === "fulfilled") setFailures(results[6].value);
      if (results[7].status === "fulfilled") setEpistemicState(results[7].value);

      // Only show error if the primary stats call failed
      if (results[0].status === "rejected") {
        setError("Unable to connect to the intelligence engine");
      }

      setLastRefresh(Date.now());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unknown error");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
    const interval = setInterval(fetchData, 8000);
    return () => clearInterval(interval);
  }, [fetchData]);

  const refetch = useCallback(() => {
    setLoading(true);
    fetchData();
  }, [fetchData]);

  // ─── Error State ─────────────────────────────────────────────────────────

  if (error && !stats) {
    return (
      <div className="flex flex-col items-center justify-center py-20 gap-4">
        <AlertTriangle className="h-12 w-12 text-rose-500" />
        <div className="text-center">
          <h3 className="text-lg font-semibold">Intelligence Engine Unavailable</h3>
          <p className="text-sm text-muted-foreground mt-1">{error}</p>
        </div>
        <Button onClick={refetch} variant="outline">
          <RefreshCw className="h-4 w-4 mr-2" />
          Retry
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* ─── Header ──────────────────────────────────────────────────────── */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-2xl font-bold flex items-center gap-2">
              <Brain className="h-6 w-6 text-violet-500" />
              Failure Intelligence
            </h2>
            <Badge className="bg-violet-500/15 text-violet-700 dark:text-violet-300 border-violet-200 dark:border-violet-800 text-xs">
              <Zap className="h-3 w-3 mr-1" />
              Engine
            </Badge>
          </div>
          <p className="text-muted-foreground text-sm">
            Pattern detection, strategy optimization &amp; structural adaptation
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-[10px] text-muted-foreground hidden sm:inline">
            Updated {relativeTime(lastRefresh)}
          </span>
          <Button variant="outline" size="sm" onClick={refetch}>
            <RefreshCw className={cn("h-4 w-4 mr-1", loading && "animate-spin")} />
            Refresh
          </Button>
        </div>
      </div>

      {/* ─── Section 1: Overview Stats Grid ──────────────────────────────── */}
      {loading && !stats ? (
        <OverviewSkeleton />
      ) : stats ? (
        <motion.div
          variants={fadeVariant}
          initial="hidden"
          animate="visible"
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4"
        >
          {/* Total Failures */}
          <motion.div variants={cardVariants} initial="hidden" animate="visible" custom={0}>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-1.5">
                  <Database className="h-3.5 w-3.5" />
                  Total Failures
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="flex items-end gap-2">
                  <span className="text-2xl font-bold">{stats.totalFailures}</span>
                  {stats.totalResolved > 0 && (
                    <span className="text-xs text-emerald-500 mb-1">
                      {stats.totalResolved} resolved
                    </span>
                  )}
                </div>
                <p className="text-xs text-muted-foreground mt-1">
                  {stats.totalFailures === 0
                    ? "No failures recorded"
                    : `${stats.totalStrategyUses} recovery attempts`}
                </p>
              </CardContent>
            </Card>
          </motion.div>

          {/* Active Patterns */}
          <motion.div variants={cardVariants} initial="hidden" animate="visible" custom={1}>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-1.5">
                  <Search className="h-3.5 w-3.5" />
                  Active Patterns
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="flex items-end gap-2">
                  <span className="text-2xl font-bold">{stats.activePatterns}</span>
                  {stats.activePatterns > 0 && (
                    <motion.span
                      animate={{ opacity: [1, 0.4, 1] }}
                      transition={{ repeat: Infinity, duration: 2 }}
                    >
                      <AlertTriangle className={cn(
                        "h-4 w-4",
                        stats.activePatterns >= 3 ? "text-rose-500" :
                        stats.activePatterns >= 1 ? "text-orange-500" : "text-amber-400"
                      )} />
                    </motion.span>
                  )}
                </div>
                <p className="text-xs text-muted-foreground mt-1">
                  {stats.activePatterns === 0
                    ? "No patterns detected"
                    : `${stats.totalPatterns} total (lifetime)`}
                </p>
              </CardContent>
            </Card>
          </motion.div>

          {/* Strategy Adaptations */}
          <motion.div variants={cardVariants} initial="hidden" animate="visible" custom={2}>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-1.5">
                  <Target className="h-3.5 w-3.5" />
                  Strategy Adaptations
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="flex items-end gap-1">
                  <span className="text-2xl font-bold text-rose-500">
                    {stats.disabledStrategies}
                  </span>
                  <span className="text-sm text-muted-foreground mb-0.5">
                    / {stats.strategyCount}
                  </span>
                </div>
                <div className="flex gap-2 mt-1 text-[10px] text-muted-foreground">
                  <span className="text-emerald-500">{stats.enabledStrategies} active</span>
                  {stats.probingStrategies > 0 && (
                    <span className="text-amber-500">{stats.probingStrategies} probing</span>
                  )}
                </div>
              </CardContent>
            </Card>
          </motion.div>

          {/* Decision Audit Trail */}
          <motion.div variants={cardVariants} initial="hidden" animate="visible" custom={3}>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-1.5">
                  <Activity className="h-3.5 w-3.5" />
                  Audit Trail
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="flex items-end gap-2">
                  <span className="text-2xl font-bold">{stats.totalDecisions}</span>
                  {stats.oscillationLocks > 0 && (
                    <Badge variant="outline" className="text-[10px] text-orange-500 border-orange-200 dark:border-orange-800">
                      {stats.oscillationLocks} locks
                    </Badge>
                  )}
                </div>
                <p className="text-xs text-muted-foreground mt-1">
                  {stats.topologyChanges > 0
                    ? `${stats.topologyChanges} topology proposals`
                    : "Full decision history"}
                </p>
              </CardContent>
            </Card>
          </motion.div>
        </motion.div>
      ) : null}

      {/* ─── Section 2–6: Tabs ──────────────────────────────────────────── */}
      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList className="flex-wrap">
          <TabsTrigger value="strategies" className="text-xs">
            Strategies
          </TabsTrigger>
          <TabsTrigger value="decisions" className="text-xs">
            Decisions
          </TabsTrigger>
          <TabsTrigger value="patterns" className="text-xs">
            Patterns
          </TabsTrigger>
          <TabsTrigger value="structural" className="text-xs">
            Structural
          </TabsTrigger>
          <TabsTrigger value="history" className="text-xs">
            History
          </TabsTrigger>
          <TabsTrigger value="epistemic" className="text-xs">
            Epistemic
          </TabsTrigger>
        </TabsList>

        {/* ─── Strategies Tab ───────────────────────────────────────────── */}
        <TabsContent value="strategies">
          <AnimatePresence mode="wait">
            <motion.div
              key="strategies"
              variants={fadeVariant}
              initial="hidden"
              animate="visible"
              exit="exit"
            >
              {loading && strategies.length === 0 ? (
                <StrategiesSkeleton />
              ) : strategies.length === 0 ? (
                <Card>
                  <CardContent className="py-12 text-center">
                    <Target className="h-10 w-10 text-muted-foreground mx-auto mb-3 opacity-40" />
                    <p className="text-sm text-muted-foreground">
                      No strategy data available. Start processing requests to see effectiveness.
                    </p>
                  </CardContent>
                </Card>
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  {strategies.map((s) => (
                    <StrategyCard key={s.strategy} s={s} />
                  ))}
                </div>
              )}
            </motion.div>
          </AnimatePresence>
        </TabsContent>

        {/* ─── Decisions Tab ────────────────────────────────────────────── */}
        <TabsContent value="decisions">
          <AnimatePresence mode="wait">
            <motion.div
              key="decisions"
              variants={fadeVariant}
              initial="hidden"
              animate="visible"
              exit="exit"
            >
              {loading && decisions.length === 0 ? (
                <DecisionsSkeleton />
              ) : decisions.length === 0 ? (
                <Card>
                  <CardContent className="py-12 text-center">
                    <Activity className="h-10 w-10 text-muted-foreground mx-auto mb-3 opacity-40" />
                    <p className="text-sm text-muted-foreground">
                      No decisions recorded yet. The intelligence engine is monitoring...
                    </p>
                  </CardContent>
                </Card>
              ) : (
                <ScrollArea className="max-h-[600px]">
                  <div className="space-y-2 pr-2">
                    {decisions.map((d) => (
                      <DecisionRow key={d.id} decision={d} />
                    ))}
                  </div>
                </ScrollArea>
              )}
            </motion.div>
          </AnimatePresence>
        </TabsContent>

        {/* ─── Patterns Tab ─────────────────────────────────────────────── */}
        <TabsContent value="patterns">
          <AnimatePresence mode="wait">
            <motion.div
              key="patterns"
              variants={fadeVariant}
              initial="hidden"
              animate="visible"
              exit="exit"
            >
              {loading && patterns.length === 0 ? (
                <PatternsSkeleton />
              ) : patterns.length === 0 ? (
                <Card>
                  <CardContent className="py-12 text-center">
                    <Search className="h-10 w-10 text-muted-foreground mx-auto mb-3 opacity-40" />
                    <p className="text-sm text-muted-foreground">
                      No active patterns detected. The pattern detector is analyzing failure data.
                    </p>
                  </CardContent>
                </Card>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {patterns.map((p) => (
                    <PatternCard key={p.id} pattern={p} />
                  ))}
                </div>
              )}
            </motion.div>
          </AnimatePresence>
        </TabsContent>

        {/* ─── Structural Tab ───────────────────────────────────────────── */}
        <TabsContent value="structural">
          <AnimatePresence mode="wait">
            <motion.div
              key="structural"
              variants={fadeVariant}
              initial="hidden"
              animate="visible"
              exit="exit"
              className="space-y-6"
            >
              {/* Topology Changes */}
              <div>
                <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider mb-3 flex items-center gap-1.5">
                  <GitBranch className="h-3.5 w-3.5" />
                  Topology Change Proposals
                  {topologyChanges.length > 0 && (
                    <Badge variant="secondary" className="text-[10px] ml-1">
                      {topologyChanges.length}
                    </Badge>
                  )}
                </h3>
                {loading && topologyChanges.length === 0 ? (
                  <PatternsSkeleton />
                ) : topologyChanges.length === 0 ? (
                  <Card>
                    <CardContent className="py-8 text-center">
                      <Workflow className="h-8 w-8 text-muted-foreground mx-auto mb-2 opacity-40" />
                      <p className="text-xs text-muted-foreground">
                        No topology changes proposed yet.
                      </p>
                    </CardContent>
                  </Card>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {topologyChanges.map((tc) => (
                      <TopologyCard key={tc.id} change={tc} />
                    ))}
                  </div>
                )}
              </div>

              {/* Structural Issues */}
              <div>
                <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider mb-3 flex items-center gap-1.5">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  Structural Issues
                  {structuralIssues.length > 0 && (
                    <Badge variant="secondary" className="text-[10px] ml-1">
                      {structuralIssues.length}
                    </Badge>
                  )}
                </h3>
                {loading && structuralIssues.length === 0 ? (
                  <PatternsSkeleton />
                ) : structuralIssues.length === 0 ? (
                  <Card>
                    <CardContent className="py-8 text-center">
                      <Layers className="h-8 w-8 text-muted-foreground mx-auto mb-2 opacity-40" />
                      <p className="text-xs text-muted-foreground">
                        No structural issues detected. The topology analyzer is monitoring dependencies.
                      </p>
                    </CardContent>
                  </Card>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {structuralIssues.map((issue, i) => (
                      <StructuralIssueCard key={`${issue.type}-${i}`} issue={issue} />
                    ))}
                  </div>
                )}
              </div>
            </motion.div>
          </AnimatePresence>
        </TabsContent>

        {/* ─── History Tab ──────────────────────────────────────────────── */}
        <TabsContent value="history">
          <AnimatePresence mode="wait">
            <motion.div
              key="history"
              variants={fadeVariant}
              initial="hidden"
              animate="visible"
              exit="exit"
            >
              {loading && failures.length === 0 ? (
                <HistorySkeleton />
              ) : failures.length === 0 ? (
                <Card>
                  <CardContent className="py-12 text-center">
                    <Database className="h-10 w-10 text-muted-foreground mx-auto mb-3 opacity-40" />
                    <p className="text-sm text-muted-foreground">
                      No failure history recorded yet. Failures will appear here as they occur.
                    </p>
                  </CardContent>
                </Card>
              ) : (
                <ScrollArea className="max-h-[600px]">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="text-xs">Time</TableHead>
                        <TableHead className="text-xs">Component</TableHead>
                        <TableHead className="text-xs">Type</TableHead>
                        <TableHead className="text-xs">Severity</TableHead>
                        <TableHead className="text-xs">Root Cause</TableHead>
                        <TableHead className="text-xs">Strategy</TableHead>
                        <TableHead className="text-xs">Outcome</TableHead>
                        <TableHead className="text-xs text-right">Latency</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {failures.map((f) => (
                        <TableRow key={f.id}>
                          <TableCell className="text-[10px] text-muted-foreground whitespace-nowrap py-2 px-2">
                            {relativeTime(f.timestamp)}
                          </TableCell>
                          <TableCell className="text-xs py-2 px-2 max-w-[120px] truncate">
                            {f.component}
                          </TableCell>
                          <TableCell className="py-2 px-2">
                            <Badge
                              variant="outline"
                              className={cn(
                                "text-[10px] px-1.5 py-0",
                                FAILURE_TYPE_COLORS[f.failureType] ?? FAILURE_TYPE_COLORS.TRANSIENT
                              )}
                            >
                              {f.failureType}
                            </Badge>
                          </TableCell>
                          <TableCell className="py-2 px-2">
                            <Badge
                              variant="outline"
                              className={cn(
                                "text-[10px] px-1.5 py-0",
                                SEVERITY_BADGE_COLORS[f.severity] ?? SEVERITY_BADGE_COLORS.low
                              )}
                            >
                              {f.severity}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-xs py-2 px-2 max-w-[180px] truncate text-muted-foreground">
                            {f.rootCause}
                          </TableCell>
                          <TableCell className="text-xs py-2 px-2 max-w-[120px] truncate">
                            {f.recoveryStrategy}
                          </TableCell>
                          <TableCell className="py-2 px-2">
                            <Badge
                              variant="outline"
                              className={cn(
                                "text-[10px] px-1.5 py-0",
                                OUTCOME_COLORS[f.outcome] ?? OUTCOME_COLORS.PENDING
                              )}
                            >
                              {f.outcome.toUpperCase()}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-xs text-right py-2 px-2 font-mono">
                            {f.latencyMs}ms
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </ScrollArea>
              )}
            </motion.div>
          </AnimatePresence>
        </TabsContent>
      </Tabs>
    </div>
  );
}
