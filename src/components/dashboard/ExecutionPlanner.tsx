"use client";

import { useState, useEffect, useCallback } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Activity,
  ArrowDown,
  ArrowRight,
  Clock,
  Cpu,
  DollarSign,
  GitBranch,
  Layers,
  Network,
  Play,
  RefreshCw,
  Shield,
  Zap,
} from "lucide-react";

// ============ Types ============

interface StrategyInfo {
  id: string;
  name: string;
  description: string;
  when: string;
  cost: string;
  latency: string;
  reliability: string;
  useCase: string;
}

interface ExecutionPlan {
  id: string;
  requestId: string;
  strategy: string;
  strategyReason: string;
  steps: ExecutionStep[];
  intent: {
    type: string;
    complexity: string;
    reliabilityRequirement: string;
    latencySensitivity: string;
  };
  createdAt: number;
  estimatedDuration: number;
  estimatedCost: number;
  status: string;
}

interface ExecutionStep {
  id: string;
  stepIndex: number;
  model: string;
  provider: string;
  purpose: string;
  timeout: number;
  retryCount: number;
  dependsOn: string[];
  condition?: {
    type: string;
    threshold?: number;
  };
}

interface PlanResponse {
  success: boolean;
  plan: ExecutionPlan;
  intent?: {
    type: string;
    complexity: string;
    confidence: number;
    reasoning: string[];
  };
  matches?: Array<{
    modelId: string;
    displayName: string;
    overallScore: number;
  }>;
}

// ============ Constants ============

const STRATEGY_COLORS: Record<string, string> = {
  single: "bg-blue-500",
  fallback: "bg-yellow-500",
  parallel: "bg-green-500",
  cascade: "bg-purple-500",
  consensus: "bg-red-500",
};

const PURPOSE_ICONS: Record<string, typeof Zap> = {
  primary: Zap,
  fallback: RefreshCw,
  validator: Shield,
  enhancer: Cpu,
  classifier: Network,
};

const PURPOSE_COLORS: Record<string, string> = {
  primary: "bg-green-100 text-green-700 dark:bg-green-900 dark:text-green-300",
  fallback: "bg-yellow-100 text-yellow-700 dark:bg-yellow-900 dark:text-yellow-300",
  validator: "bg-blue-100 text-blue-700 dark:bg-blue-900 dark:text-blue-300",
  enhancer: "bg-purple-100 text-purple-700 dark:bg-purple-900 dark:text-purple-300",
  classifier: "bg-gray-100 text-gray-700 dark:bg-gray-900 dark:text-gray-300",
};

// ============ Main Component ============

