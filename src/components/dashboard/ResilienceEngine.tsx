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
  AlertTriangle,
  Activity,
  Server,
  Clock,
  TrendingUp,
  XCircle,
  Loader2,
  ChevronDown,
  ChevronUp,
  ArrowRight,
  Flame,
  Sparkles,
  RotateCcw,
  Film,
} from "lucide-react";
import { TraceReplay } from "./TraceReplay";
import { ScenarioComparison } from "./ScenarioComparison";
import { GitCompare } from "lucide-react";

// Types
interface HealthStatus {
  score: number;
  status: 'healthy' | 'degraded' | 'unhealthy';
  issues: string[];
  providerHealth: Record<string, number>;
  lastCheck: number;
}

interface ResilienceScore {
  overall: number;
  breakdown: {
    failureRecovery: number;
    providerStability: number;
    executionSafety: number;
    rateHandling: number;
  };
  weakestArea: string;
  recommendations: string[];
}

interface CircuitBreakerStats {
  state: 'closed' | 'open' | 'half_open';
  failures: number;
  successes: number;
  totalCalls: number;
  health: number;
  provider: string;
}

interface ProviderStats {
  successes: number;
  failures: number;
  successRate: number;
  avgLatency: number;
  health: number;
}

interface StressTestResult {
  scenario: string;
  passed: boolean;
  score: number;
  duration: number;
  details: string;
  checks: { name: string; passed: boolean; message: string }[];
}

interface SimulationStep {
  id: string;
  provider: string;
  action: 'try' | 'fail' | 'fallback' | 'success' | 'retry';
  message: string;
  timestamp: number;
}

