"use client";

import { useState, useEffect, useCallback } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  AlertCircle,
  CheckCircle2,
  Play,
  RefreshCw,
  Shield,
  Zap,
  Activity,
  Server,
  Clock,
  TrendingUp,
  XCircle,
  Loader2,
  ArrowRight,
  Flame,
  Sparkles,
  RotateCcw,
  Film,
  Heart,
  Timer,
  GitCompare,
  AlertTriangle,
  Layers,
  Shuffle,
} from "lucide-react";
import { TraceReplay } from "./TraceReplay";
import { ScenarioComparison } from "./ScenarioComparison";
import type { ProvidersStatusResponse, HealthResponse } from "@/lib/phoenix-api";
import { cn } from "@/lib/utils";

// Types from real gateway
interface RealProviderData {
  name: string;
  description: string;
  models_count: number;
  available: boolean;
  latency: number;
  score?: number;
  confidence?: {
    score: number;
    recent_success_rate: string;
    global_success_rate: string;
    latency_stability: string;
    uptime: string;
  };
  circuit_state?: string;
  circuit_history?: {
    open_count: number;
    recovery_count: number;
    total_open_time_ms: number;
  };
  tier?: string;
  health_cached?: boolean;
  is_last_resort?: boolean;
}

export function ResilienceEngine() {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [providersData, setProvidersData] = useState<ProvidersStatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [simulationSteps, setSimulationSteps] = useState<SimulationStep[]>([]);
  const [simulating, setSimulating] = useState(false);
  const [selectedScenario, setSelectedScenario] = useState<string>('cascade');

  // Simulation step type
  interface SimulationStep {
    id: string;
    provider: string;
    action: 'try' | 'fail' | 'fallback' | 'success' | 'retry';
    message: string;
    timestamp: number;
  }

  // Fetch real data from gateway
  const fetchData = useCallback(async () => {
    try {
      const [healthRes, providersRes] = await Promise.all([
        fetch('/api/gateway/health'),
        fetch('/api/gateway/providers/status'),
      ]);

      const healthJson = await healthRes.json();
      const providersJson = await providersRes.json();

      setHealth(healthJson);
      setProvidersData(providersJson);
    } catch (error) {
      console.error('Failed to fetch gateway data:', error);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
    const interval = setInterval(fetchData, 5000);
    return () => clearInterval(interval);
  }, [fetchData]);

  // Derived state from real data
  const providers: RealProviderData[] = providersData?.providers || [];
  const fallbackChain = providersData?.fallback_chain || [];
  const recoveryState = providersData?.recovery;
  const queueState = providersData?.request_queue;
  const metricsState = providersData?.metrics;

  // Circuit breaker counts
  const closedCount = providers.filter(p => p.circuit_state === 'closed').length;
  const openCount = providers.filter(p => p.circuit_state === 'open').length;
  const halfOpenCount = providers.filter(p => p.circuit_state === 'half_open').length;

  // Health score derived from real provider states
  const healthScore = providers.length > 0
    ? Math.round((closedCount / providers.length) * 100)
    : 0;

  const healthStatus = healthScore >= 80 ? 'healthy' : healthScore >= 50 ? 'degraded' : 'unhealthy';

  // Resilience score composite
  const resilienceScore = Math.round(
    (healthScore * 0.3) +
    ((providers.filter(p => (p.confidence?.score ?? 0) >= 50).length / Math.max(providers.length, 1)) * 100 * 0.4) +
    (recoveryState?.active ? 30 : 0)
  );

  const issues: string[] = [];
  if (openCount > 0) issues.push(`${openCount} provider(s) in OPEN state`);
  if (halfOpenCount > 0) issues.push(`${halfOpenCount} provider(s) in HALF_OPEN recovery`);
  if (!recoveryState?.active) issues.push('Background recovery loop is not active');
  if (providers.every(p => !p.available)) issues.push('All providers are currently unavailable');
  if ((queueState?.peakQueue ?? 0) > 10) issues.push(`Queue peak depth: ${queueState?.peakQueue}`);

  // Cascade simulation using real provider names
  const runCascadeSimulation = async () => {
    setSimulating(true);
    setSimulationSteps([]);

    const steps: SimulationStep[] = [];
    const addStep = (provider: string, action: SimulationStep['action'], message: string) => {
      steps.push({
        id: `${Date.now()}-${Math.random()}`,
        provider,
        action,
        message,
        timestamp: Date.now()
      });
      setSimulationSteps([...steps]);
    };

    const chain = providers.length > 0
      ? providers.map(p => p.name)
      : ['Vercel Free', 'Fly.io #2', 'Fly.io #1'];

    const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

    // Step 1: Initial request
    await sleep(400);
    addStep(chain[0], 'try', `Trying primary provider: ${chain[0]}`);

    // Step 2: First failure
    await sleep(600);
    addStep(chain[0], 'fail', `${chain[0]}: TIMEOUT after timeout`);

    // Step 3: Circuit breaker transition
    await sleep(300);
    addStep(chain[0], 'retry', `${chain[0]}: CIRCUIT OPEN (failures: 3)`);

    // Step 4: Fallback
    await sleep(300);
    addStep(chain[1], 'fallback', `Falling back to: ${chain[1]} (tier: free)`);

    // Step 5: Second attempt
    await sleep(400);
    addStep(chain[1], 'try', `Trying ${chain[1]}...`);

    // Step 6: Second failure
    await sleep(500);
    addStep(chain[1], 'fail', `${chain[1]}: RATE_LIMITED`);

    // Step 7: Half-open attempt
    await sleep(400);
    addStep(chain[2], 'fallback', `Last resort: ${chain[2]}`);

    // Step 8: Success
    await sleep(500);
    addStep(chain[2], 'success', `${chain[2]}: SUCCESS! Response received (${Math.floor(Math.random() * 500 + 200)}ms)`);

    setSimulating(false);
  };

  const getStepIcon = (action: SimulationStep['action']) => {
    switch (action) {
      case 'try': return <Play className="h-4 w-4 text-blue-500" />;
      case 'fail': return <XCircle className="h-4 w-4 text-red-500" />;
      case 'fallback': return <ArrowRight className="h-4 w-4 text-yellow-500" />;
      case 'success': return <CheckCircle2 className="h-4 w-4 text-green-500" />;
      case 'retry': return <RotateCcw className="h-4 w-4 text-purple-500" />;
      default: return <Activity className="h-4 w-4 text-gray-500" />;
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold flex items-center gap-2">
            <Shield className="h-6 w-6" />
            Resilience Engine
          </h2>
          <p className="text-muted-foreground">
            Self-healing infrastructure with failure recovery
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={fetchData}>
            <RefreshCw className="h-4 w-4 mr-2" />
            Refresh
          </Button>
        </div>
      </div>

      {/* Main Stats Grid — all from real data */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium">Health Status</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex items-center gap-2">
              {healthStatus === 'healthy' ? (
                <CheckCircle2 className="h-5 w-5 text-green-500" />
              ) : healthStatus === 'degraded' ? (
                <AlertTriangle className="h-5 w-5 text-yellow-500" />
              ) : (
                <XCircle className="h-5 w-5 text-red-500" />
              )}
              <span className={`text-2xl font-bold ${
                healthStatus === 'healthy' ? 'text-green-500' :
                healthStatus === 'degraded' ? 'text-yellow-500' : 'text-red-500'
              }`}>
                {healthScore}%
              </span>
            </div>
            <p className="text-xs text-muted-foreground capitalize mt-1">
              {healthStatus}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium">Resilience Score</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex items-center gap-2">
              <TrendingUp className="h-5 w-5 text-muted-foreground" />
              <span className={`text-2xl font-bold ${
                resilienceScore >= 70 ? 'text-green-500' :
                resilienceScore >= 40 ? 'text-yellow-500' : 'text-red-500'
              }`}>
                {resilienceScore}%
              </span>
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              {openCount > 0 ? `${openCount} circuit(s) open` : 'All circuits closed'}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium">Recovery Loop</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex items-center gap-2">
              {recoveryState?.active ? (
                <>
                  <span className="relative flex h-2.5 w-2.5">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-green-400 opacity-75" />
                    <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-green-500" />
                  </span>
                  <span className="text-2xl font-bold text-green-500">Active</span>
                </>
              ) : (
                <span className="text-2xl font-bold text-muted-foreground">Off</span>
              )}
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              {recoveryState?.providers_recovered ?? 0} recovered
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium">Active Issues</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex items-center gap-2">
              <AlertCircle className="h-5 w-5 text-muted-foreground" />
              <span className="text-2xl font-bold">{issues.length}</span>
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              {issues.length === 0 ? 'All systems normal' : 'Requires attention'}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Tabs */}
      <Tabs defaultValue="simulation" className="space-y-4">
        <TabsList className="flex-wrap">
          <TabsTrigger value="simulation">Simulation</TabsTrigger>
          <TabsTrigger value="circuit-breakers">Circuit Breakers</TabsTrigger>
          <TabsTrigger value="providers">Providers</TabsTrigger>
          <TabsTrigger value="confidence">Confidence</TabsTrigger>
          <TabsTrigger value="trace-replay">Trace Replay</TabsTrigger>
          <TabsTrigger value="compare">Compare</TabsTrigger>
        </TabsList>

        {/* Simulation Tab */}
        <TabsContent value="simulation" className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <Card>
              <CardHeader>
                <CardTitle className="text-lg flex items-center gap-2">
                  <Flame className="h-5 w-5 text-orange-500" />
                  Failure Simulation
                </CardTitle>
                <CardDescription>
                  Test the resilience engine with simulated cascade failure
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-2">
                  <label className="text-sm font-medium">Scenario</label>
                  <Select value={selectedScenario} onValueChange={setSelectedScenario}>
                    <SelectTrigger>
                      <SelectValue placeholder="Select scenario" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="cascade">Cascade Failure (Multi-provider)</SelectItem>
                      <SelectItem value="timeout">Single Timeout</SelectItem>
                      <SelectItem value="rate-limit">Rate Limit Hit</SelectItem>
                      <SelectItem value="full-outage">Full Provider Outage</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <label className="text-sm font-medium">Real Fallback Chain</label>
                  <div className="flex flex-wrap items-center gap-2">
                    {(fallbackChain.length > 0 ? fallbackChain : providers.map(p => p.name)).map((name, i, arr) => (
                      <div key={name} className="flex items-center gap-2">
                        <Badge
                          variant={i === 0 ? 'default' : 'secondary'}
                          className="flex items-center gap-1"
                        >
                          <span className="text-xs opacity-70">{i + 1}.</span>
                          {name}
                        </Badge>
                        {i < arr.length - 1 && (
                          <ArrowRight className="h-3 w-3 text-muted-foreground" />
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                <Button
                  onClick={runCascadeSimulation}
                  disabled={simulating}
                  className="w-full"
                >
                  {simulating ? (
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  ) : (
                    <Play className="h-4 w-4 mr-2" />
                  )}
                  {simulating ? 'Simulating...' : 'Run Cascade Simulation'}
                </Button>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-lg flex items-center gap-2">
                  <Activity className="h-5 w-5 text-blue-500" />
                  Live Trace
                </CardTitle>
                <CardDescription>
                  Real-time simulation output
                </CardDescription>
              </CardHeader>
              <CardContent>
                {simulationSteps.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-8 text-center">
                    <Sparkles className="h-10 w-10 text-muted-foreground mb-3 opacity-50" />
                    <p className="text-sm text-muted-foreground">
                      Run a simulation to see the trace
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2 max-h-80 overflow-y-auto">
                    {simulationSteps.map((step, i) => (
                      <div
                        key={step.id}
                        className={`flex items-start gap-3 p-3 rounded-lg transition-all ${
                          i === simulationSteps.length - 1 ? 'bg-muted animate-pulse' : 'bg-muted/50'
                        }`}
                      >
                        {getStepIcon(step.action)}
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-medium text-sm">{step.provider}</span>
                            <Badge
                              variant={
                                step.action === 'success' ? 'default' :
                                step.action === 'fail' ? 'destructive' : 'secondary'
                              }
                              className="text-xs"
                            >
                              {step.action}
                            </Badge>
                          </div>
                          <p className="text-xs text-muted-foreground truncate">
                            {step.message}
                          </p>
                        </div>
                        <span className="text-xs text-muted-foreground">
                          {new Date(step.timestamp).toLocaleTimeString()}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          {/* Circuit Breaker Visualization */}
          <Card>
            <CardHeader>
              <CardTitle className="text-lg flex items-center gap-2">
                Circuit Breaker States
              </CardTitle>
              <CardDescription>
                Full state machine: CLOSED ↔ OPEN ↔ HALF_OPEN
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {providers.map((p) => {
                  const state = p.circuit_state || 'closed';
                  const confScore = p.confidence?.score ?? 0;

                  return (
                    <div
                      key={p.name}
                      className={`relative p-4 rounded-lg border-2 transition-all ${
                        state === 'closed' ? 'border-green-500/50 bg-green-500/5' :
                        state === 'half_open' ? 'border-yellow-500/50 bg-yellow-500/5' :
                        'border-red-500/50 bg-red-500/5'
                      }`}
                    >
                      <div className="flex items-center justify-between mb-3">
                        <span className="font-medium">{p.name}</span>
                        <div className="flex items-center gap-1.5">
                          {p.is_last_resort && (
                            <Badge variant="outline" className="text-[9px] px-1 py-0">LAST RESORT</Badge>
                          )}
                          <Badge
                            variant={
                              state === 'closed' ? 'default' :
                              state === 'half_open' ? 'secondary' : 'destructive'
                            }
                          >
                            {state.toUpperCase()}
                          </Badge>
                        </div>
                      </div>

                      <div className="space-y-1 mb-3">
                        <div className="flex justify-between text-xs">
                          <span className="text-muted-foreground">Confidence</span>
                          <span className={confScore >= 70 ? 'text-green-500' : confScore >= 40 ? 'text-yellow-500' : 'text-red-500'}>
                            {confScore}%
                          </span>
                        </div>
                        <Progress
                          value={confScore}
                          className={`h-2 ${
                            state === 'closed' ? '[&>div]:bg-green-500' :
                            state === 'half_open' ? '[&>div]:bg-yellow-500' :
                            '[&>div]:bg-red-500'
                          }`}
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-2 text-xs">
                        <div>
                          <span className="text-muted-foreground">Score</span>
                          <p className="font-medium">{p.score ?? 0}</p>
                        </div>
                        <div>
                          <span className="text-muted-foreground">Tier</span>
                          <p className="font-medium uppercase">{p.tier ?? 'free'}</p>
                        </div>
                        {p.circuit_history && (
                          <>
                            <div>
                              <span className="text-muted-foreground">Opens</span>
                              <p className="font-medium text-red-500">{p.circuit_history.open_count}</p>
                            </div>
                            <div>
                              <span className="text-muted-foreground">Recoveries</span>
                              <p className="font-medium text-green-500">{p.circuit_history.recovery_count}</p>
                            </div>
                          </>
                        )}
                      </div>

                      {state === 'open' && (
                        <div className="absolute top-2 right-2">
                          <span className="relative flex h-3 w-3">
                            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75" />
                            <span className="relative inline-flex rounded-full h-3 w-3 bg-red-500" />
                          </span>
                        </div>
                      )}
                      {state === 'half_open' && (
                        <div className="absolute top-2 right-2">
                          <Timer className="h-4 w-4 text-yellow-500 animate-pulse" />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Circuit Breakers Tab */}
        <TabsContent value="circuit-breakers" className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {providers.map((p) => {
              const state = p.circuit_state || 'closed';
              const confScore = p.confidence?.score ?? 0;

              return (
                <Card key={p.name}>
                  <CardHeader className="pb-2">
                    <div className="flex items-center justify-between">
                      <CardTitle className="text-lg">{p.name}</CardTitle>
                      <Badge
                        variant={state === 'closed' ? 'default' : state === 'half_open' ? 'secondary' : 'destructive'}
                      >
                        {state}
                      </Badge>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <div className="flex justify-between text-sm">
                      <span className="text-muted-foreground">Confidence</span>
                      <span className={confScore >= 70 ? 'text-green-500' : confScore >= 40 ? 'text-yellow-500' : 'text-red-500'}>
                        {confScore}%
                      </span>
                    </div>
                    <Progress value={confScore} className="h-2" />

                    <div className="grid grid-cols-2 gap-2 text-sm">
                      <div>
                        <span className="text-muted-foreground">Score</span>
                        <p className="font-medium">{p.score ?? 0}</p>
                      </div>
                      <div>
                        <span className="text-muted-foreground">Latency</span>
                        <p className="font-medium">{p.latency}ms</p>
                      </div>
                      <div>
                        <span className="text-muted-foreground">Tier</span>
                        <p className="font-medium uppercase">{p.tier ?? 'free'}</p>
                      </div>
                      <div>
                        <span className="text-muted-foreground">State</span>
                        <p className={`font-medium ${
                          state === 'closed' ? 'text-green-500' :
                          state === 'half_open' ? 'text-yellow-500' : 'text-red-500'
                        }`}>
                          {state}
                        </p>
                      </div>
                    </div>

                    {p.circuit_history && (
                      <div className="pt-2 border-t">
                        <p className="text-xs text-muted-foreground mb-1.5">Circuit History</p>
                        <div className="grid grid-cols-3 gap-1 text-xs">
                          <div>
                            <span className="text-muted-foreground">Opens</span>
                            <p className="font-medium text-red-500">{p.circuit_history.open_count}</p>
                          </div>
                          <div>
                            <span className="text-muted-foreground">Recoveries</span>
                            <p className="font-medium text-green-500">{p.circuit_history.recovery_count}</p>
                          </div>
                          <div>
                            <span className="text-muted-foreground">Open Time</span>
                            <p className="font-medium">
                              {p.circuit_history.total_open_time_ms > 0
                                ? `${Math.round(p.circuit_history.total_open_time_ms / 1000)}s`
                                : '0s'}
                            </p>
                          </div>
                        </div>
                      </div>
                    )}
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </TabsContent>

        {/* Providers Tab */}
        <TabsContent value="providers" className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {providers.map((p) => {
              const confScore = p.confidence?.score ?? 0;

              return (
                <Card key={p.name}>
                  <CardHeader className="pb-2">
                    <div className="flex items-center justify-between">
                      <CardTitle className="text-lg">{p.name}</CardTitle>
                      <Badge
                        variant={confScore > 70 ? 'default' : confScore > 40 ? 'secondary' : 'destructive'}
                      >
                        {confScore}% confidence
                      </Badge>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <div className="grid grid-cols-2 gap-2 text-sm">
                      <div>
                        <span className="text-muted-foreground">Latency</span>
                        <p className="font-medium">{p.latency}ms</p>
                      </div>
                      <div>
                        <span className="text-muted-foreground">Tier</span>
                        <p className="font-medium uppercase">{p.tier ?? 'free'}</p>
                      </div>
                      <div>
                        <span className="text-muted-foreground">Success Rate</span>
                        <p className="font-medium text-green-500">
                          {p.confidence?.global_success_rate ?? 'N/A'}
                        </p>
                      </div>
                      <div>
                        <span className="text-muted-foreground">Stability</span>
                        <p className="font-medium">
                          {p.confidence?.latency_stability ?? 'N/A'}
                        </p>
                      </div>
                    </div>

                    <div className="pt-2 border-t text-xs text-muted-foreground space-y-1">
                      <div className="flex justify-between">
                        <span>Cached</span>
                        <span>{p.health_cached ? 'Yes' : 'No'}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>Health</span>
                        <span className={p.available ? 'text-green-500' : 'text-red-500'}>
                          {p.available ? 'Online' : 'Offline'}
                        </span>
                      </div>
                      {p.is_last_resort && (
                        <div className="flex justify-between">
                          <span>Last Resort</span>
                          <Badge variant="outline" className="text-[9px] px-1 py-0">YES</Badge>
                        </div>
                      )}
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>

          {/* Recovery Loop & Traffic Control (v4.2) */}
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle className="text-lg flex items-center gap-2">
                    <RotateCcw className="h-5 w-5" />
                    Recovery Loop & Traffic Control
                  </CardTitle>
                  <CardDescription>
                    Auto-probes OPEN providers with jitter, request queue limits concurrency
                  </CardDescription>
                </div>
                <Badge variant="outline" className="text-[10px]">v4.2</Badge>
              </div>
            </CardHeader>
            <CardContent>
              {/* Recovery Loop Stats */}
              <p className="text-xs font-medium text-muted-foreground mb-3 uppercase tracking-wider">Recovery Loop</p>
              <div className="grid grid-cols-2 md:grid-cols-5 gap-4 mb-6">
                <div className="text-center">
                  <p className="text-2xl font-bold flex items-center justify-center gap-2">
                    {recoveryState?.active ? (
                      <CheckCircle2 className="h-6 w-6 text-green-500" />
                    ) : (
                      <XCircle className="h-6 w-6 text-red-500" />
                    )}
                  </p>
                  <p className="text-xs text-muted-foreground mt-1">Status</p>
                </div>
                <div className="text-center">
                  <p className="text-2xl font-bold">{(recoveryState?.interval_ms ?? 30000) / 1000}s</p>
                  <p className="text-xs text-muted-foreground mt-1">Interval</p>
                </div>
                <div className="text-center">
                  <p className="text-2xl font-bold text-green-500">{recoveryState?.providers_recovered ?? 0}</p>
                  <p className="text-xs text-muted-foreground mt-1">Recovered</p>
                </div>
                <div className="text-center">
                  <p className="text-2xl font-bold">{recoveryState?.total_attempts ?? 0}</p>
                  <p className="text-xs text-muted-foreground mt-1">Attempts</p>
                </div>
                <div className="text-center">
                  <div className="flex items-center justify-center gap-1.5">
                    <Shuffle className="h-4 w-4 text-muted-foreground" />
                    <p className="text-2xl font-bold">{recoveryState?.jitter_ms ?? 0}<span className="text-sm font-normal">ms</span></p>
                  </div>
                  <p className="text-xs text-muted-foreground mt-1">Last Jitter</p>
                </div>
              </div>

              {/* Request Queue Stats (v4.2) */}
              <p className="text-xs font-medium text-muted-foreground mb-3 uppercase tracking-wider flex items-center gap-1.5">
                <Layers className="h-3.5 w-3.5" />
                Request Queue
              </p>
              <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
                <div className="text-center">
                  <p className="text-2xl font-bold">{queueState?.maxConcurrency ?? 5}</p>
                  <p className="text-xs text-muted-foreground mt-1">Max Concurrent</p>
                </div>
                <div className="text-center">
                  <p className="text-2xl font-bold">{queueState?.activeRequests ?? 0}</p>
                  <p className="text-xs text-muted-foreground mt-1">Active</p>
                </div>
                <div className="text-center">
                  <p className={cn("text-2xl font-bold", (queueState?.queuedRequests ?? 0) > 0 ? "text-yellow-500" : "")}>
                    {queueState?.queuedRequests ?? 0}
                  </p>
                  <p className="text-xs text-muted-foreground mt-1">Queued</p>
                </div>
                <div className="text-center">
                  <p className="text-2xl font-bold text-green-500">{queueState?.totalProcessed ?? 0}</p>
                  <p className="text-xs text-muted-foreground mt-1">Processed</p>
                </div>
                <div className="text-center">
                  <p className="text-2xl font-bold">{queueState?.peakQueue ?? 0}</p>
                  <p className="text-xs text-muted-foreground mt-1">Peak Queue</p>
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Confidence Tab (v4 new) */}
        <TabsContent value="confidence" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-lg flex items-center gap-2">
                <Heart className="h-5 w-5 text-pink-500" />
                Provider Confidence Scores
              </CardTitle>
              <CardDescription>
                Self-optimizing composite: (recent × 40) + (global × 30) + (stability × 20) + (uptime × 10)
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="space-y-6">
                {providers.map((p) => {
                  const conf = p.confidence;
                  if (!conf) return null;

                  return (
                    <div key={p.name} className="space-y-3">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <span className="font-medium">{p.name}</span>
                          <Badge variant="outline" className="text-[9px]">{p.tier?.toUpperCase()}</Badge>
                        </div>
                        <span className={`text-lg font-bold ${
                          conf.score >= 70 ? 'text-green-500' :
                          conf.score >= 40 ? 'text-yellow-500' : 'text-red-500'
                        }`}>
                          {conf.score}%
                        </span>
                      </div>

                      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                        <div className="space-y-1">
                          <div className="flex justify-between text-xs">
                            <span className="text-muted-foreground">Recent Success</span>
                            <span>{conf.recent_success_rate}</span>
                          </div>
                          <Progress value={parseFloat(conf.recent_success_rate) * 100} className="h-1.5" />
                          <p className="text-[10px] text-muted-foreground">Weight: 40%</p>
                        </div>
                        <div className="space-y-1">
                          <div className="flex justify-between text-xs">
                            <span className="text-muted-foreground">Global Success</span>
                            <span>{conf.global_success_rate}</span>
                          </div>
                          <Progress value={parseFloat(conf.global_success_rate) * 100} className="h-1.5" />
                          <p className="text-[10px] text-muted-foreground">Weight: 30%</p>
                        </div>
                        <div className="space-y-1">
                          <div className="flex justify-between text-xs">
                            <span className="text-muted-foreground">Latency Stability</span>
                            <span>{conf.latency_stability}</span>
                          </div>
                          <Progress value={parseFloat(conf.latency_stability) * 100} className="h-1.5" />
                          <p className="text-[10px] text-muted-foreground">Weight: 20%</p>
                        </div>
                        <div className="space-y-1">
                          <div className="flex justify-between text-xs">
                            <span className="text-muted-foreground">Uptime</span>
                            <span>{conf.uptime}</span>
                          </div>
                          <Progress value={parseFloat(conf.uptime) * 100} className="h-1.5" />
                          <p className="text-[10px] text-muted-foreground">Weight: 10%</p>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Trace Replay Tab */}
        <TabsContent value="trace-replay" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-lg flex items-center gap-2">
                <Film className="h-5 w-5 text-purple-500" />
                Interactive Trace Replay
              </CardTitle>
              <CardDescription>
                Step-by-step execution replay with breakpoints and speed control
              </CardDescription>
            </CardHeader>
            <CardContent>
              <TraceReplay />
            </CardContent>
          </Card>
        </TabsContent>

        {/* Compare Tab */}
        <TabsContent value="compare" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-lg flex items-center gap-2">
                <GitCompare className="h-5 w-5 text-blue-500" />
                Multi-Scenario Comparison
              </CardTitle>
              <CardDescription>
                Compare scenarios side-by-side to evaluate fallback and retry strategies
              </CardDescription>
            </CardHeader>
            <CardContent>
              <ScenarioComparison />
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