export function ExecutionPlannerDashboard() {
  const [strategies, setStrategies] = useState<StrategyInfo[]>([]);
  const [loading, setLoading] = useState(true);

  // Plan creation state
  const [testPrompt, setTestPrompt] = useState("");
  const [selectedStrategy, setSelectedStrategy] = useState<string>("");
  const [planResult, setPlanResult] = useState<PlanResponse | null>(null);
  const [creating, setCreating] = useState(false);

  const fetchData = useCallback(async () => {
    try {
      const res = await fetch("/api/execution-planner?action=strategies");
      const data = await res.json();
      setStrategies(data.strategies || []);
    } catch (error) {
      console.error("Failed to fetch strategies:", error);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const createPlan = async () => {
    if (!testPrompt.trim()) return;

    setCreating(true);
    try {
      const res = await fetch("/api/execution-planner", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: testPrompt,
          options: selectedStrategy ? { forceStrategy: selectedStrategy } : undefined,
        }),
      });

      const data = await res.json();
      setPlanResult(data);
    } catch (error) {
      console.error("Failed to create plan:", error);
    } finally {
      setCreating(false);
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
            <h2 className="text-2xl font-bold">Execution Planner</h2>
            <Badge className="bg-purple-500 text-white">
              <Layers className="h-3 w-3 mr-1" />
              Stage 6
            </Badge>
          </div>
          <p className="text-muted-foreground">From Routing to Orchestration</p>
        </div>
        <Button variant="outline" size="sm" onClick={fetchData}>
          <RefreshCw className="h-4 w-4 mr-1" /> Refresh
        </Button>
      </div>

      {/* Strategy Overview Cards */}
      <div className="grid gap-4 md:grid-cols-5">
        {strategies.map((strategy) => (
          <Card
            key={strategy.id}
            className={`cursor-pointer transition-all hover:shadow-md ${
              selectedStrategy === strategy.id ? "ring-2 ring-primary" : ""
            }`}
            onClick={() =>
              setSelectedStrategy(selectedStrategy === strategy.id ? "" : strategy.id)
            }
          >
            <CardHeader className="pb-2">
              <div className="flex items-center justify-between">
                <div className={`w-3 h-3 rounded-full ${STRATEGY_COLORS[strategy.id]}`} />
              </div>
              <CardTitle className="text-sm">{strategy.name}</CardTitle>
            </CardHeader>
            <CardContent className="text-xs">
              <div className="space-y-1">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Cost</span>
                  <span>{strategy.cost}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Latency</span>
                  <span>{strategy.latency}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Reliability</span>
                  <span>{strategy.reliability}</span>
                </div>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Main Content */}
      <Tabs defaultValue="planner">
        <TabsList className="flex-wrap">
          <TabsTrigger value="planner">Plan Creator</TabsTrigger>
          <TabsTrigger value="strategies">Strategy Details</TabsTrigger>
          <TabsTrigger value="architecture">Architecture</TabsTrigger>
        </TabsList>

        {/* Plan Creator Tab */}
        <TabsContent value="planner" className="space-y-4">
          {/* Input */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium flex items-center gap-2">
                <Play className="h-4 w-4" />
                Create Execution Plan
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex gap-2">
                <Input
                  placeholder="Enter a prompt to create an execution plan..."
                  value={testPrompt}
                  onChange={(e) => setTestPrompt(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && createPlan()}
                  className="flex-1"
                />
                <Button onClick={createPlan} disabled={creating}>
                  {creating ? (
                    <RefreshCw className="h-4 w-4 animate-spin" />
                  ) : (
                    <GitBranch className="h-4 w-4" />
                  )}
                </Button>
              </div>

              {/* Strategy Override */}
              {selectedStrategy && (
                <div className="flex items-center gap-2 text-sm">
                  <span className="text-muted-foreground">Strategy override:</span>
                  <Badge>{selectedStrategy}</Badge>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-auto py-1"
                    onClick={() => setSelectedStrategy("")}
                  >
                    Clear
                  </Button>
                </div>
              )}

              {/* Example Prompts */}
              <div className="flex flex-wrap gap-2">
                <span className="text-xs text-muted-foreground">Examples:</span>
                {[
                  "Analyze this code for security vulnerabilities",
                  "Quick chat response needed in 2 seconds",
                  "Critical medical diagnosis assistance",
                  "Generate a Python function with detailed comments",
                ].map((example) => (
                  <Button
                    key={example}
                    variant="ghost"
                    size="sm"
                    className="text-xs h-auto py-1"
                    onClick={() => setTestPrompt(example)}
                  >
                    {example.slice(0, 25)}...
                  </Button>
                ))}
              </div>
            </CardContent>
          </Card>

          {/* Plan Result */}
          {planResult && (
            <div className="grid gap-4 lg:grid-cols-2">
              {/* Plan Overview */}
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm font-medium flex items-center gap-2">
                    <GitBranch className="h-4 w-4" />
                    Execution Plan
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="space-y-4">
                    {/* Strategy */}
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <div
                          className={`w-4 h-4 rounded-full ${
                            STRATEGY_COLORS[planResult.plan.strategy]
                          }`}
                        />
                        <span className="text-lg font-bold capitalize">
                          {planResult.plan.strategy}
                        </span>
                      </div>
                      <Badge variant="outline">{planResult.plan.id.slice(0, 12)}</Badge>
                    </div>

                    {/* Reason */}
                    <p className="text-sm text-muted-foreground">
                      {planResult.plan.strategyReason}
                    </p>

                    {/* Intent */}
                    {planResult.intent && (
                      <div className="grid grid-cols-2 gap-2 p-3 bg-muted rounded-lg">
                        <div>
                          <span className="text-xs text-muted-foreground">Type</span>
                          <div className="font-medium capitalize">{planResult.intent.type}</div>
                        </div>
                        <div>
                          <span className="text-xs text-muted-foreground">Complexity</span>
                          <div className="font-medium capitalize">{planResult.intent.complexity}</div>
                        </div>
                        <div>
                          <span className="text-xs text-muted-foreground">Confidence</span>
                          <div className="font-medium">
                            {(planResult.intent.confidence * 100).toFixed(0)}%
                          </div>
                        </div>
                        <div>
                          <span className="text-xs text-muted-foreground">Reliability</span>
                          <div className="font-medium capitalize">
                            {planResult.plan.intent.reliabilityRequirement}
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Estimates */}
                    <div className="flex items-center gap-4 text-sm">
                      <div className="flex items-center gap-1">
                        <Clock className="h-4 w-4 text-muted-foreground" />
                        <span>{(planResult.plan.estimatedDuration / 1000).toFixed(1)}s</span>
                      </div>
                      <div className="flex items-center gap-1">
                        <DollarSign className="h-4 w-4 text-muted-foreground" />
                        <span>${planResult.plan.estimatedCost.toFixed(4)}</span>
                      </div>
                    </div>
                  </div>
                </CardContent>
              </Card>

              {/* Execution Steps */}
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm font-medium flex items-center gap-2">
                    <Layers className="h-4 w-4" />
                    Execution Steps ({planResult.plan.steps.length})
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <ScrollArea className="h-64">
                    <div className="space-y-3">
                      {planResult.plan.steps.map((step, idx) => {
                        const PurposeIcon = PURPOSE_ICONS[step.purpose] || Zap;
                        return (
                          <div
                            key={step.id}
                            className="p-3 bg-muted rounded-lg space-y-2"
                          >
                            {/* Step Header */}
                            <div className="flex items-center justify-between">
                              <div className="flex items-center gap-2">
                                <Badge variant="outline" className="text-xs">
                                  Step {idx}
                                </Badge>
                                <Badge className={PURPOSE_COLORS[step.purpose]}>
                                  <PurposeIcon className="h-3 w-3 mr-1" />
                                  {step.purpose}
                                </Badge>
                              </div>
                              <span className="text-sm font-medium">{step.model}</span>
                            </div>

                            {/* Step Details */}
                            <div className="grid grid-cols-3 gap-2 text-xs">
                              <div>
                                <span className="text-muted-foreground">Provider</span>
                                <div>{step.provider}</div>
                              </div>
                              <div>
                                <span className="text-muted-foreground">Timeout</span>
                                <div>{(step.timeout / 1000).toFixed(0)}s</div>
                              </div>
                              <div>
                                <span className="text-muted-foreground">Retry</span>
                                <div>{step.retryCount}x</div>
                              </div>
                            </div>

                            {/* Condition */}
                            {step.condition && (
                              <div className="flex items-center gap-1 text-xs text-yellow-600">
                                <Activity className="h-3 w-3" />
                                Condition: {step.condition.type}
                                {step.condition.threshold &&
                                  ` (${(step.condition.threshold * 100).toFixed(0)}%)`}
                              </div>
                            )}

                            {/* Dependencies */}
                            {step.dependsOn.length > 0 && (
                              <div className="flex items-center gap-1 text-xs text-muted-foreground">
                                <ArrowRight className="h-3 w-3" />
                                Depends on: {step.dependsOn.map((d) => d.split("_").pop()).join(", ")}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </ScrollArea>
                </CardContent>
              </Card>
            </div>
          )}
        </TabsContent>

        {/* Strategy Details Tab */}
        <TabsContent value="strategies">
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {strategies.map((strategy) => (
              <Card key={strategy.id}>
                <CardHeader className="pb-2">
                  <div className="flex items-center gap-2">
                    <div className={`w-4 h-4 rounded-full ${STRATEGY_COLORS[strategy.id]}`} />
                    <CardTitle className="text-sm">{strategy.name}</CardTitle>
                  </div>
                  <CardDescription>{strategy.description}</CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="text-sm">
                    <span className="text-muted-foreground">When to use:</span>
                    <p className="mt-1">{strategy.when}</p>
                  </div>
                  <div className="text-sm">
                    <span className="text-muted-foreground">Use case:</span>
                    <p className="mt-1">{strategy.useCase}</p>
                  </div>
                  <div className="grid grid-cols-3 gap-2 pt-2 border-t">
                    <div className="text-center">
                      <div className="text-xs text-muted-foreground">Cost</div>
                      <div className="text-sm font-medium">{strategy.cost}</div>
                    </div>
                    <div className="text-center">
                      <div className="text-xs text-muted-foreground">Latency</div>
                      <div className="text-sm font-medium">{strategy.latency}</div>
                    </div>
                    <div className="text-center">
                      <div className="text-xs text-muted-foreground">Reliability</div>
                      <div className="text-sm font-medium">{strategy.reliability}</div>
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </TabsContent>

        {/* Architecture Tab */}
        <TabsContent value="architecture">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Layers className="h-5 w-5 text-purple-500" />
                Execution Planner Architecture
              </CardTitle>
              <CardDescription>Stage 6: AI Operating System - Execution Orchestration</CardDescription>
            </CardHeader>
            <CardContent>
              <pre className="text-xs bg-muted p-4 rounded-md overflow-x-auto">
{`┌─────────────────────────────────────────────────────────────────────────┐
│                    EXECUTION PLANNER                                     │
│                                                                          │
│   "From routing requests to orchestrating execution."                    │
│                                                                          │
│   ┌───────────────────────────────────────────────────────────────────┐  │
│   │ INPUT                                                             │  │
│   │   WorkloadIntent + Model Matches                                  │  │
│   │                                                                    │  │
│   │   type: code | reasoning | chat | ...                             │  │
│   │   complexity: low | medium | high                                  │  │
│   │   latencySensitivity: realtime | interactive | batch             │  │
│   │   reliabilityRequirement: best_effort | production | critical    │  │
│   └───────────────────────────────────────────────────────────────────┘  │
│                              ↓                                           │
│   ┌───────────────────────────────────────────────────────────────────┐  │
│   │ STRATEGY SELECTION                                                │  │
│   │                                                                    │  │
│   │   Rules (priority order):                                         │  │
│   │   1. Critical reliability → Consensus                             │  │
│   │   2. Realtime latency → Parallel hedge                            │  │
│   │   3. Degraded health → Fallback                                   │  │
│   │   4. High complexity → Cascade                                    │  │
│   │   5. High cost sensitivity → Cascade                              │  │
│   │   6. Default → Single                                             │  │
│   └───────────────────────────────────────────────────────────────────┘  │
│                              ↓                                           │
│   ┌───────────────────────────────────────────────────────────────────┐  │
│   │ EXECUTION STRATEGIES                                              │  │
│   │                                                                    │  │
│   │   SINGLE        → [Model A]                                        │  │
│   │                   Best model for the job                          │  │
│   │                                                                    │  │
│   │   FALLBACK     → [Fast Model] ─fail→ [Strong Model]               │  │
│   │                   Reliability through backup                      │  │
│   │                                                                    │  │
│   │   PARALLEL     → [Model A] ← race → [Model B]                     │  │
│   │   (Hedge)          ↓ take fastest, cancel other                   │  │
│   │                   Reduces P99 latency 30-60%                      │  │
│   │                                                                    │  │
│   │   CASCADE      → [Cheap Model] ─low conf→ [Strong Model]          │  │
│   │                   Cost reduction 40-70%                           │  │
│   │                                                                    │  │
│   │   CONSENSUS    → [Model A] [Model B] [Model C]                    │  │
│   │                   ↓ require agreement                             │  │
│   │                   Highest reliability                             │  │
│   └───────────────────────────────────────────────────────────────────┘  │
│                              ↓                                           │
│   ┌───────────────────────────────────────────────────────────────────┐  │
│   │ EXECUTION PLAN                                                    │  │
│   │                                                                    │  │
│   │   {                                                                │  │
│   │     id: "plan_abc123",                                             │  │
│   │     strategy: "cascade",                                           │  │
│   │     steps: [                                                       │  │
│   │       { model: "gpt-4o-mini", purpose: "classifier" },            │  │
│   │       { model: "claude-3.5-sonnet", purpose: "primary",           │  │
│   │         condition: { type: "on_low_confidence", threshold: 0.7 }} │  │
│   │     ],                                                             │  │
│   │     estimatedDuration: 4500,                                       │  │
│   │     estimatedCost: 0.0025                                          │  │
│   │   }                                                                │  │
│   └───────────────────────────────────────────────────────────────────┘  │
└─────────────────────────────────────────────────────────────────────────┘`}
              </pre>

              <div className="mt-4 space-y-2">
                <h4 className="font-medium">Key Innovations:</h4>
                <ul className="text-sm text-muted-foreground space-y-1 list-disc list-inside">
                  <li><strong>Multi-Strategy Execution:</strong> Different strategies for different requirements</li>
                  <li><strong>Parallel Hedge:</strong> Run multiple models, take fastest (Google/OpenAI pattern)</li>
                  <li><strong>Cascade Reasoning:</strong> Start cheap, escalate if needed (40-70% cost savings)</li>
                  <li><strong>Execution Graph:</strong> Steps with dependencies, conditions, and timeouts</li>
                  <li><strong>Adaptive Planning:</strong> Strategy selection based on intent + model health</li>
                </ul>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