export function ResilienceEngine() {
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [score, setScore] = useState<ResilienceScore | null>(null);
  const [circuitBreakers, setCircuitBreakers] = useState<Record<string, CircuitBreakerStats>>({});
  const [providers, setProviders] = useState<Record<string, ProviderStats>>({});
  const [fallbackChain, setFallbackChain] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [runningTest, setRunningTest] = useState(false);
  const [testResults, setTestResults] = useState<{
    totalScore: number;
    passed: number;
    failed: number;
    results: StressTestResult[];
  } | null>(null);
  const [expandedTests, setExpandedTests] = useState<Set<string>>(new Set());

  // Simulation state
  const [simulating, setSimulating] = useState(false);
  const [simulationSteps, setSimulationSteps] = useState<SimulationStep[]>([]);
  const [selectedScenario, setSelectedScenario] = useState<string>('cascade');

  // Fetch all data
  const fetchData = useCallback(async () => {
    try {
      const response = await fetch('/api/resilience');
      const data = await response.json();
      setHealth(data.health);
      setScore(data.score);
      setCircuitBreakers(data.circuitBreakers || {});
      setProviders(data.providers || {});
      setFallbackChain(data.fallbackChain || []);
    } catch (error) {
      console.error('Failed to fetch resilience data:', error);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
    const interval = setInterval(fetchData, 5000);
    return () => clearInterval(interval);
  }, [fetchData]);

  // Run stress tests
  const runStressTests = async () => {
    setRunningTest(true);
    try {
      const response = await fetch('/api/resilience', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'run-stress-tests' })
      });
      const data = await response.json();
      setTestResults(data);
    } catch (error) {
      console.error('Failed to run stress tests:', error);
    } finally {
      setRunningTest(false);
    }
  };

  // Execute test with failure
  const executeWithFailure = async (provider: string, failureType: string) => {
    try {
      const response = await fetch('/api/resilience', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'execute',
          goal: 'Test failure recovery',
          provider,
          simulateFailure: failureType
        })
      });
      const result = await response.json();
      console.log('Execution result:', result);
      fetchData();
    } catch (error) {
      console.error('Execution failed:', error);
    }
  };

  // Run cascade simulation
  const runCascadeSimulation = async () => {
    setSimulating(true);
    setSimulationSteps([]);

    const steps: SimulationStep[] = [];
    const addStep = (provider: string, action: SimulationStep['action'], message: string) => {
      const step: SimulationStep = {
        id: `${Date.now()}-${Math.random()}`,
        provider,
        action,
        message,
        timestamp: Date.now()
      };
      steps.push(step);
      setSimulationSteps([...steps]);
    };

    // Simulate cascade failure scenario
    const chain = fallbackChain.length > 0 ? fallbackChain : ['openai', 'anthropic', 'ollama'];

    // Step 1: Initial request
    await sleep(500);
    addStep(chain[0], 'try', `Trying primary provider: ${chain[0]}`);

    // Step 2: First failure
    await sleep(800);
    addStep(chain[0], 'fail', `${chain[0]}: TIMEOUT after 30s`);

    // Step 3: Fallback to second
    await sleep(300);
    addStep(chain[1], 'fallback', `Falling back to: ${chain[1]}`);

    // Step 4: Second attempt
    await sleep(500);
    addStep(chain[1], 'try', `Trying ${chain[1]}...`);

    // Step 5: Second failure
    await sleep(700);
    addStep(chain[1], 'fail', `${chain[1]}: RATE_LIMITED`);

    // Step 6: Final fallback
    await sleep(300);
    addStep(chain[2], 'fallback', `Final fallback to: ${chain[2]}`);

    // Step 7: Success
    await sleep(600);
    addStep(chain[2], 'success', `${chain[2]}: SUCCESS! Response received`);

    // Step 8: Update stats
    await sleep(200);
    fetchData();

    setSimulating(false);
  };

  // Run full cascade test (real)
  const runRealCascadeTest = async () => {
    setSimulating(true);
    setSimulationSteps([]);

    const chain = fallbackChain.length > 0 ? fallbackChain : ['openai', 'anthropic', 'ollama'];

    // Inject failures on first 2 providers
    const addStep = (provider: string, action: SimulationStep['action'], message: string) => {
      setSimulationSteps(prev => [...prev, {
        id: `${Date.now()}-${Math.random()}`,
        provider,
        action,
        message,
        timestamp: Date.now()
      }]);
    };

    addStep(chain[0], 'try', `Injecting failures on ${chain[0]} and ${chain[1]}...`);

    try {
      // Inject failures
      await fetch('/api/resilience', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'inject-failure',
          provider: chain[0],
          type: 'provider_timeout'
        })
      });

      await fetch('/api/resilience', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'inject-failure',
          provider: chain[1],
          type: 'rate_limited'
        })
      });

      await sleep(500);
      addStep(chain[0], 'fail', `Injected: TIMEOUT on ${chain[0]}`);
      addStep(chain[1], 'fail', `Injected: RATE_LIMITED on ${chain[1]}`);

      await sleep(300);
      addStep(chain[2], 'fallback', `Expecting fallback to: ${chain[2]}`);

      // Execute with failures
      const response = await fetch('/api/resilience', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'execute',
          goal: 'Test cascade failure recovery',
          provider: chain[0]
        })
      });

      const result = await response.json();

      await sleep(500);
      if (result.success) {
        addStep(result.trace?.provider || chain[2], 'success', `Recovered! Used: ${result.trace?.provider || chain[2]}`);
      } else {
        addStep('none', 'fail', `Failed: ${result.error?.message || 'Unknown error'}`);
      }

      // Clear failures
      await fetch('/api/resilience', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'clear-failures' })
      });

    } catch (error) {
      addStep('error', 'fail', `Error: ${(error as Error).message}`);
    }

    fetchData();
    setSimulating(false);
  };

  // Reset all circuit breakers
  const resetAllCircuits = async () => {
    // This would reset circuit breakers - for now just refresh
    fetchData();
  };

  // Helper
  const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

  // Get status color
  const getStatusColor = (status: string) => {
    switch (status) {
      case 'healthy':
      case 'closed':
        return 'text-green-500';
      case 'degraded':
      case 'half_open':
        return 'text-yellow-500';
      case 'unhealthy':
      case 'open':
        return 'text-red-500';
      default:
        return 'text-gray-500';
    }
  };

  // Get score color
  const getScoreColor = (score: number) => {
    if (score >= 80) return 'text-green-500';
    if (score >= 60) return 'text-yellow-500';
    return 'text-red-500';
  };

  // Get step icon
  const getStepIcon = (action: SimulationStep['action']) => {
    switch (action) {
      case 'try':
        return <Play className="h-4 w-4 text-blue-500" />;
      case 'fail':
        return <XCircle className="h-4 w-4 text-red-500" />;
      case 'fallback':
        return <ArrowRight className="h-4 w-4 text-yellow-500" />;
      case 'success':
        return <CheckCircle2 className="h-4 w-4 text-green-500" />;
      case 'retry':
        return <RotateCcw className="h-4 w-4 text-purple-500" />;
      default:
        return <Activity className="h-4 w-4 text-gray-500" />;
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
          <Button onClick={runStressTests} disabled={runningTest}>
            {runningTest ? (
              <Loader2 className="h-4 w-4 mr-2 animate-spin" />
            ) : (
              <Play className="h-4 w-4 mr-2" />
            )}
            Run Stress Tests
          </Button>
        </div>
      </div>

      {/* Main Stats Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Health Score */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium">Health Status</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex items-center gap-2">
              {health?.status === 'healthy' ? (
                <CheckCircle2 className="h-5 w-5 text-green-500" />
              ) : health?.status === 'degraded' ? (
                <AlertTriangle className="h-5 w-5 text-yellow-500" />
              ) : (
                <XCircle className="h-5 w-5 text-red-500" />
              )}
              <span className={`text-2xl font-bold ${getStatusColor(health?.status || '')}`}>
                {health?.score || 0}%
              </span>
            </div>
            <p className="text-xs text-muted-foreground capitalize mt-1">
              {health?.status || 'Unknown'}
            </p>
          </CardContent>
        </Card>

        {/* Resilience Score */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium">Resilience Score (RRS)</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex items-center gap-2">
              <TrendingUp className="h-5 w-5 text-muted-foreground" />
              <span className={`text-2xl font-bold ${getScoreColor(score?.overall || 0)}`}>
                {score?.overall || 0}%
              </span>
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              Weakest: {score?.weakestArea || 'N/A'}
            </p>
          </CardContent>
        </Card>

        {/* Providers */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium">Active Providers</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex items-center gap-2">
              <Server className="h-5 w-5 text-muted-foreground" />
              <span className="text-2xl font-bold">
                {Object.keys(providers).length}
              </span>
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              Fallback chain active
            </p>
          </CardContent>
        </Card>

        {/* Issues */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium">Active Issues</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex items-center gap-2">
              <AlertCircle className="h-5 w-5 text-muted-foreground" />
              <span className="text-2xl font-bold">
                {health?.issues?.length || 0}
              </span>
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              {health?.issues?.length === 0 ? 'All systems normal' : 'Requires attention'}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Tabs for detailed views */}
      <Tabs defaultValue="simulation" className="space-y-4">
        <TabsList className="flex-wrap">
          <TabsTrigger value="simulation">Simulation</TabsTrigger>
          <TabsTrigger value="trace-replay">Trace Replay</TabsTrigger>
          <TabsTrigger value="compare">Compare</TabsTrigger>
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="circuit-breakers">Circuit Breakers</TabsTrigger>
          <TabsTrigger value="providers">Providers</TabsTrigger>
          <TabsTrigger value="stress-tests">Stress Tests</TabsTrigger>
        </TabsList>

        {/* Simulation Tab - NEW */}
        <TabsContent value="simulation" className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Simulation Controls */}
            <Card>
              <CardHeader>
                <CardTitle className="text-lg flex items-center gap-2">
                  <Flame className="h-5 w-5 text-orange-500" />
                  Failure Simulation
                </CardTitle>
                <CardDescription>
                  Test the resilience engine with simulated failures
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {/* Scenario Selector */}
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

                {/* Fallback Chain Preview */}
                <div className="space-y-2">
                  <label className="text-sm font-medium">Fallback Chain</label>
                  <div className="flex flex-wrap items-center gap-2">
                    {(fallbackChain.length > 0 ? fallbackChain : ['openai', 'anthropic', 'ollama']).map((provider, i, arr) => (
                      <div key={provider} className="flex items-center gap-2">
                        <Badge 
                          variant={i === 0 ? 'default' : 'secondary'}
                          className="flex items-center gap-1"
                        >
                          <span className="text-xs opacity-70">{i + 1}.</span>
                          {provider}
                        </Badge>
                        {i < arr.length - 1 && (
                          <ArrowRight className="h-3 w-3 text-muted-foreground" />
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                {/* Action Buttons */}
                <div className="flex flex-wrap gap-2">
                  <Button 
                    onClick={runCascadeSimulation} 
                    disabled={simulating}
                    variant="outline"
                  >
                    {simulating ? (
                      <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    ) : (
                      <Play className="h-4 w-4 mr-2" />
                    )}
                    Simulate (Visual)
                  </Button>
                  <Button 
                    onClick={runRealCascadeTest} 
                    disabled={simulating}
                    className="bg-orange-500 hover:bg-orange-600"
                  >
                    <Flame className="h-4 w-4 mr-2" />
                    Real Test
                  </Button>
                  <Button variant="outline" onClick={resetAllCircuits}>
                    <RotateCcw className="h-4 w-4 mr-2" />
                    Reset
                  </Button>
                </div>
              </CardContent>
            </Card>

            {/* Simulation Output */}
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
              <CardTitle className="text-lg">Circuit Breaker States</CardTitle>
              <CardDescription>
                Visual representation of provider health
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {(fallbackChain.length > 0 ? fallbackChain : ['openai', 'anthropic', 'ollama']).map((provider) => {
                  const stats = circuitBreakers[provider];
                  const state = stats?.state || 'closed';
                  const healthPercent = (stats?.health || 1) * 100;

                  return (
                    <div 
                      key={provider}
                      className={`relative p-4 rounded-lg border-2 transition-all ${
                        state === 'closed' ? 'border-green-500/50 bg-green-500/5' :
                        state === 'half_open' ? 'border-yellow-500/50 bg-yellow-500/5' :
                        'border-red-500/50 bg-red-500/5'
                      }`}
                    >
                      {/* Provider Name */}
                      <div className="flex items-center justify-between mb-3">
                        <span className="font-medium">{provider}</span>
                        <Badge
                          variant={
                            state === 'closed' ? 'default' :
                            state === 'half_open' ? 'secondary' : 'destructive'
                          }
                        >
                          {state.toUpperCase()}
                        </Badge>
                      </div>

                      {/* Health Bar */}
                      <div className="space-y-1 mb-3">
                        <div className="flex justify-between text-xs">
                          <span className="text-muted-foreground">Health</span>
                          <span className={getScoreColor(healthPercent)}>
                            {healthPercent.toFixed(0)}%
                          </span>
                        </div>
                        <Progress 
                          value={healthPercent} 
                          className={`h-2 ${
                            state === 'closed' ? '[&>div]:bg-green-500' :
                            state === 'half_open' ? '[&>div]:bg-yellow-500' :
                            '[&>div]:bg-red-500'
                          }`}
                        />
                      </div>

                      {/* Stats */}
                      <div className="grid grid-cols-2 gap-2 text-xs">
                        <div>
                          <span className="text-muted-foreground">Success</span>
                          <p className="font-medium text-green-500">
                            {stats?.successes || 0}
                          </p>
                        </div>
                        <div>
                          <span className="text-muted-foreground">Failures</span>
                          <p className="font-medium text-red-500">
                            {stats?.failures || 0}
                          </p>
                        </div>
                      </div>

                      {/* Pulse indicator for active state */}
                      {state === 'open' && (
                        <div className="absolute top-2 right-2">
                          <span className="relative flex h-3 w-3">
                            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75"></span>
                            <span className="relative inline-flex rounded-full h-3 w-3 bg-red-500"></span>
                          </span>
                        </div>
                      )}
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

        {/* Compare Tab - Multi-Scenario Comparison */}
        <TabsContent value="compare" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-lg flex items-center gap-2">
                <GitCompare className="h-5 w-5 text-blue-500" />
                Multi-Scenario Comparison
              </CardTitle>
              <CardDescription>
                Compare 2-3 scenarios side-by-side to evaluate fallback and retry strategies
              </CardDescription>
            </CardHeader>
            <CardContent>
              <ScenarioComparison />
            </CardContent>
          </Card>
        </TabsContent>

        {/* Overview Tab */}
        <TabsContent value="overview" className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Score Breakdown */}
            <Card>
              <CardHeader>
                <CardTitle className="text-lg">Score Breakdown</CardTitle>
                <CardDescription>Detailed resilience metrics</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {score?.breakdown && Object.entries(score.breakdown).map(([key, value]) => (
                  <div key={key} className="space-y-1">
                    <div className="flex justify-between text-sm">
                      <span className="capitalize">{key.replace(/([A-Z])/g, ' $1').trim()}</span>
                      <span className={getScoreColor(value)}>{value}%</span>
                    </div>
                    <Progress value={value} className="h-2" />
                  </div>
                ))}
              </CardContent>
            </Card>

            {/* Recommendations */}
            <Card>
              <CardHeader>
                <CardTitle className="text-lg">Recommendations</CardTitle>
                <CardDescription>Actions to improve resilience</CardDescription>
              </CardHeader>
              <CardContent>
                <ul className="space-y-2">
                  {score?.recommendations?.map((rec, i) => (
                    <li key={i} className="flex items-start gap-2 text-sm">
                      <Zap className="h-4 w-4 text-yellow-500 mt-0.5 shrink-0" />
                      <span>{rec}</span>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>

            {/* Fallback Chain */}
            <Card>
              <CardHeader>
                <CardTitle className="text-lg">Fallback Chain</CardTitle>
                <CardDescription>Provider priority order</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="flex flex-wrap gap-2">
                  {fallbackChain.map((provider, i) => {
                    const health = providers[provider]?.health || 1;
                    return (
                      <Badge
                        key={provider}
                        variant={health > 0.7 ? 'default' : health > 0.3 ? 'secondary' : 'destructive'}
                        className="text-sm"
                      >
                        {i + 1}. {provider}
                        {health < 0.5 && <AlertTriangle className="h-3 w-3 ml-1" />}
                      </Badge>
                    );
                  })}
                </div>
              </CardContent>
            </Card>

            {/* Issues */}
            <Card>
              <CardHeader>
                <CardTitle className="text-lg">Current Issues</CardTitle>
                <CardDescription>Active problems detected</CardDescription>
              </CardHeader>
              <CardContent>
                {health?.issues?.length === 0 ? (
                  <div className="flex items-center gap-2 text-green-500">
                    <CheckCircle2 className="h-5 w-5" />
                    <span>No issues detected</span>
                  </div>
                ) : (
                  <ul className="space-y-2">
                    {health?.issues?.map((issue, i) => (
                      <li key={i} className="flex items-start gap-2 text-sm text-yellow-600 dark:text-yellow-400">
                        <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
                        <span>{issue}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        {/* Circuit Breakers Tab */}
        <TabsContent value="circuit-breakers" className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {Object.entries(circuitBreakers).map(([provider, stats]) => (
              <Card key={provider}>
                <CardHeader className="pb-2">
                  <div className="flex items-center justify-between">
                    <CardTitle className="text-lg">{provider}</CardTitle>
                    <Badge
                      variant={stats.state === 'closed' ? 'default' : stats.state === 'half_open' ? 'secondary' : 'destructive'}
                    >
                      {stats.state}
                    </Badge>
                  </div>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">Health</span>
                    <span className={getScoreColor(stats.health * 100)}>
                      {(stats.health * 100).toFixed(0)}%
                    </span>
                  </div>
                  <Progress value={stats.health * 100} className="h-2" />
                  
                  <div className="grid grid-cols-2 gap-2 text-sm">
                    <div>
                      <span className="text-muted-foreground">Successes</span>
                      <p className="font-medium text-green-500">{stats.successes}</p>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Failures</span>
                      <p className="font-medium text-red-500">{stats.failures}</p>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Total Calls</span>
                      <p className="font-medium">{stats.totalCalls}</p>
                    </div>
                    <div>
                      <span className="text-muted-foreground">State</span>
                      <p className={`font-medium ${getStatusColor(stats.state)}`}>
                        {stats.state}
                      </p>
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </TabsContent>

        {/* Providers Tab */}
        <TabsContent value="providers" className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {Object.entries(providers).map(([name, stats]) => (
              <Card key={name}>
                <CardHeader className="pb-2">
                  <div className="flex items-center justify-between">
                    <CardTitle className="text-lg">{name}</CardTitle>
                    <Badge
                      variant={stats.health > 0.7 ? 'default' : stats.health > 0.3 ? 'secondary' : 'destructive'}
                    >
                      {(stats.health * 100).toFixed(0)}% healthy
                    </Badge>
                  </div>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="grid grid-cols-2 gap-2 text-sm">
                    <div>
                      <span className="text-muted-foreground">Success Rate</span>
                      <p className="font-medium text-green-500">
                        {(stats.successRate * 100).toFixed(1)}%
                      </p>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Avg Latency</span>
                      <p className="font-medium">
                        {stats.avgLatency.toFixed(0)}ms
                      </p>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Successes</span>
                      <p className="font-medium">{stats.successes}</p>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Failures</span>
                      <p className="font-medium text-red-500">{stats.failures}</p>
                    </div>
                  </div>

                  <div className="pt-2 border-t">
                    <p className="text-xs text-muted-foreground mb-2">Test Failure Injection:</p>
                    <div className="flex gap-1">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => executeWithFailure(name, 'provider_timeout')}
                      >
                        Timeout
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => executeWithFailure(name, 'rate_limited')}
                      >
                        Rate Limit
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => executeWithFailure(name, 'provider_down')}
                      >
                        Down
                      </Button>
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </TabsContent>

        {/* Stress Tests Tab */}
        <TabsContent value="stress-tests" className="space-y-4">
          {!testResults ? (
            <Card>
              <CardContent className="py-12">
                <div className="flex flex-col items-center justify-center text-center">
                  <Activity className="h-12 w-12 text-muted-foreground mb-4" />
                  <h3 className="text-lg font-medium mb-2">No Stress Tests Run Yet</h3>
                  <p className="text-muted-foreground mb-4">
                    Run stress tests to measure your resilience score
                  </p>
                  <Button onClick={runStressTests} disabled={runningTest}>
                    {runningTest ? (
                      <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    ) : (
                      <Play className="h-4 w-4 mr-2" />
                    )}
                    Run All Stress Tests
                  </Button>
                </div>
              </CardContent>
            </Card>
          ) : (
            <>
              {/* Test Summary */}
              <Card>
                <CardHeader>
                  <CardTitle>Test Results Summary</CardTitle>
                  <CardDescription>
                    Passed {testResults.passed}/{testResults.results.length} tests
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="flex items-center gap-4">
                    <div className="flex-1">
                      <Progress 
                        value={testResults.totalScore} 
                        className={`h-4 ${testResults.totalScore >= 70 ? '[&>div]:bg-green-500' : '[&>div]:bg-yellow-500'}`}
                      />
                    </div>
                    <span className={`text-2xl font-bold ${getScoreColor(testResults.totalScore)}`}>
                      {testResults.totalScore.toFixed(0)}%
                    </span>
                  </div>
                </CardContent>
              </Card>

              {/* Individual Tests */}
              <div className="space-y-2">
                {testResults.results.map((result) => (
                  <Card key={result.scenario} className="overflow-hidden">
                    <div
                      className="p-4 cursor-pointer hover:bg-muted/50"
                      onClick={() => {
                        const newExpanded = new Set(expandedTests);
                        if (newExpanded.has(result.scenario)) {
                          newExpanded.delete(result.scenario);
                        } else {
                          newExpanded.add(result.scenario);
                        }
                        setExpandedTests(newExpanded);
                      }}
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-3">
                          {result.passed ? (
                            <CheckCircle2 className="h-5 w-5 text-green-500" />
                          ) : (
                            <XCircle className="h-5 w-5 text-red-500" />
                          )}
                          <div>
                            <h4 className="font-medium">{result.scenario}</h4>
                            <p className="text-sm text-muted-foreground">{result.details}</p>
                          </div>
                        </div>
                        <div className="flex items-center gap-4">
                          <Badge variant={result.passed ? 'default' : 'destructive'}>
                            {result.score.toFixed(0)}%
                          </Badge>
                          <div className="flex items-center gap-1 text-sm text-muted-foreground">
                            <Clock className="h-3 w-3" />
                            {result.duration}ms
                          </div>
                          {expandedTests.has(result.scenario) ? (
                            <ChevronUp className="h-4 w-4" />
                          ) : (
                            <ChevronDown className="h-4 w-4" />
                          )}
                        </div>
                      </div>
                    </div>

                    {expandedTests.has(result.scenario) && (
                      <div className="border-t bg-muted/30 p-4">
                        <table className="w-full text-sm">
                          <thead>
                            <tr className="text-left text-muted-foreground">
                              <th className="pb-2">Check</th>
                              <th className="pb-2">Status</th>
                              <th className="pb-2">Message</th>
                            </tr>
                          </thead>
                          <tbody>
                            {result.checks.map((check, i) => (
                              <tr key={i} className="border-t border-border/50">
                                <td className="py-2">{check.name}</td>
                                <td className="py-2">
                                  {check.passed ? (
                                    <CheckCircle2 className="h-4 w-4 text-green-500" />
                                  ) : (
                                    <XCircle className="h-4 w-4 text-red-500" />
                                  )}
                                </td>
                                <td className="py-2 text-muted-foreground">{check.message}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </Card>
                ))}
              </div>
            </>
          )}
        </TabsContent>
      </Tabs>

      {/* Architecture Diagram */}
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Resilience Pipeline</CardTitle>
          <CardDescription>How requests flow through the resilience engine</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex flex-wrap items-center justify-center gap-2 text-sm">
            <div className="px-3 py-2 bg-blue-500/10 rounded-lg border border-blue-500/20">
              Request
            </div>
            <span className="text-muted-foreground">→</span>
            <div className="px-3 py-2 bg-yellow-500/10 rounded-lg border border-yellow-500/20">
              Policy Check
            </div>
            <span className="text-muted-foreground">→</span>
            <div className="px-3 py-2 bg-purple-500/10 rounded-lg border border-purple-500/20">
              Circuit Breaker
            </div>
            <span className="text-muted-foreground">→</span>
            <div className="px-3 py-2 bg-green-500/10 rounded-lg border border-green-500/20">
              Execute
            </div>
            <span className="text-muted-foreground">→</span>
            <div className="px-3 py-2 bg-orange-500/10 rounded-lg border border-orange-500/20">
              Retry/Fallback
            </div>
            <span className="text-muted-foreground">→</span>
            <div className="px-3 py-2 bg-cyan-500/10 rounded-lg border border-cyan-500/20">
              Trace
            </div>
            <span className="text-muted-foreground">→</span>
            <div className="px-3 py-2 bg-emerald-500/10 rounded-lg border border-emerald-500/20">
              Response
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
