"use client";

import { useState, useEffect, useCallback } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Input } from "@/components/ui/input";
import {
  Activity,
  AlertTriangle,
  Brain,
  Cpu,
  DollarSign,
  Gauge,
  Lightbulb,
  Network,
  RefreshCw,
  Search,
  Shield,
  Star,
  Target,
  Timer,
  Zap,
} from "lucide-react";

// ============ Types ============

interface ModelSummary {
  id: string;
  provider: string;
  model: string;
  displayName: string;
  status: string;
  healthScore: number;
  primaryStrengths: string[];
  costEfficiency: number;
  latencyP50: number;
}

interface RegistryStats {
  totalModels: number;
  activeModels: number;
  degradedModels: number;
  avgHealthScore: number;
  avgLatencyP50: number;
  avgCostPer1k: number;
  totalRequestsToday: number;
  totalErrorsToday: number;
}

interface IntentResult {
  type: string;
  complexity: string;
  latencySensitivity: string;
  costSensitivity: string;
  reliabilityRequirement: string;
  confidence: number;
  reasoning: string[];
  alternatives: Array<{ type: string; confidence: number }>;
}

interface ModelMatchResult {
  modelId: string;
  displayName: string;
  provider: string;
  overallScore: number;
  capabilityScore: number;
  latencyScore: number;
  costScore: number;
  reliabilityScore: number;
  recommendation: string;
  reason: string;
  matchedCapabilities: string[];
  missingCapabilities: string[];
  warnings: string[];
}

interface MatchResponse {
  intent: IntentResult;
  matches: ModelMatchResult[];
  primary: {
    modelId: string;
    displayName: string;
    model: string;
    provider: string;
  } | null;
}

// ============ Constants ============

const STATUS_COLORS: Record<string, string> = {
  active: "bg-green-500",
  degraded: "bg-yellow-500",
  maintenance: "bg-blue-500",
  deprecated: "bg-red-500",
};

const CAPABILITY_COLORS: Record<string, string> = {
  exceptional: "text-purple-500",
  strong: "text-green-500",
  moderate: "text-yellow-500",
  weak: "text-red-500",
};

const SENSITIVITY_COLORS: Record<string, string> = {
  realtime: "bg-red-100 text-red-700 dark:bg-red-900 dark:text-red-300",
  interactive: "bg-yellow-100 text-yellow-700 dark:bg-yellow-900 dark:text-yellow-300",
  batch: "bg-green-100 text-green-700 dark:bg-green-900 dark:text-green-300",
};

const COMPLEXITY_COLORS: Record<string, string> = {
  low: "bg-green-100 text-green-700",
  medium: "bg-yellow-100 text-yellow-700",
  high: "bg-red-100 text-red-700",
};

// ============ Main Component ============

