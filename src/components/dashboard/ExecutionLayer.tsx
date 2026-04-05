"use client";

import { useState, useEffect } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Button } from "@/components/ui/button";
import {
  Brain,
  Activity,
  TrendingUp,
  TrendingDown,
  Minus,
  Zap,
  Target,
  DollarSign,
  Clock,
  BarChart3,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Gauge,
  Layers,
  ArrowRight,
  RefreshCw,
  Play,
  Sparkles
} from "lucide-react";

// ============ Types ============

interface ScoringFactor {
  name: string;
  value: number;
  weight: number;
  icon: React.ReactNode;
  color: string;
}

interface ProviderScore {
  provider: string;
  score: number;
  healthState: string;
  trafficPercentage: number;
  predictedLatency: number;
  predictedSuccess: number;
  factors: {
    health: number;
    latencyPrediction: number;
    successRate: number;
    costEfficiency: number;
    queueDepth: number;
    confidenceQuality: number;
  };
}

interface ExecutionMetrics {
  totalExecutions: number;
  successRate: number;
  avgLatency: number;
  totalCost: number;
  activeProviders: number;
  queueDepth: number;
  anomalies: number;
  trend: "improving" | "stable" | "declining";
}

// ============ Mock Data ============

const mockProviderScores: ProviderScore[] = [
  {
    provider: "openai",
    score: 0.92,
    healthState: "healthy",
    trafficPercentage: 100,
    predictedLatency: 850,
    predictedSuccess: 0.98,
    factors: {
      health: 0.95,
      latencyPrediction: 0.88,
      successRate: 0.98,
      costEfficiency: 0.75,
      queueDepth: 0.95,
      confidenceQuality: 0.92,
    },
  },
  {
    provider: "openrouter",
    score: 0.85,
    healthState: "healthy",
    trafficPercentage: 100,
    predictedLatency: 1200,
    predictedSuccess: 0.95,
    factors: {
      health: 0.90,
      latencyPrediction: 0.82,
      successRate: 0.95,
      costEfficiency: 0.88,
      queueDepth: 0.90,
      confidenceQuality: 0.85,
    },
  },
  {
    provider: "ollama",
    score: 0.78,
    healthState: "degraded",
    trafficPercentage: 70,
    predictedLatency: 2000,
    predictedSuccess: 0.90,
    factors: {
      health: 0.75,
      latencyPrediction: 0.65,
      successRate: 0.92,
      costEfficiency: 1.0,
      queueDepth: 0.85,
      confidenceQuality: 0.80,
    },
  },
  {
    provider: "anthropic",
    score: 0.65,
    healthState: "unstable",
    trafficPercentage: 30,
    predictedLatency: 3500,
    predictedSuccess: 0.75,
    factors: {
      health: 0.55,
      latencyPrediction: 0.50,
      successRate: 0.78,
      costEfficiency: 0.70,
      queueDepth: 0.80,
      confidenceQuality: 0.72,
    },
  },
];

const mockMetrics: ExecutionMetrics = {
  totalExecutions: 8432,
  successRate: 0.967,
  avgLatency: 1120,
  totalCost: 45.67,
  activeProviders: 4,
  queueDepth: 12,
  anomalies: 2,
  trend: "improving",
};

// ============ Helper Functions ============

function getHealthColor(state: string): string {
  switch (state) {
    case "healthy":
      return "text-emerald-500";
    case "degraded":
      return "text-amber-500";
    case "unstable":
      return "text-orange-500";
    case "failing":
      return "text-red-500";
    case "cooldown":
      return "text-slate-500";
    default:
      return "text-slate-400";
  }
}

function getHealthBgColor(state: string): string {
  switch (state) {
    case "healthy":
      return "bg-emerald-500/10 border-emerald-500/30";
    case "degraded":
      return "bg-amber-500/10 border-amber-500/30";
    case "unstable":
      return "bg-orange-500/10 border-orange-500/30";
    case "failing":
      return "bg-red-500/10 border-red-500/30";
    case "cooldown":
      return "bg-slate-500/10 border-slate-500/30";
    default:
      return "bg-slate-500/10 border-slate-500/30";
  }
}

