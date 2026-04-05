"use client";

import { useState, useEffect } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Button } from "@/components/ui/button";
import {
  Brain,
  Activity,
  Network,
  Shield,
  Eye,
  Cpu,
  Zap,
  Target,
  AlertTriangle,
  CheckCircle2,
  TrendingUp,
  TrendingDown,
  Minus,
  ArrowRight,
  RefreshCw,
  Layers,
  Globe,
  Gauge,
  BarChart3,
  Clock,
  DollarSign,
  Sparkles,
  Server,
  Play
} from "lucide-react";

// ============ Types ============

interface PillarStatus {
  name: string;
  icon: React.ReactNode;
  score: number;
  status: "operational" | "degraded" | "critical";
  components: {
    name: string;
    status: "ready" | "partial" | "missing";
    value?: number;
  }[];
  metrics: {
    label: string;
    value: string | number;
    trend?: "up" | "down" | "stable";
  }[];
}

interface RuntimeMetrics {
  totalExecutions: number;
  activeGraphs: number;
  supervisedTasks: number;
  modelsRouted: number;
  eventsObserved: number;
  systemHealth: number;
}

// ============ Mock Data ============

const pillarStatuses: PillarStatus[] = [
  {
    name: "Capability Registry",
    icon: <Network className="h-5 w-5" />,
    score: 85,
    status: "operational",
    components: [
      { name: "Capability Types", status: "ready", value: 20 },
      { name: "Model Profiles", status: "ready", value: 7 },
      { name: "Intent Engine", status: "ready", value: 100 },
      { name: "Scoring Engine", status: "ready", value: 100 },
      { name: "Fallback Chains", status: "partial", value: 40 },
      { name: "Dynamic Discovery", status: "missing", value: 0 },
    ],
    metrics: [
      { label: "Capabilities", value: "20", trend: "stable" },
      { label: "Models Mapped", value: "7", trend: "up" },
      { label: "Intent Accuracy", value: "94.2%", trend: "up" },
    ],
  },
  {
    name: "Execution Graph",
    icon: <Layers className="h-5 w-5" />,
    score: 70,
    status: "operational",
    components: [
      { name: "DAG Engine", status: "ready", value: 100 },
      { name: "State Machine", status: "ready", value: 100 },
      { name: "Node Types", status: "ready", value: 5 },
      { name: "Retry Logic", status: "ready", value: 100 },
      { name: "Parallel Scheduler", status: "partial", value: 30 },
      { name: "Tool Executor", status: "partial", value: 40 },
    ],
    metrics: [
      { label: "Active Graphs", value: "12", trend: "up" },
      { label: "Nodes Executed", value: "1,247", trend: "up" },
      { label: "Avg Parallelism", value: "3.2x", trend: "stable" },
    ],
  },
  {
    name: "Runtime Supervisor",
    icon: <Shield className="h-5 w-5" />,
    score: 80,
    status: "operational",
    components: [
      { name: "Health Monitor", status: "ready", value: 100 },
      { name: "Failure Detector", status: "ready", value: 100 },
      { name: "Policy Engine", status: "ready", value: 100 },
      { name: "Recovery Engine", status: "ready", value: 100 },
      { name: "Risk Engine", status: "ready", value: 100 },
      { name: "Prediction Engine", status: "ready", value: 100 },
    ],
    metrics: [
      { label: "Risk Level", value: "SAFE" },
      { label: "Recoveries", value: "23", trend: "down" },
      { label: "Uptime", value: "99.97%", trend: "stable" },
    ],
  },
  {
    name: "Model Intelligence",
    icon: <Brain className="h-5 w-5" />,
    score: 75,
    status: "operational",
    components: [
      { name: "Model Profiles", status: "ready", value: 100 },
      { name: "Routing Logic", status: "ready", value: 100 },
      { name: "Capability Matching", status: "ready", value: 100 },
      { name: "Adaptive Weights", status: "ready", value: 100 },
      { name: "Cost Optimization", status: "ready", value: 85 },
      { name: "Quality Scoring", status: "partial", value: 50 },
    ],
    metrics: [
      { label: "Routing Accuracy", value: "96.1%", trend: "up" },
      { label: "Cost Savings", value: "$127.43", trend: "up" },
      { label: "Avg Latency", value: "1.2s", trend: "down" },
    ],
  },
  {
    name: "Observability Core",
    icon: <Eye className="h-5 w-5" />,
    score: 60,
    status: "degraded",
    components: [
      { name: "Tracing", status: "ready", value: 100 },
      { name: "Metrics Store", status: "ready", value: 100 },
      { name: "Anomaly Detection", status: "ready", value: 100 },
      { name: "Trend Analysis", status: "ready", value: 100 },
      { name: "Evaluation Framework", status: "missing", value: 0 },
      { name: "Persistence", status: "partial", value: 30 },
    ],
    metrics: [
      { label: "Events/sec", value: "847", trend: "up" },
      { label: "Ring Buffer", value: "8,432/10K" },
      { label: "Anomalies", value: "3", trend: "down" },
    ],
  },
];

