"use client";

import { useState } from "react";
import { motion } from "framer-motion";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { Skeleton } from "@/components/ui/skeleton";
import {
  GitBranch,
  Zap,
  Activity,
  ShieldOff,
  Minus,
  Brain,
  ChevronDown,
  AlertTriangle,
  ShieldAlert,
  Eye,
} from "lucide-react";
import { cn } from "@/lib/utils";

// ═══════════════════════════════════════════════════════════════════════════════
// TYPES — mirror of engine types (isolated, not imported to avoid coupling)
// ═══════════════════════════════════════════════════════════════════════════════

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

export interface EpistemicState {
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
// HELPERS
// ═══════════════════════════════════════════════════════════════════════════════

function correlationHeatColor(corr: number): string {
  const abs = Math.abs(corr);
  if (abs < 0.2) return "bg-emerald-500/30 text-emerald-700 dark:text-emerald-300";
  if (abs < 0.5) return "bg-amber-500/30 text-amber-700 dark:text-amber-300";
  return "bg-rose-500/30 text-rose-700 dark:text-rose-300";
}

function confidenceBarColor(c: number): string {
  if (c >= 0.6) return "bg-emerald-500";
  if (c >= 0.35) return "bg-amber-500";
  return "bg-rose-500";
}

function confidenceTextColor(c: number): string {
  if (c >= 0.6) return "text-emerald-600 dark:text-emerald-400";
  if (c >= 0.35) return "text-amber-600 dark:text-amber-400";
  return "text-rose-600 dark:text-rose-400";
}

function relativeTime(ts: number): string {
  const diff = Date.now() - ts;
  if (diff < 60_000) return `${Math.floor(diff / 1000)}s ago`;
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`;
  return `${Math.floor(diff / 86_400_000)}d ago`;
}

const cardVariants = {
  hidden: { opacity: 0, y: 12 },
  visible: (i: number) => ({
    opacity: 1,
    y: 0,
    transition: { delay: i * 0.05, duration: 0.3, ease: "easeOut" },
  }),
  exit: { opacity: 0, y: -8, transition: { duration: 0.15 } },
};

// ═══════════════════════════════════════════════════════════════════════════════
// SKELETON
// ═══════════════════════════════════════════════════════════════════════════════

export function EpistemicSkeleton() {
  return (
    <div className="space-y-6">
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
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader className="pb-2"><Skeleton className="h-5 w-40" /></CardHeader>
          <CardContent className="space-y-3">
            <Skeleton className="h-48 w-full" />
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2"><Skeleton className="h-5 w-40" /></CardHeader>
          <CardContent className="space-y-3">
            <Skeleton className="h-48 w-full" />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// CORRELATION HEATMAP
// ═══════════════════════════════════════════════════════════════════════════════

function CorrelationHeatmap({ matrix }: { matrix: CorrelationMatrix }) {
  const { modelIds, correlations } = matrix;

  // Build full NxN from triangular: correlations[i][j] where i < j, diagonal = 1
  const n = modelIds.length;
  const fullMatrix: number[][] = Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (_, j) => {
      if (i === j) return 1;
      if (i < j) return correlations[i]?.[j] ?? 0;
      return correlations[j]?.[i] ?? 0;
    })
  );

  return (
    <div className="overflow-x-auto">
      <div className="inline-block min-w-full">
        {/* Header row */}
        <div className="flex items-center gap-1 mb-1 pl-20">
          {modelIds.map((id) => {
            const display = MODEL_DISPLAY[id];
            return (
              <div
                key={id}
                className="w-14 text-center text-[9px] font-medium text-muted-foreground truncate"
                title={id}
              >
                {display?.label ?? id.slice(0, 5)}
              </div>
            );
          })}
        </div>

        {/* Matrix rows */}
        {modelIds.map((rowId, i) => {
          const display = MODEL_DISPLAY[rowId];
          return (
            <div key={rowId} className="flex items-center gap-1 mb-1">
              {/* Row label */}
              <div className="w-20 flex items-center gap-1 justify-end pr-1 shrink-0">
                {display?.icon ?? <Brain className="h-3 w-3" />}
                <span className={cn("text-[10px] font-medium truncate", display?.color)}>
                  {display?.label ?? rowId.slice(0, 7)}
                </span>
              </div>

              {/* Cells */}
              {fullMatrix[i].map((corr, j) => {
                const isDiag = i === j;
                return (
                  <motion.div
                    key={`${i}-${j}`}
                    initial={{ opacity: 0, scale: 0.8 }}
                    animate={{ opacity: 1, scale: 1 }}
                    transition={{ delay: (i * n + j) * 0.02, duration: 0.2 }}
                    className={cn(
                      "w-14 h-9 rounded text-[10px] font-mono font-medium flex items-center justify-center border border-transparent",
                      isDiag
                        ? "bg-muted/60 text-muted-foreground"
                        : correlationHeatColor(corr)
                    )}
                    title={`${rowId} × ${modelIds[j]}: ${corr.toFixed(3)}`}
                  >
                    {isDiag ? "—" : corr.toFixed(2)}
                  </motion.div>
                );
              })}
            </div>
          );
        })}
      </div>

      {/* Legend */}
      <div className="flex items-center gap-4 mt-3 text-[9px] text-muted-foreground">
        <span className="flex items-center gap-1">
          <span className="w-3 h-3 rounded bg-emerald-500/30" />
          |corr| &lt; 0.2 (independent)
        </span>
        <span className="flex items-center gap-1">
          <span className="w-3 h-3 rounded bg-amber-500/30" />
          0.2 – 0.5 (moderate)
        </span>
        <span className="flex items-center gap-1">
          <span className="w-3 h-3 rounded bg-rose-500/30" />
          |corr| &gt; 0.5 (correlated)
        </span>
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// CONFIDENCE BREAKDOWN
// ═══════════════════════════════════════════════════════════════════════════════

function ConfidenceBreakdown({ assessment }: { assessment: EpistemicAssessment }) {
  const { baseConfidence, diversityScore, correctedConfidence, divergence } = assessment;
  const divergencePenalty = 1 / (1 + divergence);
  const effectiveDiversity = 1 - assessment.correlationMatrix.averageCorrelation;

  return (
    <div className="space-y-2 p-3 bg-muted/40 rounded-lg border">
      <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider mb-2">
        Confidence Formula
      </p>

      {/* Step 1: Base confidence */}
      <div className="flex items-center justify-between text-xs">
        <span className="text-muted-foreground">baseConfidence = 1 / (1 + divergence)</span>
        <span className="font-mono font-semibold">{baseConfidence.toFixed(3)}</span>
      </div>
      <div className="text-[10px] text-muted-foreground pl-2">
        divergence = {divergence.toFixed(3)}
      </div>

      {/* Step 2: Diversity */}
      <div className="flex items-center justify-between text-xs mt-2">
        <span className="text-muted-foreground">effectiveDiversity = 1 - avgCorr</span>
        <span className={cn("font-mono font-semibold", confidenceTextColor(diversityScore))}>
          {diversityScore.toFixed(3)}
        </span>
      </div>
      <div className="text-[10px] text-muted-foreground pl-2">
        avgCorrelation = {assessment.correlationMatrix.averageCorrelation.toFixed(3)}
      </div>

      {/* Divider */}
      <div className="border-t my-1" />

      {/* Final */}
      <div className="flex items-center justify-between text-xs font-semibold">
        <span>finalConfidence = baseConfidence × diversity</span>
        <span className={cn("font-mono text-sm", confidenceTextColor(correctedConfidence))}>
          {correctedConfidence.toFixed(3)}
        </span>
      </div>

      <div className="h-2 bg-muted rounded-full overflow-hidden mt-1">
        <motion.div
          className={cn("h-full rounded-full", confidenceBarColor(correctedConfidence))}
          initial={{ width: 0 }}
          animate={{ width: `${correctedConfidence * 100}%` }}
          transition={{ duration: 0.6, ease: "easeOut" }}
        />
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// ASSESSMENT CARD
// ═══════════════════════════════════════════════════════════════════════════════

function AssessmentCard({ assessment }: { assessment: EpistemicAssessment }) {
  const [expanded, setExpanded] = useState(false);
  const { truth, dangerousZone, divergence, models } = assessment;

  return (
    <motion.div variants={cardVariants} initial="hidden" animate="visible" exit="exit" layout>
      <Card className={cn(
        "overflow-hidden border",
        dangerousZone.isDangerous && "border-rose-300 dark:border-rose-700"
      )}>
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <CardTitle className="text-sm font-semibold truncate max-w-[220px]">
              {assessment.decision.replace(/_/g, " ")}
            </CardTitle>
            <div className="flex items-center gap-1.5">
              <Badge variant="outline" className={cn("text-[10px]", TRUTH_COLORS[truth.level])}>
                TRUTH: {truth.level.toUpperCase()}
              </Badge>
              <Badge variant="outline" className={cn("text-[10px]", RISK_COLORS[dangerousZone.riskLevel])}>
                {dangerousZone.isDangerous && (
                  <ShieldAlert className="h-2.5 w-2.5 mr-0.5" />
                )}
                {dangerousZone.riskLevel.toUpperCase()}
              </Badge>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          {/* Truth representation */}
          <div className="flex items-center gap-3">
            <div className="flex-1">
              <p className="text-[10px] text-muted-foreground uppercase tracking-wider mb-1">
                Truth: {truth.label}
              </p>
              <div className="flex items-center gap-2">
                <span className={cn("text-lg font-bold", TRUTH_COLORS[truth.level])}>
                  {(truth.mean * 100).toFixed(0)}%
                </span>
                <span className="text-xs text-muted-foreground">
                  ± {(truth.uncertainty * 100).toFixed(0)}%
                </span>
              </div>
            </div>
            <div className="text-right">
              <p className="text-[10px] text-muted-foreground uppercase tracking-wider mb-1">
                Corrected Confidence
              </p>
              <span className={cn("text-lg font-bold font-mono", confidenceTextColor(assessment.correctedConfidence))}>
                {(assessment.correctedConfidence * 100).toFixed(1)}%
              </span>
            </div>
          </div>

          {/* Metrics row */}
          <div className="grid grid-cols-3 gap-3 text-center">
            <div>
              <p className="text-[10px] text-muted-foreground">Divergence</p>
              <p className="text-sm font-semibold font-mono">{divergence.divergence.toFixed(3)}</p>
            </div>
            <div>
              <p className="text-[10px] text-muted-foreground">Diversity</p>
              <p className={cn("text-sm font-semibold font-mono", confidenceTextColor(assessment.diversityScore))}>
                {assessment.diversityScore.toFixed(3)}
              </p>
            </div>
            <div>
              <p className="text-[10px] text-muted-foreground">Models</p>
              <p className="text-sm font-semibold">{models.length}</p>
            </div>
          </div>

          {/* Dangerous zone conditions */}
          {dangerousZone.isDangerous && dangerousZone.conditions.length > 0 && (
            <div className="p-2 bg-rose-500/5 rounded border border-rose-200/50 dark:border-rose-800/50">
              <p className="text-[10px] text-rose-600 dark:text-rose-400 font-semibold uppercase tracking-wider mb-1">
                Dangerous Zone Conditions
              </p>
              <ul className="space-y-0.5">
                {dangerousZone.conditions.map((c, i) => (
                  <li key={i} className="text-[10px] text-rose-600/80 dark:text-rose-400/80">
                    <AlertTriangle className="h-2.5 w-2.5 inline mr-1" />
                    {c}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Expandable details */}
          <Collapsible open={expanded} onOpenChange={setExpanded}>
            <CollapsibleTrigger asChild>
              <button className="w-full flex items-center justify-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors py-1">
                <ChevronDown className={cn("h-3 w-3 transition-transform", expanded && "rotate-180")} />
                {expanded ? "Hide" : "Show"} Details
              </button>
            </CollapsibleTrigger>
            <CollapsibleContent>
              <div className="space-y-3 mt-2">
                {/* Confidence breakdown */}
                <ConfidenceBreakdown assessment={assessment} />

                {/* Per-model predictions */}
                <div>
                  <p className="text-[10px] text-muted-foreground uppercase tracking-wider mb-2 font-semibold">
                    Model Predictions
                  </p>
                  <div className="space-y-1.5">
                    {models.map((m) => {
                      const display = MODEL_DISPLAY[m.nature];
                      return (
                        <div key={m.modelId} className="flex items-center gap-2 text-xs">
                          <div className="flex items-center gap-1 w-24 shrink-0">
                            {display?.icon ?? <Brain className="h-3 w-3" />}
                            <span className={cn("font-medium truncate", display?.color)}>
                              {display?.label ?? m.modelId}
                            </span>
                          </div>
                          <div className="flex-1 h-1.5 bg-muted rounded-full overflow-hidden">
                            <motion.div
                              className={cn("h-full rounded-full", confidenceBarColor(m.predictedOutcome))}
                              initial={{ width: 0 }}
                              animate={{ width: `${m.predictedOutcome * 100}%` }}
                              transition={{ duration: 0.4 }}
                            />
                          </div>
                          <span className="font-mono text-[10px] w-12 text-right">
                            {(m.predictedOutcome * 100).toFixed(0)}%
                          </span>
                          <span className="text-[10px] text-muted-foreground w-10 text-right">
                            conf:{(m.selfConfidence * 100).toFixed(0)}%
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Divergence range */}
                <div className="text-[10px] text-muted-foreground">
                  Prediction range: [{(divergence.min * 100).toFixed(0)}%, {(divergence.max * 100).toFixed(0)}%]
                  &nbsp;·&nbsp; mean: {(divergence.mean * 100).toFixed(0)}%
                </div>
              </div>
            </CollapsibleContent>
          </Collapsible>
        </CardContent>
      </Card>
    </motion.div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// MAIN COMPONENT
// ═══════════════════════════════════════════════════════════════════════════════

export function EpistemicTab({ state }: { state: EpistemicState }) {
  const {
    modelIds,
    modelNatures,
    assessments,
    globalCorrelation,
    globalDiversity,
    dangerousZoneCount,
  } = state;

  // Latest assessment
  const latest = assessments[0] ?? null;

  // Aggregate stats
  const avgConfidence = assessments.length > 0
    ? assessments.reduce((s, a) => s + a.correctedConfidence, 0) / assessments.length
    : 0;
  const avgDivergence = assessments.length > 0
    ? assessments.reduce((s, a) => s + a.divergence.divergence, 0) / assessments.length
    : 0;

  return (
    <div className="space-y-6">
      {/* ─── SECTION HEADER ─── */}
      <div className="flex items-center gap-2">
        <Brain className="h-5 w-5 text-violet-500" />
        <div>
          <h3 className="text-sm font-semibold">I35 + I36 — Epistemic Analysis</h3>
          <p className="text-[10px] text-muted-foreground">
            je mesure mon incertitude (I35) → je vérifie que mon doute est légitime (I36)
          </p>
        </div>
      </div>

      {/* ─── GLOBAL SCORE CARDS ─── */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Diversity Score */}
        <motion.div variants={cardVariants} initial="hidden" animate="visible" custom={0}>
          <Card>
            <CardHeader className="pb-2">
              <CardDescription className="text-[10px] uppercase tracking-wider">
                I36 — Global Diversity
              </CardDescription>
            </CardHeader>
            <CardContent>
              <p className={cn("text-2xl font-bold", confidenceTextColor(globalDiversity))}>
                {(globalDiversity * 100).toFixed(1)}%
              </p>
              <p className="text-[10px] text-muted-foreground mt-1">
                1 − avgCorr = {globalDiversity.toFixed(3)}
              </p>
              <Progress value={globalDiversity * 100} className="h-1.5 mt-2" />
            </CardContent>
          </Card>
        </motion.div>

        {/* Avg Correlation */}
        <motion.div variants={cardVariants} initial="hidden" animate="visible" custom={1}>
          <Card>
            <CardHeader className="pb-2">
              <CardDescription className="text-[10px] uppercase tracking-wider">
                I36 — Avg Correlation
              </CardDescription>
            </CardHeader>
            <CardContent>
              <p className={cn("text-2xl font-bold", confidenceTextColor(1 - globalCorrelation.averageCorrelation))}>
                {globalCorrelation.averageCorrelation.toFixed(3)}
              </p>
              <p className="text-[10px] text-muted-foreground mt-1">
                {modelIds.length} models · Pearson pairwise
              </p>
              <div className="flex gap-0.5 mt-2">
                {globalCorrelation.modelIds.map((_, i) =>
                  globalCorrelation.modelIds.slice(i + 1).map((_, j) => {
                    const corr = globalCorrelation.correlations[i]?.[j] ?? 0;
                    return (
                      <div
                        key={`${i}-${j}`}
                        className={cn("w-5 h-2 rounded-sm", correlationHeatColor(corr))}
                        title={`corr: ${corr.toFixed(3)}`}
                      />
                    );
                  })
                )}
              </div>
            </CardContent>
          </Card>
        </motion.div>

        {/* Corrected Confidence */}
        <motion.div variants={cardVariants} initial="hidden" animate="visible" custom={2}>
          <Card>
            <CardHeader className="pb-2">
              <CardDescription className="text-[10px] uppercase tracking-wider">
                I35 — Avg Corrected Confidence
              </CardDescription>
            </CardHeader>
            <CardContent>
              <p className={cn("text-2xl font-bold", confidenceTextColor(avgConfidence))}>
                {(avgConfidence * 100).toFixed(1)}%
              </p>
              <p className="text-[10px] text-muted-foreground mt-1">
                baseConf × diversity across {assessments.length} assessments
              </p>
              <Progress value={avgConfidence * 100} className="h-1.5 mt-2" />
            </CardContent>
          </Card>
        </motion.div>

        {/* Dangerous Zone */}
        <motion.div variants={cardVariants} initial="hidden" animate="visible" custom={3}>
          <Card className={cn(
            dangerousZoneCount > 0 && "border-rose-300 dark:border-rose-700"
          )}>
            <CardHeader className="pb-2">
              <CardDescription className="text-[10px] uppercase tracking-wider flex items-center gap-1">
                <ShieldAlert className="h-3 w-3" />
                Dangerous Zones
              </CardDescription>
            </CardHeader>
            <CardContent>
              <p className={cn(
                "text-2xl font-bold",
                dangerousZoneCount > 0
                  ? "text-rose-600 dark:text-rose-400"
                  : "text-emerald-600 dark:text-emerald-400"
              )}>
                {dangerousZoneCount}
              </p>
              <p className="text-[10px] text-muted-foreground mt-1">
                {dangerousZoneCount === 0
                  ? "All decisions in safe zone"
                  : `${dangerousZoneCount} decision(s) in dangerous zone`
                }
              </p>
              {dangerousZoneCount > 0 && (
                <motion.div
                  animate={{ opacity: [1, 0.4, 1] }}
                  transition={{ repeat: Infinity, duration: 2 }}
                  className="h-2 w-2 rounded-full bg-rose-500 mt-2"
                />
              )}
            </CardContent>
          </Card>
        </motion.div>
      </div>

      {/* ─── CORRELATION HEATMAP ─── */}
      <motion.div variants={cardVariants} initial="hidden" animate="visible" custom={4}>
        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <GitBranch className="h-4 w-4 text-violet-500" />
                <CardTitle className="text-sm font-semibold">
                  I36 — Correlation Matrix (Error Histories)
                </CardTitle>
              </div>
              <Badge variant="outline" className={cn("text-[10px]", RISK_COLORS[
                globalCorrelation.averageCorrelation < 0.3 ? "safe"
                : globalCorrelation.averageCorrelation < 0.5 ? "elevated"
                : "high"
              ])}>
                avg: {globalCorrelation.averageCorrelation.toFixed(3)}
              </Badge>
            </div>
            <p className="text-[10px] text-muted-foreground">
              Pearson correlation of error histories between models. Low |corr| = independent = good.
            </p>
          </CardHeader>
          <CardContent>
            <CorrelationHeatmap matrix={globalCorrelation} />
          </CardContent>
        </Card>
      </motion.div>

      {/* ─── ASSESSMENT CARDS ─── */}
      <div>
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <Eye className="h-4 w-4 text-sky-500" />
            <h4 className="text-sm font-semibold">Decision Assessments</h4>
          </div>
          <div className="flex items-center gap-2 text-[10px] text-muted-foreground">
            <span>avg divergence: {avgDivergence.toFixed(3)}</span>
            <span>·</span>
            <span>{assessments.length} total</span>
          </div>
        </div>

        {assessments.length === 0 ? (
          <Card>
            <CardContent className="py-8 text-center text-xs text-muted-foreground">
              No epistemic assessments yet. The engine needs to process decisions to generate divergence and correlation data.
            </CardContent>
          </Card>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 max-h-[600px] overflow-y-auto pr-1">
            {assessments.map((a, i) => (
              <AssessmentCard key={`${a.decision}-${a.timestamp}`} assessment={a} />
            ))}
          </div>
        )}
      </div>

      {/* ─── MODEL REGISTRY ─── */}
      <motion.div variants={cardVariants} initial="hidden" animate="visible" custom={5}>
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-semibold">Epistemic Model Registry</CardTitle>
            <p className="text-[10px] text-muted-foreground">
              5 models with incompatible reasoning logics — not variants, fundamentally different epistemologies
            </p>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
              {modelIds.map((id) => {
                const nature = modelNatures[id];
                const display = MODEL_DISPLAY[nature ?? id];
                return (
                  <div
                    key={id}
                    className="flex items-center gap-2 p-2 rounded-lg border bg-muted/30"
                  >
                    <div className="flex items-center justify-center h-7 w-7 rounded-full bg-background shrink-0">
                      {display?.icon ?? <Brain className="h-3.5 w-3.5" />}
                    </div>
                    <div className="min-w-0">
                      <p className={cn("text-xs font-medium truncate", display?.color)}>
                        {display?.label ?? id}
                      </p>
                      <p className="text-[9px] text-muted-foreground truncate">{id}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      </motion.div>
    </div>
  );
}