function getScoreColor(score: number): string {
  if (score >= 0.8) return "text-emerald-500";
  if (score >= 0.6) return "text-amber-500";
  if (score >= 0.4) return "text-orange-500";
  return "text-red-500";
}

function getTrendIcon(trend: string) {
  switch (trend) {
    case "improving":
      return <TrendingUp className="h-4 w-4 text-emerald-500" />;
    case "declining":
      return <TrendingDown className="h-4 w-4 text-red-500" />;
    default:
      return <Minus className="h-4 w-4 text-slate-400" />;
  }
}

// ============ Components ============

function ScoringFormulaCard() {
  return (
    <Card className="border-2 border-primary/20 bg-gradient-to-br from-primary/5 to-transparent">
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-medium flex items-center gap-2">
          <Brain className="h-4 w-4 text-primary" />
          Predictive Scoring Formula
        </CardTitle>
      </CardHeader>
      <CardContent>
        <div className="font-mono text-xs bg-slate-900/50 rounded-lg p-3 text-slate-300 overflow-x-auto">
          <div className="text-primary mb-2">providerScore =</div>
          <div className="pl-4 space-y-1">
            <div>health × <span className="text-amber-400">0.25</span> +</div>
            <div>latencyPrediction × <span className="text-amber-400">0.20</span> +</div>
            <div>successRate × <span className="text-amber-400">0.20</span> +</div>
            <div>costEfficiency × <span className="text-amber-400">0.15</span> +</div>
            <div>queueDepth × <span className="text-amber-400">0.10</span> +</div>
            <div>confidenceQuality × <span className="text-amber-400">0.10</span></div>
          </div>
        </div>
        <p className="text-xs text-muted-foreground mt-2">
          Weights adapt based on learning from execution outcomes
        </p>
      </CardContent>
    </Card>
  );
}