const runtimeMetrics: RuntimeMetrics = {
  totalExecutions: 8432,
  activeGraphs: 12,
  supervisedTasks: 47,
  modelsRouted: 8432,
  eventsObserved: 2847,
  systemHealth: 97.3,
};

// ============ Helper Functions ============

function getStatusColor(status: string): string {
  switch (status) {
    case "operational":
      return "text-emerald-500";
    case "degraded":
      return "text-amber-500";
    case "critical":
      return "text-red-500";
    default:
      return "text-slate-400";
  }
}

function getStatusBgColor(status: string): string {
  switch (status) {
    case "operational":
      return "bg-emerald-500/10 border-emerald-500/30";
    case "degraded":
      return "bg-amber-500/10 border-amber-500/30";
    case "critical":
      return "bg-red-500/10 border-red-500/30";
    default:
      return "bg-slate-500/10 border-slate-500/30";
  }
}

function getComponentStatusColor(status: string): string {
  switch (status) {
    case "ready":
      return "bg-emerald-500";
    case "partial":
      return "bg-amber-500";
    case "missing":
      return "bg-slate-400";
    default:
      return "bg-slate-400";
  }
}

function getTrendIcon(trend?: string) {
  switch (trend) {
    case "up":
      return <TrendingUp className="h-3 w-3 text-emerald-500" />;
    case "down":
      return <TrendingDown className="h-3 w-3 text-red-500" />;
    case "stable":
      return <Minus className="h-3 w-3 text-slate-400" />;
    default:
      return null;
  }
}

// ============ Components ============

