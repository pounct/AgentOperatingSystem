"use client";

import { useState } from "react";
import { motion } from "framer-motion";
import {
  Card,
  CardContent,
  CardDescription,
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
import { Button } from "@/components/ui/button";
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
  TriangleAlert,
  Play,
  RotateCcw,
  ToggleLeft,
  ToggleRight,
  Gauge,
  Cpu,
  CheckCircle2,
  XCircle,
  Wrench,
  ArrowDownUp,
  Sparkles,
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

interface WorstPair {
  modelA: string;
  modelB: string;
  absCorrelation: number;
  correlation: number;
}

interface CorrelationMatrix {
  modelIds: string[];
  correlations: number[][];
  averageCorrelation: number;
  diversityScore: number;
  maxCorrelation: number;
  worstPair: WorstPair;
  effectiveDiversity: number;
  timestamp: number;
}

interface EpistemicAssessment {
  decision: string;
  divergence: DivergenceAnalysis;
  correlationMatrix: CorrelationMatrix;
  baseConfidence: number;
  diversityScore: number;
  effectiveDiversity: number;
  correctedConfidence: number;
  truth: {
    mean: number;
    uncertainty: number;
    label: string;
    level: "high" | "medium" | "low" | "critical";
  };
  dangerousZone: {
    isDangerous: boolean;
    falseConsensus: boolean;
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
  globalEffectiveDiversity: number;
  dangerousZoneCount: number;
  falseConsensusCount: number;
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
    transition: { delay: i * 0.05, duration: 0.3, ease: "easeOut" as const },
  }),
  exit: { opacity: 0, y: -8, transition: { duration: 0.15 } },
} as const;

// ═══════════════════════════════════════════════════════════════════════════════
// SKELETON
// ═══════════════════════════════════════════════════════════════════════════════