function ProviderScoreCard({ score }: { score: ProviderScore }) {
  const factors: ScoringFactor[] = [
    {
      name: "Health",
      value: score.factors.health,
      weight: 0.25,
      icon: <Activity className="h-3 w-3" />,
      color: "emerald",
    },
    {
      name: "Latency",
      value: score.factors.latencyPrediction,
      weight: 0.20,
      icon: <Clock className="h-3 w-3" />,
      color: "amber",
    },
    {
      name: "Success",
      value: score.factors.successRate,
      weight: 0.20,
      icon: <Target className="h-3 w-3" />,
      color: "blue",
    },
    {
      name: "Cost",
      value: score.factors.costEfficiency,
      weight: 0.15,
      icon: <DollarSign className="h-3 w-3" />,
      color: "purple",
    },
    {
      name: "Queue",
      value: score.factors.queueDepth,
      weight: 0.10,
      icon: <BarChart3 className="h-3 w-3" />,
      color: "cyan",
    },
    {
      name: "Confidence",
      value: score.factors.confidenceQuality,
      weight: 0.10,
      icon: <Sparkles className="h-3 w-3" />,
      color: "pink",
    },
  ];

  return (
    <Card className={`${getHealthBgColor(score.healthState)} border`}>
      <CardContent className="pt-4">
        <div className="flex items-start justify-between mb-4">
          <div>
            <div className="flex items-center gap-2">
              <h3 className="font-semibold capitalize">{score.provider}</h3>
              <Badge variant="outline" className="text-xs capitalize">
                {score.healthState}
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              Traffic: {score.trafficPercentage}%
            </p>
          </div>
          <div className="text-right">
            <div className={`text-2xl font-bold ${getScoreColor(score.score)}`}>
              {(score.score * 100).toFixed(0)}
            </div>
            <div className="text-xs text-muted-foreground">Score</div>
          </div>
        </div>

        {/* Score bar */}
        <div className="mb-4">
          <Progress value={score.score * 100} className="h-2" />
        </div>

        {/* Predictions */}
        <div className="grid grid-cols-2 gap-2 mb-4 text-xs">
          <div className="bg-slate-900/30 rounded p-2">
            <span className="text-muted-foreground">Pred. Latency</span>
            <div className="font-medium">{score.predictedLatency}ms</div>
          </div>
          <div className="bg-slate-900/30 rounded p-2">
            <span className="text-muted-foreground">Pred. Success</span>
            <div className="font-medium">{(score.predictedSuccess * 100).toFixed(1)}%</div>
          </div>
        </div>

        {/* Factor breakdown */}
        <div className="space-y-2">
          {factors.map((factor) => (
            <div key={factor.name} className="flex items-center gap-2">
              <div className="text-muted-foreground">{factor.icon}</div>
              <div className="flex-1">
                <div className="flex items-center justify-between text-xs">
                  <span>{factor.name}</span>
                  <span className="font-mono">{(factor.value * 100).toFixed(0)}%</span>
                </div>
                <Progress
                  value={factor.value * 100}
                  className="h-1 mt-1"
                />
              </div>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

function ExecutionMetricsCard({ metrics }: { metrics: ExecutionMetrics }) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-medium flex items-center justify-between">
          <span className="flex items-center gap-2">
            <Gauge className="h-4 w-4 text-primary" />
            Execution Metrics
          </span>
          {getTrendIcon(metrics.trend)}
        </CardTitle>
      </CardHeader>
      <CardContent>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <div className="text-2xl font-bold">{metrics.totalExecutions.toLocaleString()}</div>
            <div className="text-xs text-muted-foreground">Total Executions</div>
          </div>
          <div>
            <div className="text-2xl font-bold text-emerald-500">
              {(metrics.successRate * 100).toFixed(1)}%
            </div>
            <div className="text-xs text-muted-foreground">Success Rate</div>
          </div>
          <div>
            <div className="text-2xl font-bold">{metrics.avgLatency}ms</div>
            <div className="text-xs text-muted-foreground">Avg Latency</div>
          </div>
          <div>
            <div className="text-2xl font-bold">${metrics.totalCost.toFixed(2)}</div>
            <div className="text-xs text-muted-foreground">Total Cost</div>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-4 mt-4 pt-4 border-t">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-500" />
            <div>
              <div className="font-medium">{metrics.activeProviders}</div>
              <div className="text-xs text-muted-foreground">Active Providers</div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-blue-500" />
            <div>
              <div className="font-medium">{metrics.queueDepth}</div>
              <div className="text-xs text-muted-foreground">Queue Depth</div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-amber-500" />
            <div>
              <div className="font-medium">{metrics.anomalies}</div>
              <div className="text-xs text-muted-foreground">Anomalies</div>
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

function ExecutionFlowCard() {
  return (
    <Card className="border-2 border-primary/20">
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-medium flex items-center gap-2">
          <Layers className="h-4 w-4 text-primary" />
          Execution Flow
        </CardTitle>
      </CardHeader>
      <CardContent>
        <div className="flex items-center justify-between text-xs">
          <div className="flex flex-col items-center">
            <div className="w-12 h-12 rounded-full bg-primary/20 flex items-center justify-center mb-2">
              <Target className="h-5 w-5 text-primary" />
            </div>
            <span className="font-medium">Intent</span>
          </div>
          <ArrowRight className="h-4 w-4 text-muted-foreground" />
          <div className="flex flex-col items-center">
            <div className="w-12 h-12 rounded-full bg-amber-500/20 flex items-center justify-center mb-2">
              <Brain className="h-5 w-5 text-amber-500" />
            </div>
            <span className="font-medium">Scoring</span>
          </div>
          <ArrowRight className="h-4 w-4 text-muted-foreground" />
          <div className="flex flex-col items-center">
            <div className="w-12 h-12 rounded-full bg-emerald-500/20 flex items-center justify-center mb-2">
              <Zap className="h-5 w-5 text-emerald-500" />
            </div>
            <span className="font-medium">Execute</span>
          </div>
          <ArrowRight className="h-4 w-4 text-muted-foreground" />
          <div className="flex flex-col items-center">
            <div className="w-12 h-12 rounded-full bg-blue-500/20 flex items-center justify-center mb-2">
              <Activity className="h-5 w-5 text-blue-500" />
            </div>
            <span className="font-medium">Learn</span>
          </div>
        </div>

        <div className="mt-4 pt-4 border-t">
          <div className="text-xs text-muted-foreground mb-2">Current Pipeline</div>
          <div className="flex items-center gap-2 flex-wrap">
            <Badge className="bg-emerald-500/20 text-emerald-400">
              <Play className="h-3 w-3 mr-1" />
              Planning Active
            </Badge>
            <Badge className="bg-amber-500/20 text-amber-400">
              <RefreshCw className="h-3 w-3 mr-1" />
              Scoring Adaptive
            </Badge>
            <Badge className="bg-blue-500/20 text-blue-400">
              <Activity className="h-3 w-3 mr-1" />
              Telemetry 10K
            </Badge>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

function HealthStateMachineCard() {
  const states = [
    { name: "HEALTHY", traffic: "100%", color: "bg-emerald-500" },
    { name: "DEGRADED", traffic: "70%", color: "bg-amber-500" },
    { name: "UNSTABLE", traffic: "30%", color: "bg-orange-500" },
    { name: "FAILING", traffic: "10%", color: "bg-red-500" },
    { name: "COOLDOWN", traffic: "0%", color: "bg-slate-500" },
  ];

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-medium flex items-center gap-2">
          <Activity className="h-4 w-4 text-primary" />
          Provider Health State Machine
        </CardTitle>
      </CardHeader>
      <CardContent>
        <div className="flex items-center justify-between gap-1">
          {states.map((state, i) => (
            <div key={state.name} className="flex items-center">
              <div className="flex flex-col items-center">
                <div
                  className={`w-10 h-10 rounded-full ${state.color} flex items-center justify-center`}
                >
                  {i === 0 ? (
                    <CheckCircle2 className="h-5 w-5 text-white" />
                  ) : i === 4 ? (
                    <XCircle className="h-5 w-5 text-white" />
                  ) : (
                    <AlertTriangle className="h-5 w-5 text-white" />
                  )}
                </div>
                <div className="text-xs font-medium mt-1">{state.name}</div>
                <div className="text-xs text-muted-foreground">{state.traffic}</div>
              </div>
              {i < states.length - 1 && (
                <ArrowRight className="h-4 w-4 text-muted-foreground mx-1" />
              )}
            </div>
          ))}
        </div>

        <div className="mt-4 pt-4 border-t grid grid-cols-2 gap-2 text-xs">
          <div className="bg-emerald-500/10 rounded p-2">
            <div className="font-medium text-emerald-400">Recovery</div>
            <div className="text-muted-foreground">5 consecutive successes</div>
          </div>
          <div className="bg-red-500/10 rounded p-2">
            <div className="font-medium text-red-400">Degradation</div>
            <div className="text-muted-foreground">3+ consecutive failures</div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

// ============ Main Component ============

export function ExecutionLayerDashboard() {
  const [metrics, setMetrics] = useState<ExecutionMetrics>(mockMetrics);
  const [providerScores, setProviderScores] = useState<ProviderScore[]>(mockProviderScores);
  const [lastUpdate, setLastUpdate] = useState<Date>(new Date());

  // Simulate real-time updates
  useEffect(() => {
    const interval = setInterval(() => {
      setLastUpdate(new Date());

      // Slightly vary metrics
      setMetrics((prev) => ({
        ...prev,
        totalExecutions: prev.totalExecutions + Math.floor(Math.random() * 5),
        successRate: Math.min(1, Math.max(0.9, prev.successRate + (Math.random() - 0.5) * 0.01)),
        avgLatency: Math.max(500, prev.avgLatency + Math.floor((Math.random() - 0.5) * 100)),
        queueDepth: Math.max(0, prev.queueDepth + Math.floor((Math.random() - 0.5) * 3)),
      }));

      // Vary scores slightly
      setProviderScores((prev) =>
        prev.map((p) => ({
          ...p,
          score: Math.min(1, Math.max(0.1, p.score + (Math.random() - 0.5) * 0.02)),
        }))
      );
    }, 5000);

    return () => clearInterval(interval);
  }, []);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold flex items-center gap-2">
            <Brain className="h-6 w-6 text-primary" />
            AI Execution Layer
          </h2>
          <p className="text-muted-foreground text-sm mt-1">
            The Universal AI Execution Layer - Intelligent routing between agents and compute
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="outline" className="text-xs">
            Last update: {lastUpdate.toLocaleTimeString()}
          </Badge>
          <Button variant="outline" size="sm">
            <RefreshCw className="h-4 w-4 mr-2" />
            Refresh
          </Button>
        </div>
      </div>

      {/* Core Identity */}
      <Card className="border-2 border-primary/30 bg-gradient-to-r from-primary/5 via-transparent to-primary/5">
        <CardContent className="pt-4">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-sm font-medium text-muted-foreground">Phoenix Positioning</div>
              <div className="text-xl font-bold mt-1">
                The layer between <span className="text-primary">intelligence</span> and{" "}
                <span className="text-amber-500">compute</span>
              </div>
            </div>
            <div className="text-right">
              <div className="text-sm font-medium text-muted-foreground">Architecture Maturity</div>
              <div className="flex items-center gap-2 mt-1">
                <Progress value={95} className="w-24 h-2" />
                <span className="font-bold">95%</span>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Execution Flow */}
      <ExecutionFlowCard />

      {/* Metrics Overview */}
      <ExecutionMetricsCard metrics={metrics} />

      {/* Scoring Formula */}
      <ScoringFormulaCard />

      {/* Provider Scores */}
      <div>
        <h3 className="text-lg font-semibold mb-3 flex items-center gap-2">
          <Target className="h-5 w-5 text-primary" />
          Provider Scores (Ranked)
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {providerScores
            .sort((a, b) => b.score - a.score)
            .map((score, i) => (
              <div key={score.provider} className="relative">
                {i === 0 && (
                  <div className="absolute -top-2 -right-2 z-10">
                    <Badge className="bg-amber-500 text-white">
                      <Sparkles className="h-3 w-3 mr-1" />
                      Best
                    </Badge>
                  </div>
                )}
                <ProviderScoreCard score={score} />
              </div>
            ))}
        </div>
      </div>

      {/* Health State Machine */}
      <HealthStateMachineCard />

      {/* Architecture Vision */}
      <Card className="bg-slate-900/50">
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-medium flex items-center gap-2">
            <Layers className="h-4 w-4 text-primary" />
            Architecture Vision: AI Execution Layer
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-sm">
            <div className="bg-slate-800/50 rounded-lg p-4">
              <div className="font-medium text-primary mb-2">Phoenix Agent</div>
              <div className="text-muted-foreground">
                Reference implementation - proves the capabilities
              </div>
            </div>
            <div className="bg-slate-800/50 rounded-lg p-4 border-2 border-primary/30">
              <div className="font-medium text-primary mb-2">Phoenix Execution Layer</div>
              <div className="text-muted-foreground">
                The product - runtime agents eventually depend on
              </div>
            </div>
            <div className="bg-slate-800/50 rounded-lg p-4">
              <div className="font-medium text-primary mb-2">Phoenix Gateway</div>
              <div className="text-muted-foreground">
                The interface - gives access to execution layer
              </div>
            </div>
          </div>

          <div className="mt-4 p-4 bg-primary/10 rounded-lg border border-primary/20">
            <div className="font-medium text-primary mb-2">The Strategic Insight</div>
            <p className="text-sm text-muted-foreground">
              <strong>Agents are clients, not the product.</strong> Phoenix becomes
              &quot;Infrastructure agents run on&quot; - the layer that executes AI work
              reliably, independent of models, agents, or providers.
            </p>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