function PillarCard({ pillar }: { pillar: PillarStatus }) {
  const readyCount = pillar.components.filter((c) => c.status === "ready").length;
  const partialCount = pillar.components.filter((c) => c.status === "partial").length;
  const missingCount = pillar.components.filter((c) => c.status === "missing").length;

  return (
    <Card className={`${getStatusBgColor(pillar.status)} border`}>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-medium flex items-center justify-between">
          <span className="flex items-center gap-2">
            <span className={getStatusColor(pillar.status)}>{pillar.icon}</span>
            {pillar.name}
          </span>
          <div className="flex items-center gap-2">
            <Progress value={pillar.score} className="w-16 h-2" />
            <span className="text-xs font-bold">{pillar.score}%</span>
          </div>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {/* Status Badge */}
        <div className="flex items-center justify-between">
          <Badge variant="outline" className="capitalize text-xs">
            {pillar.status}
          </Badge>
          <div className="flex gap-1 text-xs">
            <span className="text-emerald-500">{readyCount} ready</span>
            {partialCount > 0 && (
              <span className="text-amber-500">• {partialCount} partial</span>
            )}
            {missingCount > 0 && (
              <span className="text-slate-500">• {missingCount} missing</span>
            )}
          </div>
        </div>

        {/* Components Grid */}
        <div className="grid grid-cols-2 gap-1">
          {pillar.components.map((component) => (
            <div
              key={component.name}
              className="flex items-center gap-1 text-xs p-1 rounded bg-slate-900/30"
            >
              <div
                className={`w-2 h-2 rounded-full ${getComponentStatusColor(
                  component.status
                )}`}
              />
              <span className="truncate text-muted-foreground">
                {component.name}
              </span>
            </div>
          ))}
        </div>

        {/* Metrics */}
        <div className="grid grid-cols-3 gap-2 pt-2 border-t">
          {pillar.metrics.map((metric) => (
            <div key={metric.label} className="text-center">
              <div className="flex items-center justify-center gap-1">
                <span className="font-medium text-sm">{metric.value}</span>
                {getTrendIcon(metric.trend)}
              </div>
              <div className="text-xs text-muted-foreground">{metric.label}</div>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

function RuntimeOverviewCard({ metrics }: { metrics: RuntimeMetrics }) {
  return (
    <Card className="border-2 border-primary/30">
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-medium flex items-center justify-between">
          <span className="flex items-center gap-2">
            <Gauge className="h-4 w-4 text-primary" />
            Phoenix Runtime OS
          </span>
          <Badge className="bg-emerald-500/20 text-emerald-400 border-emerald-500/30">
            <Activity className="h-3 w-3 mr-1" />
            Running
          </Badge>
        </CardTitle>
      </CardHeader>
      <CardContent>
        <div className="grid grid-cols-2 md:grid-cols-6 gap-4">
          <div className="text-center">
            <div className="text-2xl font-bold text-primary">
              {metrics.totalExecutions.toLocaleString()}
            </div>
            <div className="text-xs text-muted-foreground">Executions</div>
          </div>
          <div className="text-center">
            <div className="text-2xl font-bold text-amber-500">
              {metrics.activeGraphs}
            </div>
            <div className="text-xs text-muted-foreground">Active Graphs</div>
          </div>
          <div className="text-center">
            <div className="text-2xl font-bold text-blue-500">
              {metrics.supervisedTasks}
            </div>
            <div className="text-xs text-muted-foreground">Supervised</div>
          </div>
          <div className="text-center">
            <div className="text-2xl font-bold text-purple-500">
              {metrics.modelsRouted.toLocaleString()}
            </div>
            <div className="text-xs text-muted-foreground">Models Routed</div>
          </div>
          <div className="text-center">
            <div className="text-2xl font-bold text-cyan-500">
              {metrics.eventsObserved}
            </div>
            <div className="text-xs text-muted-foreground">Events/sec</div>
          </div>
          <div className="text-center">
            <div className="text-2xl font-bold text-emerald-500">
              {metrics.systemHealth}%
            </div>
            <div className="text-xs text-muted-foreground">Health</div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

function ArchitectureDiagram() {
  return (
    <Card className="bg-slate-900/50">
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-medium flex items-center gap-2">
          <Layers className="h-4 w-4 text-primary" />
          Runtime Architecture
        </CardTitle>
      </CardHeader>
      <CardContent>
        {/* Flow diagram */}
        <div className="flex items-center justify-center gap-2 py-4 overflow-x-auto">
          {/* Agents */}
          <div className="flex flex-col items-center min-w-[80px]">
            <div className="w-12 h-12 rounded-lg bg-purple-500/20 flex items-center justify-center mb-2">
              <Cpu className="h-6 w-6 text-purple-500" />
            </div>
            <span className="text-xs font-medium">Agents</span>
            <span className="text-xs text-muted-foreground">Clients</span>
          </div>

          <ArrowRight className="h-4 w-4 text-muted-foreground" />

          {/* Runtime */}
          <div className="flex flex-col items-center min-w-[100px]">
            <div className="w-16 h-16 rounded-lg bg-primary/20 flex items-center justify-center mb-2 border-2 border-primary/50">
              <Globe className="h-8 w-8 text-primary" />
            </div>
            <span className="text-xs font-medium">Runtime OS</span>
            <span className="text-xs text-muted-foreground">5 Pillars</span>
          </div>

          <ArrowRight className="h-4 w-4 text-muted-foreground" />

          {/* Providers */}
          <div className="flex flex-col items-center min-w-[80px]">
            <div className="w-12 h-12 rounded-lg bg-emerald-500/20 flex items-center justify-center mb-2">
              <Server className="h-6 w-6 text-emerald-500" />
            </div>
            <span className="text-xs font-medium">Providers</span>
            <span className="text-xs text-muted-foreground">Models</span>
          </div>
        </div>

        {/* 5 Pillars Mini View */}
        <div className="grid grid-cols-5 gap-1 mt-4">
          {[
            { name: "Registry", icon: Network },
            { name: "Graph", icon: Layers },
            { name: "Supervisor", icon: Shield },
            { name: "Intelligence", icon: Brain },
            { name: "Observability", icon: Eye },
          ].map((pillar) => (
            <div
              key={pillar.name}
              className="flex flex-col items-center p-2 rounded bg-slate-800/50"
            >
              <pillar.icon className="h-4 w-4 text-primary mb-1" />
              <span className="text-xs">{pillar.name}</span>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

function CriticalActionsCard() {
  const actions = [
    {
      priority: "high",
      title: "Implement Parallel Scheduler",
      pillar: "Execution Graph",
      impact: "2.5x throughput improvement",
    },
    {
      priority: "high",
      title: "Add Evaluation Framework",
      pillar: "Observability",
      impact: "Quality assurance for outputs",
    },
    {
      priority: "medium",
      title: "Implement Fallback Chains",
      pillar: "Capability Registry",
      impact: "Zero-downtime routing",
    },
    {
      priority: "medium",
      title: "Add Persistence Layer",
      pillar: "Observability",
      impact: "State recovery & audit",
    },
  ];

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-medium flex items-center gap-2">
          <Target className="h-4 w-4 text-primary" />
          Critical Actions
        </CardTitle>
      </CardHeader>
      <CardContent>
        <div className="space-y-2">
          {actions.map((action, i) => (
            <div
              key={i}
              className="flex items-center justify-between p-2 rounded bg-slate-900/30"
            >
              <div className="flex items-center gap-2">
                <div
                  className={`w-2 h-2 rounded-full ${
                    action.priority === "high"
                      ? "bg-red-500"
                      : "bg-amber-500"
                  }`}
                />
                <div>
                  <div className="text-sm font-medium">{action.title}</div>
                  <div className="text-xs text-muted-foreground">
                    {action.pillar}
                  </div>
                </div>
              </div>
              <Badge variant="outline" className="text-xs">
                {action.impact}
              </Badge>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

function SystemScoreCard() {
  const scores = pillarStatuses.map((p) => p.score);
  const avgScore = scores.reduce((a, b) => a + b, 0) / scores.length;
  const minScore = Math.min(...scores);
  const maxScore = Math.max(...scores);

  return (
    <Card className="border-2 border-primary/30 bg-gradient-to-br from-primary/5 to-transparent">
      <CardContent className="pt-4">
        <div className="flex items-center justify-between mb-4">
          <div>
            <div className="text-sm text-muted-foreground">
              Runtime Maturity Score
            </div>
            <div className="text-4xl font-bold text-primary">
              {avgScore.toFixed(0)}%
            </div>
          </div>
          <div className="text-right">
            <div className="flex items-center gap-2 mb-1">
              <CheckCircle2 className="h-4 w-4 text-emerald-500" />
              <span className="text-sm">Infrastructure Grade</span>
            </div>
            <div className="text-xs text-muted-foreground">
              {minScore}% - {maxScore}% range
            </div>
          </div>
        </div>

        {/* Progress bars for each pillar */}
        <div className="space-y-2">
          {pillarStatuses.map((pillar) => (
            <div key={pillar.name} className="flex items-center gap-2">
              <span className="text-xs w-24 truncate">{pillar.name}</span>
              <Progress value={pillar.score} className="flex-1 h-2" />
              <span className="text-xs font-mono w-8">{pillar.score}%</span>
            </div>
          ))}
        </div>

        {/* Next milestone */}
        <div className="mt-4 pt-4 border-t flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-amber-500" />
            <span className="text-sm">Next Milestone</span>
          </div>
          <Badge className="bg-amber-500/20 text-amber-400">
            90% = Production Ready
          </Badge>
        </div>
      </CardContent>
    </Card>
  );
}

// ============ Main Component ============

export function RuntimeOSDashboard() {
  const [lastUpdate, setLastUpdate] = useState<Date>(new Date());
  const [metrics, setMetrics] = useState(runtimeMetrics);

  // Simulate real-time updates
  useEffect(() => {
    const interval = setInterval(() => {
      setLastUpdate(new Date());
      setMetrics((prev) => ({
        ...prev,
        totalExecutions: prev.totalExecutions + Math.floor(Math.random() * 5),
        eventsObserved: Math.floor(Math.random() * 100) + 800,
        supervisedTasks: Math.max(20, Math.min(100, prev.supervisedTasks + Math.floor((Math.random() - 0.5) * 5))),
      }));
    }, 3000);

    return () => clearInterval(interval);
  }, []);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold flex items-center gap-2">
            <Gauge className="h-6 w-6 text-primary" />
            Phoenix Runtime OS
          </h2>
          <p className="text-muted-foreground text-sm mt-1">
            The 5 Pillars of AI Infrastructure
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

      {/* Runtime Overview */}
      <RuntimeOverviewCard metrics={metrics} />

      {/* System Score */}
      <SystemScoreCard />

      {/* Architecture Diagram */}
      <ArchitectureDiagram />

      {/* 5 Pillars */}
      <div>
        <h3 className="text-lg font-semibold mb-3 flex items-center gap-2">
          <Layers className="h-5 w-5 text-primary" />
          The 5 Pillars
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {pillarStatuses.map((pillar) => (
            <PillarCard key={pillar.name} pillar={pillar} />
          ))}
        </div>
      </div>

      {/* Critical Actions */}
      <CriticalActionsCard />

      {/* Architecture Vision */}
      <Card className="bg-slate-900/50">
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-medium flex items-center gap-2">
            <Zap className="h-4 w-4 text-primary" />
            The Runtime Philosophy
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-sm">
            <div className="bg-slate-800/50 rounded-lg p-4">
              <div className="font-medium text-purple-400 mb-2">
                Agents are Clients
              </div>
              <div className="text-muted-foreground">
                Phoenix is NOT an agent framework. It&apos;s the infrastructure
                that agents run on.
              </div>
            </div>
            <div className="bg-slate-800/50 rounded-lg p-4 border-2 border-primary/30">
              <div className="font-medium text-primary mb-2">
                Execution Layer is Product
              </div>
              <div className="text-muted-foreground">
                The Runtime becomes impossible to remove as it learns from every
                execution.
              </div>
            </div>
            <div className="bg-slate-800/50 rounded-lg p-4">
              <div className="font-medium text-emerald-400 mb-2">
                Capability-Driven
              </div>
              <div className="text-muted-foreground">
                Agents request capabilities, not models. Runtime decides the
                optimal execution.
              </div>
            </div>
          </div>

          <div className="mt-4 p-4 bg-primary/10 rounded-lg border border-primary/20">
            <div className="font-medium text-primary mb-2">
              The Strategic Question
            </div>
            <p className="text-sm text-muted-foreground">
              <strong>&quot;What becomes harder to remove with every execution?&quot;</strong>
              <br />
              Answer: The Runtime with adaptive scoring, learning, and
              supervision. This is the gravitational center.
            </p>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