export function EpistemicSkeleton() {
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        {Array.from({ length: 5 }).map((_, i) => (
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
  const { baseConfidence, diversityScore, effectiveDiversity, correctedConfidence, divergence, correlationMatrix } = assessment;
  const avgCorr = correlationMatrix.averageCorrelation;
  const maxCorr = correlationMatrix.maxCorrelation ?? 0;
  const diversityGap = diversityScore - (effectiveDiversity ?? diversityScore);
  const isSignificantGap = diversityGap > 0.15;

  return (
    <div className="space-y-2 p-3 bg-muted/40 rounded-lg border">
      <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider mb-2">
        Confidence Formula (v2)
      </p>

      {/* Step 1: Base confidence */}
      <div className="flex items-center justify-between text-xs">
        <span className="text-muted-foreground">baseConfidence = 1 / (1 + divergence)</span>
        <span className="font-mono font-semibold">{baseConfidence.toFixed(3)}</span>
      </div>
      <div className="text-[10px] text-muted-foreground pl-2">
        divergence = {divergence.divergence.toFixed(3)}
      </div>

      {/* Step 2: Diversity — v2 formula */}
      <div className="flex items-center justify-between text-xs mt-2">
        <span className="text-muted-foreground">effectiveDiversity = (1 − avgCorr) × (1 − maxCorr)</span>
        <span className={cn("font-mono font-semibold", confidenceTextColor(effectiveDiversity ?? diversityScore))}>
          {(effectiveDiversity ?? diversityScore).toFixed(3)}
        </span>
      </div>
      <div className="text-[10px] text-muted-foreground pl-2">
        avgCorrelation = {avgCorr.toFixed(3)} &nbsp;·&nbsp; maxCorrelation = {maxCorr.toFixed(3)}
      </div>

      {/* Diversity gap indicator */}
      {effectiveDiversity !== undefined && effectiveDiversity !== diversityScore && (
        <div className={cn(
          "flex items-center gap-1.5 px-2 py-1 rounded text-[10px] font-medium mt-1",
          isSignificantGap
            ? "bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-200/50 dark:border-amber-800/50"
            : "bg-muted text-muted-foreground"
        )}>
          {isSignificantGap && <AlertTriangle className="h-2.5 w-2.5" />}
          <span>
            diversity gap: {diversityScore.toFixed(3)} → {effectiveDiversity.toFixed(3)}
            &nbsp;(Δ = {diversityGap.toFixed(3)})
          </span>
        </div>
      )}

      {/* Divider */}
      <div className="border-t my-1" />

      {/* Final */}
      <div className="flex items-center justify-between text-xs font-semibold">
        <span>correctedConfidence = baseConfidence × effectiveDiversity</span>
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
  const { truth, dangerousZone, divergence, models, effectiveDiversity, diversityScore } = assessment;
  const hasFalseConsensus = dangerousZone.falseConsensus === true;

  return (
    <motion.div variants={cardVariants} initial="hidden" animate="visible" exit="exit" layout>
      <Card className={cn(
        "overflow-hidden border",
        dangerousZone.isDangerous && "border-rose-300 dark:border-rose-700",
        hasFalseConsensus && "ring-2 ring-rose-400/50 dark:ring-rose-600/50"
      )}>
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <CardTitle className="text-sm font-semibold truncate max-w-[220px]">
              {assessment.decision.replace(/_/g, " ")}
            </CardTitle>
            <div className="flex items-center gap-1.5">
              {/* FALSE CONSENSUS pulsing badge */}
              {hasFalseConsensus && (
                <motion.div
                  animate={{ opacity: [1, 0.5, 1], scale: [1, 1.05, 1] }}
                  transition={{ repeat: Infinity, duration: 1.8, ease: "easeInOut" }}
                >
                  <Badge className="text-[10px] bg-rose-600 text-white border-rose-700 dark:bg-rose-700 dark:text-white dark:border-rose-800 px-2 py-0.5">
                    <TriangleAlert className="h-2.5 w-2.5 mr-0.5" />
                    FALSE CONSENSUS
                  </Badge>
                </motion.div>
              )}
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

          {/* Metrics row — now 4 columns with effectiveDiversity */}
          <div className="grid grid-cols-4 gap-3 text-center">
            <div>
              <p className="text-[10px] text-muted-foreground">Divergence</p>
              <p className="text-sm font-semibold font-mono">{divergence.divergence.toFixed(3)}</p>
            </div>
            <div>
              <p className="text-[10px] text-muted-foreground">Diversity</p>
              <p className={cn("text-sm font-semibold font-mono", confidenceTextColor(diversityScore))}>
                {diversityScore.toFixed(3)}
              </p>
            </div>
            <div>
              <p className="text-[10px] text-muted-foreground">Eff. Diversity</p>
              <p className={cn("text-sm font-semibold font-mono", confidenceTextColor(effectiveDiversity ?? diversityScore))}>
                {(effectiveDiversity ?? diversityScore).toFixed(3)}
              </p>
            </div>
            <div>
              <p className="text-[10px] text-muted-foreground">Models</p>
              <p className="text-sm font-semibold">{models.length}</p>
            </div>
          </div>

          {/* False consensus callout */}
          {hasFalseConsensus && (
            <motion.div
              animate={{ opacity: [0.85, 1, 0.85] }}
              transition={{ repeat: Infinity, duration: 2.5, ease: "easeInOut" }}
              className="p-2 bg-rose-500/8 rounded border border-rose-300/60 dark:border-rose-700/60"
            >
              <p className="text-[10px] text-rose-600 dark:text-rose-400 font-semibold uppercase tracking-wider">
                <TriangleAlert className="h-2.5 w-2.5 inline mr-1" />
                False Consensus Detected
              </p>
              <p className="text-[10px] text-rose-600/80 dark:text-rose-400/80 mt-0.5">
                High agreement among correlated models — diversity may beillusory
              </p>
            </motion.div>
          )}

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
// WORST PAIR ALERT
// ═══════════════════════════════════════════════════════════════════════════════

function WorstPairAlert({ worstPair }: { worstPair: WorstPair }) {
  const isHighCorr = worstPair.absCorrelation > 0.5;
  const displayA = MODEL_DISPLAY[worstPair.modelA];
  const displayB = MODEL_DISPLAY[worstPair.modelB];

  return (
    <motion.div variants={cardVariants} initial="hidden" animate="visible" custom={5}>
      <Card className={cn(
        "overflow-hidden border",
        isHighCorr
          ? "border-rose-300 dark:border-rose-700 bg-rose-500/[0.03]"
          : "border-amber-300 dark:border-amber-700 bg-amber-500/[0.03]"
      )}>
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <motion.div
                animate={isHighCorr ? { rotate: [0, 3, -3, 0] } : {}}
                transition={isHighCorr ? { repeat: Infinity, duration: 2, ease: "easeInOut" } : {}}
              >
                <AlertTriangle className={cn(
                  "h-4 w-4",
                  isHighCorr ? "text-rose-500" : "text-amber-500"
                )} />
              </motion.div>
              <CardTitle className="text-sm font-semibold">
                I36 — Worst Pair (Max Correlation)
              </CardTitle>
            </div>
            <Badge variant="outline" className={cn(
              "text-[10px] font-mono",
              isHighCorr
                ? "bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800"
                : "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800"
            )}>
              |corr| = {worstPair.absCorrelation.toFixed(3)}
            </Badge>
          </div>
        </CardHeader>
        <CardContent>
          <div className="flex items-center justify-center gap-3">
            {/* Model A */}
            <div className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-muted/60 border">
              {displayA?.icon ?? <Brain className="h-3.5 w-3.5" />}
              <span className={cn("text-xs font-medium", displayA?.color)}>
                {displayA?.label ?? worstPair.modelA}
              </span>
            </div>

            {/* Connector */}
            <div className="flex flex-col items-center gap-0.5">
              <span className={cn(
                "text-lg font-bold font-mono",
                isHighCorr
                  ? "text-rose-600 dark:text-rose-400"
                  : "text-amber-600 dark:text-amber-400"
              )}>
                {worstPair.correlation > 0 ? "+" : ""}
                {worstPair.correlation.toFixed(3)}
              </span>
              <span className="text-[9px] text-muted-foreground">corr</span>
            </div>

            {/* Model B */}
            <div className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-muted/60 border">
              {displayB?.icon ?? <Brain className="h-3.5 w-3.5" />}
              <span className={cn("text-xs font-medium", displayB?.color)}>
                {displayB?.label ?? worstPair.modelB}
              </span>
            </div>
          </div>

          {isHighCorr && (
            <p className="text-[10px] text-rose-600 dark:text-rose-400 text-center mt-2">
              <AlertTriangle className="h-2.5 w-2.5 inline mr-0.5" />
              Strong correlation — these models may share blind spots, reducing effective diversity
            </p>
          )}
        </CardContent>
      </Card>
    </motion.div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// I36.5 — EPISTEMIC ACTIONABILITY TYPES
// ═══════════════════════════════════════════════════════════════════════════════

type EpistemicActionType =
  | "reduce_weight"
  | "inject_noise"
  | "disable_model"
  | "force_divergence"
  | "enable_model"
  | "reset_weights";

interface EpistemicActionRecord {
  id: string;
  timestamp: number;
  action: EpistemicActionType;
  modelId: string;
  pairedModelId?: string;
  correlationAtAction: number;
  reason: string;
  previousState: Record<string, unknown>;
  newState: Record<string, unknown>;
  source: "automatic" | "manual";
  correlationReduced: boolean | null;
  correlationAfterAction: number | null;
}

interface EpistemicRegulationState {
  regulationEnabled: boolean;
  modelWeights: Record<string, number>;
  disabledModels: string[];
  actions: EpistemicActionRecord[];
  weightReductionThreshold: number;
  noiseInjectionThreshold: number;
  modelDisableThreshold: number;
  totalAutomaticActions: number;
  totalManualActions: number;
  currentWorstPairCorrelation: number;
  timestamp: number;
}

interface StressTestResult {
  testType: string;
  passed: boolean;
  description: string;
  before: Record<string, number>;
  after: Record<string, number>;
  expectations: string[];
  expectationResults: Array<{ expectation: string; passed: boolean; actual: string }>;
  timestamp: number;
}

// ═══════════════════════════════════════════════════════════════════════════════
// REGULATION PANEL (I36.5)
// ═══════════════════════════════════════════════════════════════════════════════

const ACTION_ICONS: Record<string, React.ReactNode> = {
  reduce_weight: <ArrowDownUp className="h-3.5 w-3.5" />,
  inject_noise: <Sparkles className="h-3.5 w-3.5" />,
  disable_model: <ShieldOff className="h-3.5 w-3.5" />,
  force_divergence: <Zap className="h-3.5 w-3.5" />,
  enable_model: <CheckCircle2 className="h-3.5 w-3.5" />,
  reset_weights: <RotateCcw className="h-3.5 w-3.5" />,
};

const ACTION_COLORS: Record<string, string> = {
  reduce_weight: "text-amber-600 dark:text-amber-400",
  inject_noise: "text-sky-600 dark:text-sky-400",
  disable_model: "text-rose-600 dark:text-rose-400",
  force_divergence: "text-orange-600 dark:text-orange-400",
  enable_model: "text-emerald-600 dark:text-emerald-400",
  reset_weights: "text-violet-600 dark:text-violet-400",
};

const STRESS_TEST_CONFIG: Record<string, { label: string; description: string; color: string }> = {
  correlation_stress: {
    label: "Correlation Stress",
    description: "Force all models to agree → verify confidence collapse",
    color: "text-rose-600 dark:text-rose-400",
  },
  false_consensus: {
    label: "False Consensus",
    description: "Force uniform agreement → verify falseConsensus detection",
    color: "text-amber-600 dark:text-amber-400",
  },
  extreme_divergence: {
    label: "Extreme Divergence",
    description: "Force models to disagree → verify confidence drops",
    color: "text-sky-600 dark:text-sky-400",
  },
};

function RegulationPanel() {
  const [regulation, setRegulation] = useState<EpistemicRegulationState | null>(null);
  const [stressResult, setStressResult] = useState<StressTestResult | null>(null);
  const [runningTest, setRunningTest] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [showActions, setShowActions] = useState(false);

  const fetchRegulation = async () => {
    try {
      const res = await fetch("/api/platform/intelligence?section=regulation");
      const json = await res.json();
      if (json.success) setRegulation(json.data);
    } catch (err) {
      console.error("Failed to fetch regulation state", err);
    } finally {
      setLoading(false);
    }
  };

  useState(() => { void fetchRegulation(); });

  const toggleRegulation = async () => {
    if (!regulation) return;
    const newVal = !regulation.regulationEnabled;
    await fetch("/api/platform/intelligence", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "regulate_epistemic", regulationEnabled: newVal }),
    });
    setRegulation({ ...regulation, regulationEnabled: newVal });
  };

  const resetWeights = async () => {
    await fetch("/api/platform/intelligence", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "regulate_epistemic", modelId: "*", reason: "UI reset" }),
    });
    setStressResult(null);
    setLoading(true);
    void fetchRegulation();
  };

  const runStressTest = async (testType: string) => {
    setRunningTest(testType);
    setStressResult(null);
    try {
      const res = await fetch("/api/platform/intelligence", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "stress_test", testType }),
      });
      const json = await res.json();
      if (json.success) {
        setStressResult(json.data);
      }
    } catch (err) {
      console.error("Stress test failed", err);
    } finally {
      setRunningTest(null);
      setLoading(true);
      void fetchRegulation();
    }
  };

  if (loading && !regulation) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-48 w-full rounded-lg" />
        <Skeleton className="h-64 w-full rounded-lg" />
      </div>
    );
  }

  if (!regulation) return null;

  const { modelWeights, disabledModels, actions } = regulation;

  return (
    <div className="space-y-4">
      {/* ─── REGULATION HEADER ─── */}
      <div className="flex items-center gap-2">
        <Wrench className="h-5 w-5 text-orange-500" />
        <div>
          <h3 className="text-sm font-semibold">I36.5 — Epistemic Actionability</h3>
          <p className="text-[10px] text-muted-foreground">
            ∀ high_correlation_pair P: ∃ action A such that correlation(P) ↓ over time
          </p>
        </div>
      </div>

      {/* ─── REGULATION CONTROLS ─── */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Auto-regulation toggle */}
        <motion.div variants={cardVariants} initial="hidden" animate="visible" custom={0}>
          <Card className={cn(
            "overflow-hidden border",
            regulation.regulationEnabled
              ? "border-emerald-300 dark:border-emerald-700"
              : "border-rose-300 dark:border-rose-700"
          )}>
            <CardHeader className="pb-2">
              <CardDescription className="text-[10px] uppercase tracking-wider">
                Auto-Regulation
              </CardDescription>
            </CardHeader>
            <CardContent className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <motion.div
                  animate={{ opacity: regulation.regulationEnabled ? [1, 0.5, 1] : 0.3 }}
                  transition={{ repeat: Infinity, duration: 2 }}
                  className={cn(
                    "h-2.5 w-2.5 rounded-full",
                    regulation.regulationEnabled ? "bg-emerald-500" : "bg-rose-500"
                  )}
                />
                <span className={cn(
                  "text-sm font-bold",
                  regulation.regulationEnabled ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"
                )}>
                  {regulation.regulationEnabled ? "ACTIVE" : "DISABLED"}
                </span>
              </div>
              <Button
                variant="outline"
                size="sm"
                className="h-7 text-xs"
                onClick={toggleRegulation}
              >
                {regulation.regulationEnabled
                  ? <><ToggleRight className="h-3.5 w-3.5 mr-1" /> On</>
                  : <><ToggleLeft className="h-3.5 w-3.5 mr-1" /> Off</>
                }
              </Button>
            </CardContent>
          </Card>
        </motion.div>

        {/* Action counters */}
        <motion.div variants={cardVariants} initial="hidden" animate="visible" custom={1}>
          <Card>
            <CardHeader className="pb-2">
              <CardDescription className="text-[10px] uppercase tracking-wider">
                Actions Taken
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="flex items-center gap-4">
                <div>
                  <p className="text-lg font-bold text-violet-600 dark:text-violet-400">
                    {regulation.totalAutomaticActions}
                  </p>
                  <p className="text-[9px] text-muted-foreground">automatic</p>
                </div>
                <div className="w-px h-8 bg-border" />
                <div>
                  <p className="text-lg font-bold text-sky-600 dark:text-sky-400">
                    {regulation.totalManualActions}
                  </p>
                  <p className="text-[9px] text-muted-foreground">manual</p>
                </div>
              </div>
            </CardContent>
          </Card>
        </motion.div>

        {/* Thresholds */}
        <motion.div variants={cardVariants} initial="hidden" animate="visible" custom={2}>
          <Card>
            <CardHeader className="pb-2">
              <CardDescription className="text-[10px] uppercase tracking-wider">
                <Gauge className="h-3 w-3 inline mr-1" />
                Thresholds
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="space-y-1.5 text-[10px]">
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">L1: Weight reduction</span>
                  <span className="font-mono font-semibold">|corr| ≥ {regulation.weightReductionThreshold}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">L2: Noise injection</span>
                  <span className="font-mono font-semibold">|corr| ≥ {regulation.noiseInjectionThreshold}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">L3: Model disable</span>
                  <span className="font-mono font-semibold">|corr| ≥ {regulation.modelDisableThreshold}</span>
                </div>
              </div>
            </CardContent>
          </Card>
        </motion.div>
      </div>

      {/* ─── MODEL WEIGHTS ─── */}
      <motion.div variants={cardVariants} initial="hidden" animate="visible" custom={3}>
        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Cpu className="h-4 w-4 text-orange-500" />
                <CardTitle className="text-sm font-semibold">Model Weights & Status</CardTitle>
              </div>
              <Button variant="outline" size="sm" className="h-7 text-xs gap-1" onClick={resetWeights}>
                <RotateCcw className="h-3 w-3" />
                Reset All
              </Button>
            </div>
          </CardHeader>
          <CardContent>
            <div className="space-y-2">
              {Object.entries(modelWeights).map(([modelId, weight]) => {
                const nature = modelId as ModelNature;
                const display = MODEL_DISPLAY[nature];
                const isDisabled = disabledModels.includes(modelId);
                const isReduced = weight < 1.0 && !isDisabled;

                return (
                  <div key={modelId} className="flex items-center gap-3">
                    <div className="flex items-center gap-1.5 w-28 shrink-0">
                      <div className={cn(
                        "flex items-center justify-center h-6 w-6 rounded-full shrink-0",
                        isDisabled ? "bg-rose-500/20" : isReduced ? "bg-amber-500/20" : "bg-emerald-500/20"
                      )}>
                        {display?.icon ?? <Brain className="h-3 w-3" />}
                      </div>
                      <span className={cn(
                        "text-xs font-medium truncate",
                        display?.color,
                        isDisabled && "line-through opacity-50"
                      )}>
                        {display?.label ?? modelId}
                      </span>
                    </div>

                    <div className="flex-1">
                      <div className="h-2 bg-muted rounded-full overflow-hidden">
                        <motion.div
                          className={cn(
                            "h-full rounded-full transition-colors",
                            isDisabled ? "bg-rose-500" : isReduced ? "bg-amber-500" : "bg-emerald-500"
                          )}
                          initial={{ width: 0 }}
                          animate={{ width: `${weight * 100}%` }}
                          transition={{ duration: 0.5 }}
                        />
                      </div>
                    </div>

                    <span className={cn(
                      "text-xs font-mono font-semibold w-12 text-right",
                      isDisabled ? "text-rose-500" : isReduced ? "text-amber-500" : "text-emerald-600 dark:text-emerald-400"
                    )}>
                      {(weight * 100).toFixed(0)}%
                    </span>

                    {isDisabled && (
                      <Badge className="text-[9px] bg-rose-500/15 text-rose-600 border-rose-200 px-1.5 py-0">
                        DISABLED
                      </Badge>
                    )}
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      </motion.div>

      {/* ─── STRESS TESTS ─── */}
      <motion.div variants={cardVariants} initial="hidden" animate="visible" custom={4}>
        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center gap-2">
              <Play className="h-4 w-4 text-violet-500" />
              <CardTitle className="text-sm font-semibold">Runtime Stress Tests</CardTitle>
            </div>
            <p className="text-[10px] text-muted-foreground">
              Verify I36.5 behavior: confidence collapse, false consensus detection, divergence impact
            </p>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {Object.entries(STRESS_TEST_CONFIG).map(([type, config]) => (
                <Button
                  key={type}
                  variant="outline"
                  size="sm"
                  className={cn("h-auto py-2 text-xs gap-1.5 border-dashed", config.color)}
                  disabled={runningTest !== null}
                  onClick={() => void runStressTest(type)}
                >
                  {runningTest === type ? (
                    <><Cpu className="h-3.5 w-3.5 animate-spin" /> Running...</>
                  ) : (
                    <><Play className="h-3.5 w-3.5" /> {config.label}</>
                  )}
                </Button>
              ))}
            </div>

            {/* Stress test result */}
            {stressResult && (
              <motion.div
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                className={cn(
                  "rounded-lg border p-3",
                  stressResult.passed
                    ? "bg-emerald-500/5 border-emerald-200 dark:border-emerald-800"
                    : "bg-rose-500/5 border-rose-200 dark:border-rose-800"
                )}
              >
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-1.5">
                    {stressResult.passed
                      ? <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                      : <XCircle className="h-4 w-4 text-rose-600 dark:text-rose-400" />}
                    <span className={cn(
                      "text-xs font-bold",
                      stressResult.passed ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"
                    )}>
                      {STRESS_TEST_CONFIG[stressResult.testType]?.label ?? stressResult.testType}: {stressResult.passed ? "PASSED" : "FAILED"}
                    </span>
                  </div>
                  <span className="text-[9px] text-muted-foreground">
                    {stressResult.expectationResults.filter(e => e.passed).length}/{stressResult.expectationResults.length} expectations
                  </span>
                </div>

                <div className="space-y-1">
                  {stressResult.expectationResults.map((exp, i) => (
                    <div key={i} className="flex items-center gap-1.5 text-[10px]">
                      {exp.passed
                        ? <CheckCircle2 className="h-3 w-3 text-emerald-500 shrink-0" />
                        : <XCircle className="h-3 w-3 text-rose-500 shrink-0" />}
                      <span className={cn("truncate", exp.passed ? "text-muted-foreground" : "text-rose-600 dark:text-rose-400")}>
                        {exp.expectation}
                      </span>
                    </div>
                  ))}
                </div>
              </motion.div>
            )}
          </CardContent>
        </Card>
      </motion.div>

      {/* ─── ACTION LOG ─── */}
      {actions.length > 0 && (
        <motion.div variants={cardVariants} initial="hidden" animate="visible" custom={5}>
          <Card>
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Gauge className="h-4 w-4 text-sky-500" />
                  <CardTitle className="text-sm font-semibold">Action Log</CardTitle>
                  <Badge variant="outline" className="text-[10px]">
                    {actions.length}
                  </Badge>
                </div>
              </div>
            </CardHeader>
            <CardContent>
              <Collapsible open={showActions} onOpenChange={setShowActions}>
                {!showActions && actions.length > 3 && (
                  <CollapsibleTrigger asChild>
                    <button className="w-full text-[10px] text-muted-foreground hover:text-foreground transition-colors py-1 text-left">
                      Latest 3 of {actions.length} actions — click to expand
                    </button>
                  </CollapsibleTrigger>
                )}
                <CollapsibleContent>
                  <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
                    {(showActions ? actions : actions.slice(0, 3)).map((action) => (
                      <div
                        key={action.id}
                        className="flex items-center gap-2 p-2 rounded bg-muted/30 text-xs"
                      >
                        <div className={cn(
                          "flex items-center justify-center h-6 w-6 rounded-full shrink-0",
                          action.source === "automatic" ? "bg-violet-500/15" : "bg-sky-500/15"
                        )}>
                          <span className={cn("text-[10px]", ACTION_COLORS[action.action] ?? "text-muted-foreground")}>
                            {ACTION_ICONS[action.action] ?? <Cpu className="h-3 w-3" />}
                          </span>
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="font-medium truncate">{action.action.replace(/_/g, " ")}</span>
                            <Badge variant="outline" className="text-[9px] px-1 py-0">
                              {action.source}
                            </Badge>
                          </div>
                          <p className="text-[10px] text-muted-foreground truncate">{action.reason}</p>
                        </div>
                        <span className="text-[9px] text-muted-foreground whitespace-nowrap">
                          {relativeTime(action.timestamp)}
                        </span>
                      </div>
                    ))}
                  </div>
                </CollapsibleContent>
              </Collapsible>
            </CardContent>
          </Card>
        </motion.div>
      )}
    </div>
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
    globalEffectiveDiversity,
    dangerousZoneCount,
    falseConsensusCount,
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

  // Effective diversity from global correlation (v2 formula)
  const globalEffectiveDiv = globalEffectiveDiversity ?? globalDiversity;
  const globalMaxCorr = globalCorrelation.maxCorrelation ?? 0;
  const diversityGap = globalDiversity - globalEffectiveDiv;
  const isSignificantGlobalGap = diversityGap > 0.15;

  // Worst pair
  const worstPair = globalCorrelation.worstPair;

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
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        {/* Effective Diversity Score (v2 primary) */}
        <motion.div variants={cardVariants} initial="hidden" animate="visible" custom={0}>
          <Card>
            <CardHeader className="pb-2">
              <CardDescription className="text-[10px] uppercase tracking-wider">
                I36 — Effective Diversity
              </CardDescription>
            </CardHeader>
            <CardContent>
              <p className={cn("text-2xl font-bold", confidenceTextColor(globalEffectiveDiv))}>
                {(globalEffectiveDiv * 100).toFixed(1)}%
              </p>
              <p className="text-[10px] text-muted-foreground mt-1">
                (1 − avgCorr) × (1 − maxCorr) = {globalEffectiveDiv.toFixed(3)}
              </p>
              <Progress value={globalEffectiveDiv * 100} className="h-1.5 mt-2" />
            </CardContent>
          </Card>
        </motion.div>

        {/* Legacy Diversity Score */}
        <motion.div variants={cardVariants} initial="hidden" animate="visible" custom={1}>
          <Card>
            <CardHeader className="pb-2">
              <CardDescription className="text-[10px] uppercase tracking-wider text-muted-foreground">
                I36 — Legacy Diversity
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
              {isSignificantGlobalGap && (
                <div className="flex items-center gap-1 mt-1.5 text-[9px] text-amber-600 dark:text-amber-400">
                  <AlertTriangle className="h-2.5 w-2.5" />
                  <span>Δ {diversityGap.toFixed(3)} from effective</span>
                </div>
              )}
            </CardContent>
          </Card>
        </motion.div>

        {/* Avg Correlation */}
        <motion.div variants={cardVariants} initial="hidden" animate="visible" custom={2}>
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
                {modelIds.length} models · maxCorr: {globalMaxCorr.toFixed(3)}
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
        <motion.div variants={cardVariants} initial="hidden" animate="visible" custom={3}>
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
                baseConf × effDiversity across {assessments.length} assessments
              </p>
              <Progress value={avgConfidence * 100} className="h-1.5 mt-2" />
            </CardContent>
          </Card>
        </motion.div>

        {/* Dangerous Zones + False Consensus */}
        <motion.div variants={cardVariants} initial="hidden" animate="visible" custom={4}>
          <Card className={cn(
            (dangerousZoneCount > 0 || falseConsensusCount > 0) && "border-rose-300 dark:border-rose-700"
          )}>
            <CardHeader className="pb-2">
              <CardDescription className="text-[10px] uppercase tracking-wider flex items-center gap-1">
                <ShieldAlert className="h-3 w-3" />
                Dangers
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="flex items-center gap-3">
                <div>
                  <p className={cn(
                    "text-2xl font-bold",
                    dangerousZoneCount > 0
                      ? "text-rose-600 dark:text-rose-400"
                      : "text-emerald-600 dark:text-emerald-400"
                  )}>
                    {dangerousZoneCount}
                  </p>
                  <p className="text-[9px] text-muted-foreground">dangerous zones</p>
                </div>
                <div className="w-px h-8 bg-border" />
                <div>
                  <p className={cn(
                    "text-2xl font-bold",
                    falseConsensusCount > 0
                      ? "text-rose-600 dark:text-rose-400"
                      : "text-emerald-600 dark:text-emerald-400"
                  )}>
                    {falseConsensusCount}
                  </p>
                  <p className="text-[9px] text-muted-foreground">false consensus</p>
                </div>
              </div>
              {(dangerousZoneCount > 0 || falseConsensusCount > 0) && (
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
      <motion.div variants={cardVariants} initial="hidden" animate="visible" custom={5}>
        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <GitBranch className="h-4 w-4 text-violet-500" />
                <CardTitle className="text-sm font-semibold">
                  I36 — Correlation Matrix (Error Histories)
                </CardTitle>
              </div>
              <div className="flex items-center gap-1.5">
                <Badge variant="outline" className={cn("text-[10px]", RISK_COLORS[
                  globalCorrelation.averageCorrelation < 0.3 ? "safe"
                  : globalCorrelation.averageCorrelation < 0.5 ? "elevated"
                  : "high"
                ])}>
                  avg: {globalCorrelation.averageCorrelation.toFixed(3)}
                </Badge>
                {globalMaxCorr > 0 && (
                  <Badge variant="outline" className={cn("text-[10px]", RISK_COLORS[
                    globalMaxCorr < 0.3 ? "safe"
                    : globalMaxCorr < 0.5 ? "elevated"
                    : "high"
                  ])}>
                    max: {globalMaxCorr.toFixed(3)}
                  </Badge>
                )}
              </div>
            </div>
            <p className="text-[10px] text-muted-foreground">
              Pearson correlation of error histories between models. Low |corr| = independent = good. Max correlation penalizes effective diversity via v2 formula.
            </p>
          </CardHeader>
          <CardContent>
            <CorrelationHeatmap matrix={globalCorrelation} />
          </CardContent>
        </Card>
      </motion.div>

      {/* ─── WORST PAIR ALERT ─── */}
      {worstPair && (
        <WorstPairAlert worstPair={worstPair} />
      )}

      {/* ─── ASSESSMENT CARDS ─── */}
      <div>
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <Eye className="h-4 w-4 text-sky-500" />
            <h4 className="text-sm font-semibold">Decision Assessments</h4>
            {falseConsensusCount > 0 && (
              <Badge className="text-[10px] bg-rose-600 text-white border-rose-700 dark:bg-rose-700 dark:text-white dark:border-rose-800 px-1.5 py-0">
                <TriangleAlert className="h-2.5 w-2.5 mr-0.5" />
                {falseConsensusCount} false consensus
              </Badge>
            )}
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

      {/* ─── I36.5 REGULATION PANEL ─── */}
      <RegulationPanel />

      {/* ─── MODEL REGISTRY ─── */}
      <motion.div variants={cardVariants} initial="hidden" animate="visible" custom={6}>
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