export function CapabilityRegistryDashboard() {
  const [stats, setStats] = useState<RegistryStats | null>(null);
  const [models, setModels] = useState<ModelSummary[]>([]);
  const [loading, setLoading] = useState(true);

  // Intent matching state
  const [testPrompt, setTestPrompt] = useState("");
  const [matchResult, setMatchResult] = useState<MatchResponse | null>(null);
  const [matching, setMatching] = useState(false);

  // Selected model
  const [selectedModel, setSelectedModel] = useState<string | null>(null);

  const fetchData = useCallback(async () => {
    try {
      const [statsRes, modelsRes] = await Promise.all([
        fetch("/api/capability-registry?action=stats"),
        fetch("/api/capability-registry?action=models"),
      ]);

      setStats(await statsRes.json());
      setModels((await modelsRes.json()).models || []);
    } catch (error) {
      console.error("Failed to fetch registry data:", error);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
    const interval = setInterval(fetchData, 5000);
    return () => clearInterval(interval);
  }, [fetchData]);

  const testIntentMatching = async () => {
    if (!testPrompt.trim()) return;

    setMatching(true);
    try {
      const res = await fetch("/api/capability-registry", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "match",
          prompt: testPrompt,
        }),
      });

      const data = await res.json();
      setMatchResult(data);
    } catch (error) {
      console.error("Failed to match intent:", error);
    } finally {
      setMatching(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <RefreshCw className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-2xl font-bold">Capability Registry</h2>
            <Badge className="bg-purple-500 text-white">
              <Brain className="h-3 w-3 mr-1" />
              Stage 6
            </Badge>
          </div>
          <p className="text-muted-foreground">Route to Capabilities, Not Models</p>
        </div>
        <Button variant="outline" size="sm" onClick={fetchData}>
          <RefreshCw className="h-4 w-4 mr-1" /> Refresh
        </Button>
      </div>

      {/* Stats Cards */}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium flex items-center gap-2">
              <Network className="h-4 w-4" />
              Total Models
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{stats?.totalModels || 0}</div>
            <p className="text-xs text-muted-foreground">
              {stats?.activeModels || 0} active, {stats?.degradedModels || 0} degraded
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium flex items-center gap-2">
              <Shield className="h-4 w-4" />
              Avg Health
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              {((stats?.avgHealthScore || 0) * 100).toFixed(0)}%
            </div>
            <Progress value={(stats?.avgHealthScore || 0) * 100} className="h-1 mt-1" />
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium flex items-center gap-2">
              <Timer className="h-4 w-4" />
              Avg Latency
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{stats?.avgLatencyP50 || 0}</div>
            <p className="text-xs text-muted-foreground">ms (P50)</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium flex items-center gap-2">
              <DollarSign className="h-4 w-4" />
              Avg Cost
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              ${(stats?.avgCostPer1k || 0).toFixed(4)}
            </div>
            <p className="text-xs text-muted-foreground">per 1K tokens</p>
          </CardContent>
        </Card>
      </div>

      {/* Main Content */}
      <Tabs defaultValue="models">
        <TabsList className="flex-wrap">
          <TabsTrigger value="models">Model Registry</TabsTrigger>
          <TabsTrigger value="intent">Intent Matching</TabsTrigger>
          <TabsTrigger value="architecture">Architecture</TabsTrigger>
        </TabsList>

        {/* Model Registry Tab */}
        <TabsContent value="models" className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {models.map((model) => (
              <Card
                key={model.id}
                className={`cursor-pointer transition-all hover:shadow-md ${
                  selectedModel === model.id ? "ring-2 ring-primary" : ""
                }`}
                onClick={() => setSelectedModel(selectedModel === model.id ? null : model.id)}
              >
                <CardHeader className="pb-2">
                  <div className="flex items-center justify-between">
                    <CardTitle className="text-sm font-medium">{model.displayName}</CardTitle>
                    <Badge
                      className={`${STATUS_COLORS[model.status] || "bg-gray-500"} text-white`}
                    >
                      {model.status}
                    </Badge>
                  </div>
                  <CardDescription className="text-xs">
                    {model.provider} / {model.model}
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="space-y-2">
                    {/* Health Score */}
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-muted-foreground">Health</span>
                      <span className="font-mono">
                        {(model.healthScore * 100).toFixed(0)}%
                      </span>
                    </div>
                    <Progress value={model.healthScore * 100} className="h-1" />

                    {/* Strengths */}
                    <div className="flex flex-wrap gap-1 mt-2">
                      {model.primaryStrengths.slice(0, 4).map((s) => (
                        <Badge key={s} variant="outline" className="text-xs">
                          {s}
                        </Badge>
                      ))}
                    </div>

                    {/* Quick Stats */}
                    <div className="flex items-center justify-between text-xs text-muted-foreground mt-2">
                      <span>
                        <Timer className="h-3 w-3 inline mr-1" />
                        {model.latencyP50}ms
                      </span>
                      <span>
                        <DollarSign className="h-3 w-3 inline mr-1" />
                        {(model.costEfficiency * 100).toFixed(0)}% eff
                      </span>
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </TabsContent>

        {/* Intent Matching Tab */}
        <TabsContent value="intent" className="space-y-4">
          {/* Test Input */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium flex items-center gap-2">
                <Target className="h-4 w-4" />
                Intent Classification Test
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex gap-2">
                <Input
                  placeholder="Enter a prompt to classify intent..."
                  value={testPrompt}
                  onChange={(e) => setTestPrompt(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && testIntentMatching()}
                  className="flex-1"
                />
                <Button onClick={testIntentMatching} disabled={matching}>
                  {matching ? (
                    <RefreshCw className="h-4 w-4 animate-spin" />
                  ) : (
                    <Search className="h-4 w-4" />
                  )}
                </Button>
              </div>

              {/* Example Prompts */}
              <div className="flex flex-wrap gap-2">
                <span className="text-xs text-muted-foreground">Examples:</span>
                {[
                  "Analyze this code and find bugs",
                  "Summarize this document",
                  "Classify the sentiment of this text",
                  "Write a Python function to sort a list",
                ].map((example) => (
                  <Button
                    key={example}
                    variant="ghost"
                    size="sm"
                    className="text-xs h-auto py-1"
                    onClick={() => setTestPrompt(example)}
                  >
                    {example.slice(0, 30)}...
                  </Button>
                ))}
              </div>
            </CardContent>
          </Card>

          {/* Match Results */}
          {matchResult && (
            <div className="grid gap-4 lg:grid-cols-2">
              {/* Intent Result */}
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm font-medium flex items-center gap-2">
                    <Lightbulb className="h-4 w-4" />
                    Extracted Intent
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="space-y-3">
                    {/* Intent Type */}
                    <div className="flex items-center justify-between">
                      <span className="text-lg font-bold capitalize">
                        {matchResult.intent.type}
                      </span>
                      <Badge variant="outline">
                        {(matchResult.intent.confidence * 100).toFixed(0)}% confidence
                      </Badge>
                    </div>

                    {/* Properties */}
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <span className="text-xs text-muted-foreground">Complexity</span>
                        <div>
                          <Badge className={COMPLEXITY_COLORS[matchResult.intent.complexity]}>
                            {matchResult.intent.complexity}
                          </Badge>
                        </div>
                      </div>
                      <div>
                        <span className="text-xs text-muted-foreground">Latency</span>
                        <div>
                          <Badge className={SENSITIVITY_COLORS[matchResult.intent.latencySensitivity]}>
                            {matchResult.intent.latencySensitivity}
                          </Badge>
                        </div>
                      </div>
                      <div>
                        <span className="text-xs text-muted-foreground">Cost</span>
                        <div>
                          <Badge variant="outline">{matchResult.intent.costSensitivity}</Badge>
                        </div>
                      </div>
                      <div>
                        <span className="text-xs text-muted-foreground">Reliability</span>
                        <div>
                          <Badge variant="outline">{matchResult.intent.reliabilityRequirement}</Badge>
                        </div>
                      </div>
                    </div>

                    {/* Reasoning */}
                    <div>
                      <span className="text-xs text-muted-foreground">Reasoning</span>
                      <ul className="text-xs mt-1 space-y-1">
                        {matchResult.intent.reasoning.map((r, i) => (
                          <li key={i} className="flex items-start gap-1">
                            <span className="text-muted-foreground">•</span>
                            <span>{r}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    {/* Alternatives */}
                    {matchResult.intent.alternatives.length > 0 && (
                      <div>
                        <span className="text-xs text-muted-foreground">Alternatives</span>
                        <div className="flex flex-wrap gap-1 mt-1">
                          {matchResult.intent.alternatives.map((alt) => (
                            <Badge key={alt.type} variant="secondary" className="text-xs">
                              {alt.type} ({(alt.confidence * 100).toFixed(0)}%)
                            </Badge>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </CardContent>
              </Card>

              {/* Model Matches */}
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm font-medium flex items-center gap-2">
                    <Zap className="h-4 w-4" />
                    Model Matches
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <ScrollArea className="h-64">
                    <div className="space-y-3">
                      {matchResult.matches.map((match, idx) => (
                        <div
                          key={match.modelId}
                          className={`p-3 rounded-lg ${
                            idx === 0
                              ? "bg-primary/10 border border-primary"
                              : "bg-muted"
                          }`}
                        >
                          <div className="flex items-center justify-between mb-2">
                            <div className="flex items-center gap-2">
                              {idx === 0 && <Star className="h-4 w-4 text-yellow-500" />}
                              <span className="font-medium">{match.displayName}</span>
                            </div>
                            <Badge
                              variant={match.recommendation === "primary" ? "default" : "secondary"}
                            >
                              {match.recommendation}
                            </Badge>
                          </div>

                          {/* Scores */}
                          <div className="grid grid-cols-4 gap-1 text-xs mb-2">
                            <div>
                              <span className="text-muted-foreground">Overall</span>
                              <div className="font-mono">
                                {(match.overallScore * 100).toFixed(0)}%
                              </div>
                            </div>
                            <div>
                              <span className="text-muted-foreground">Cap</span>
                              <div className="font-mono">
                                {(match.capabilityScore * 100).toFixed(0)}%
                              </div>
                            </div>
                            <div>
                              <span className="text-muted-foreground">Lat</span>
                              <div className="font-mono">
                                {(match.latencyScore * 100).toFixed(0)}%
                              </div>
                            </div>
                            <div>
                              <span className="text-muted-foreground">Cost</span>
                              <div className="font-mono">
                                {(match.costScore * 100).toFixed(0)}%
                              </div>
                            </div>
                          </div>

                          {/* Reason */}
                          <p className="text-xs text-muted-foreground">{match.reason}</p>

                          {/* Warnings */}
                          {match.warnings.length > 0 && (
                            <div className="flex items-center gap-1 text-xs text-yellow-600 mt-1">
                              <AlertTriangle className="h-3 w-3" />
                              {match.warnings[0]}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </ScrollArea>
                </CardContent>
              </Card>
            </div>
          )}
        </TabsContent>

        {/* Architecture Tab */}
        <TabsContent value="architecture">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Brain className="h-5 w-5 text-purple-500" />
                Capability Registry Architecture
              </CardTitle>
              <CardDescription>Stage 6: AI Operating System - Capability Routing</CardDescription>
            </CardHeader>
            <CardContent>
              <pre className="text-xs bg-muted p-4 rounded-md overflow-x-auto">
{`┌─────────────────────────────────────────────────────────────────────────┐
│                    CAPABILITY REGISTRY                                   │
│                                                                          │
│   "Don't route to models. Route to capabilities."                        │
│                                                                          │
│   ┌───────────────────────────────────────────────────────────────────┐  │
│   │ INTENT ENGINE                                                     │  │
│   │   Request → Classification → WorkloadIntent                       │  │
│   │                                                                    │  │
│   │   type: chat | reasoning | code | extraction | agent | ...        │  │
│   │   complexity: low | medium | high                                  │  │
│   │   latencySensitivity: realtime | interactive | batch              │  │
│   │   costSensitivity: low | medium | high                             │  │
│   │   reliabilityRequirement: best_effort | production | critical     │  │
│   └───────────────────────────────────────────────────────────────────┘  │
│                              ↓                                           │
│   ┌───────────────────────────────────────────────────────────────────┐  │
│   │ MODEL PROFILES                                                    │  │
│   │                                                                    │  │
│   │   GPT-4o                                                           │  │
│   │   ├── capabilities: { reasoning: exceptional, code: exceptional } │  │
│   │   ├── latency: { ttftP50: 800ms, latencyP50: 2000ms }             │  │
│   │   ├── cost: { input: $0.005/1K, output: $0.015/1K }               │  │
│   │   └── reliability: { health: 0.98, successRate: 0.995 }           │  │
│   │                                                                    │  │
│   │   Claude 3.5 Sonnet                                               │  │
│   │   ├── capabilities: { reasoning: exceptional, agent: exceptional }│  │
│   │   └── ...                                                          │  │
│   └───────────────────────────────────────────────────────────────────┘  │
│                              ↓                                           │
│   ┌───────────────────────────────────────────────────────────────────┐  │
│   │ MATCHING ENGINE                                                   │  │
│   │                                                                    │  │
│   │   Score = Capability × Health × Cost × Latency                    │  │
│   │                                                                    │  │
│   │   Weights:                                                         │  │
│   │   - capability: 35%                                                │  │
│   │   - reliability: 30%                                               │  │
│   │   - latency: 20%                                                   │  │
│   │   - cost: 15%                                                      │  │
│   └───────────────────────────────────────────────────────────────────┘  │
│                              ↓                                           │
│   ┌───────────────────────────────────────────────────────────────────┐  │
│   │ MATCH RESULT                                                      │  │
│   │                                                                    │  │
│   │   Primary: Claude 3.5 Sonnet (score: 0.92)                        │  │
│   │   Fallback: GPT-4o (score: 0.88)                                  │  │
│   │   Fallback: GPT-4o-mini (score: 0.75)                             │  │
│   └───────────────────────────────────────────────────────────────────┘  │
└─────────────────────────────────────────────────────────────────────────┘`}
              </pre>

              <div className="mt-4 space-y-2">
                <h4 className="font-medium">Key Innovations:</h4>
                <ul className="text-sm text-muted-foreground space-y-1 list-disc list-inside">
                  <li><strong>Capability Routing:</strong> Match by WHAT you need, not model names</li>
                  <li><strong>Intent Extraction:</strong> Automatic workload classification</li>
                  <li><strong>Multi-Factor Scoring:</strong> Balance capability, cost, latency, reliability</li>
                  <li><strong>Health Tracking:</strong> Real-time model health with EWMA</li>
                  <li><strong>Fallback Chain:</strong> Primary + fallback recommendations</li>
                </ul>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
