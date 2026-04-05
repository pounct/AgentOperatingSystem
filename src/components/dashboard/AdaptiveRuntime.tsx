"use client";

import { useState, useEffect, useCallback } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Activity,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Battery,
  Brain,
  Clock,
  Gauge,
  Layers,
  Minus,
  Pause,
  Play,
  RefreshCw,
  Settings2,
  Shield,
  Signal,
  Sparkles,
  Zap,
} from "lucide-react";

// Types matching the backend
interface PressureState {
  score: number;
  level: string;
  components: {
    queuePressure: number;
    latencyPressure: number;
    errorPressure: number;
    timeoutPressure: number;
    budgetPressure: number;
  };
  trend: string;
  velocity: number;
  recommendation: string;
}

interface ClassStats {
  className: string;
  queueSize: number;
  activeRequests: number;
  avgLatency: number;
  p99Latency: number;
  throughput: number;
  shedCount: number;
  lastRequestTime: number;
}

interface RetryMetrics {
  totalRetriesScheduled: number;
  totalRetriesExecuted: number;
  totalRetriesExhausted: number;
  totalRetriesExpired: number;
  avgRetryDelay: number;
  pendingRetries: number;
}

// Stage 5: Autonomous Runtime types
interface AutonomousMetrics {
  mode: string;
  uptime: number;
  healthScore: number;
  pressure: {
    score: number;
    level: string;
    trend: string;
  };
  controlVariables: {
    maxConcurrency: number;
    admissionRate: number;
    backoffMultiplier: number;
    circuitBreakerThreshold: number;
    timeoutScale: number;
  };
  performance: {
    throughput: number;
    avgLatency: number;
    p99Latency: number;
    errorRate: number;
    retryRate: number;
    shedRate: number;
  };
  learning: {
    successfulAdjustments: number;
    totalAdjustments: number;
    performanceScore: number;
    stabilityScore: number;
    trend: string;
  };
  queues: {
    interactive: number;
    realtime: number;
    batch: number;
    background: number;
    total: number;
  };
}

interface RuntimeMetrics {
  pressure: PressureState;
  classStats: ClassStats[];
  retryMetrics: RetryMetrics;
  totalQueued: number;
  totalActive: number;
  throughput: number;
  avgLatency: number;
  simulation?: {
    running: boolean;
    requestsProcessed: number;
  };
  // Stage 5: Autonomous metrics
  autonomous?: AutonomousMetrics;
  stage?: {
    current: number;
    name: string;
    features: string[];
  };
}

// Pressure level colors
const PRESSURE_COLORS: Record<string, string> = {
  NORMAL: "bg-green-500",
  SLOW_ADMISSION: "bg-yellow-500",
  AGGRESSIVE_QUEUE: "bg-orange-500",
  SHED_LOW_PRIORITY: "bg-red-500",
  EMERGENCY: "bg-red-700",
};

const PRESSURE_BG_COLORS: Record<string, string> = {
  NORMAL: "bg-green-50 dark:bg-green-950 border-green-200 dark:border-green-800",
  SLOW_ADMISSION: "bg-yellow-50 dark:bg-yellow-950 border-yellow-200 dark:border-yellow-800",
  AGGRESSIVE_QUEUE: "bg-orange-50 dark:bg-orange-950 border-orange-200 dark:border-orange-800",
  SHED_LOW_PRIORITY: "bg-red-50 dark:bg-red-950 border-red-200 dark:border-red-800",
  EMERGENCY: "bg-red-100 dark:bg-red-900 border-red-300 dark:border-red-700",
};

// Class configurations for display
const CLASS_CONFIG: Record<string, { name: string; color: string; weight: number }> = {
  INTERACTIVE: { name: "Interactive", color: "text-blue-500", weight: 5 },
  REALTIME: { name: "Realtime", color: "text-purple-500", weight: 4 },
  BATCH: { name: "Batch", color: "text-amber-500", weight: 2 },
  BACKGROUND: { name: "Background", color: "text-gray-500", weight: 1 },
  EMBEDDING: { name: "Embedding", color: "text-cyan-500", weight: 2 },
  EVAL: { name: "Evaluation", color: "text-pink-500", weight: 1 },
};

// Default state - defensive coding
const DEFAULT_PRESSURE: PressureState = {
  score: 0,
  level: "NORMAL",
  components: {
    queuePressure: 0,
    latencyPressure: 0,
    errorPressure: 0,
    timeoutPressure: 0,
    budgetPressure: 0,
  },
  trend: "stable",
  velocity: 0,
  recommendation: "System healthy. Normal operations.",
};

const DEFAULT_METRICS: RuntimeMetrics = {
  pressure: DEFAULT_PRESSURE,
  classStats: [],
  retryMetrics: {
    totalRetriesScheduled: 0,
    totalRetriesExecuted: 0,
    totalRetriesExhausted: 0,
    totalRetriesExpired: 0,
    avgRetryDelay: 0,
    pendingRetries: 0,
  },
  totalQueued: 0,
  totalActive: 0,
  throughput: 0,
  avgLatency: 0,
};

export function AdaptiveRuntime() {
  const [metrics, setMetrics] = useState<RuntimeMetrics>(DEFAULT_METRICS);
  const [autonomousMetrics, setAutonomousMetrics] = useState<AutonomousMetrics | null>(null);
  const [loading, setLoading] = useState(true);
  const [simulating, setSimulating] = useState(false);
  const [manualPressure, setManualPressure] = useState(0);

  const fetchMetrics = useCallback(async () => {
    try {
      const response = await fetch("/api/runtime?action=metrics");
      const data = await response.json();
      
      // Normalize data with safe defaults
      setMetrics({
        pressure: data?.adaptive?.pressure || data?.pressure || DEFAULT_PRESSURE,
        classStats: data?.adaptive?.classStats || data?.classStats || [],
        retryMetrics: data?.adaptive?.retryMetrics || data?.retryMetrics || DEFAULT_METRICS.retryMetrics,
        totalQueued: data?.adaptive?.totalQueued ?? data?.totalQueued ?? 0,
        totalActive: data?.adaptive?.totalActive ?? data?.totalActive ?? 0,
        throughput: data?.adaptive?.throughput ?? data?.throughput ?? 0,
        avgLatency: data?.adaptive?.avgLatency ?? data?.avgLatency ?? 0,
        simulation: data?.simulation,
        autonomous: data?.autonomous,
        stage: data?.stage,
      });
      
      // Stage 5: Set autonomous metrics
      if (data?.autonomous) {
        setAutonomousMetrics(data.autonomous);
      }
      
      setSimulating(data?.simulation?.running || false);
    } catch (error) {
      console.error("Failed to fetch metrics:", error);
      // Keep default state on error - UI stays stable
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchMetrics();
    const interval = setInterval(fetchMetrics, 1000);
    return () => clearInterval(interval);
  }, [fetchMetrics]);

  const startSimulation = async () => {
    await fetch("/api/runtime", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "start_simulation" }),
    });
    setSimulating(true);
  };

  const stopSimulation = async () => {
    await fetch("/api/runtime", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "stop_simulation" }),
    });
    setSimulating(false);
  };

  const setPressure = async (pressure: number) => {
    await fetch("/api/runtime", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "set_pressure", pressure }),
    });
    setManualPressure(pressure);
  };

  const simulateTraffic = async () => {
    await fetch("/api/runtime?action=simulate");
    fetchMetrics();
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <RefreshCw className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const pressure = metrics.pressure;
  const classStats = metrics.classStats;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-2xl font-bold">Autonomous Runtime</h2>
            <Badge className="bg-purple-500 text-white">
              <Sparkles className="h-3 w-3 mr-1" />
              Stage 5
            </Badge>
          </div>
          <p className="text-muted-foreground">Self-Healing, Self-Tuning AI Runtime</p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={simulating ? stopSimulation : startSimulation}
          >
            {simulating ? (
              <>
                <Pause className="h-4 w-4 mr-1" /> Stop
              </>
            ) : (
              <>
                <Play className="h-4 w-4 mr-1" /> Simulate
              </>
            )}
          </Button>
          <Button variant="outline" size="sm" onClick={simulateTraffic}>
            <RefreshCw className="h-4 w-4 mr-1" /> Traffic
          </Button>
        </div>
      </div>

      {/* Pressure Dashboard */}
      <Card className={`${PRESSURE_BG_COLORS[pressure.level] || ""} border`}>
        <CardHeader className="pb-2">
          <div className="flex items-center justify-between">
            <CardTitle className="flex items-center gap-2">
              <Gauge className="h-5 w-5" />
              System Pressure
            </CardTitle>
            <div className="flex items-center gap-2">
              <Badge
                variant={pressure.level === "NORMAL" ? "default" : "destructive"}
                className={`${PRESSURE_COLORS[pressure.level] || "bg-gray-500"} text-white`}
              >
                {pressure.level.replace("_", " ")}
              </Badge>
              <div className="flex items-center gap-1 text-sm">
                {pressure.trend === "rising" && <ArrowUp className="h-4 w-4 text-red-500" />}
                {pressure.trend === "falling" && <ArrowDown className="h-4 w-4 text-green-500" />}
                {pressure.trend === "stable" && <Minus className="h-4 w-4 text-gray-500" />}
                <span className="text-muted-foreground capitalize">{pressure.trend}</span>
              </div>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {/* Main Pressure Gauge */}
          <div className="mb-4">
            <div className="flex items-center justify-between mb-1">
              <span className="text-sm font-medium">Pressure Score</span>
              <span className="text-2xl font-bold">{((pressure.score ?? 0) * 100).toFixed(1)}%</span>
            </div>
            <Progress value={(pressure.score ?? 0) * 100} className="h-3" />
          </div>

          {/* Pressure Components */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 mb-4">
            <PressureComponent
              label="Queue"
              value={pressure.components?.queuePressure ?? 0}
              icon={<Layers className="h-3 w-3" />}
            />
            <PressureComponent
              label="Latency"
              value={pressure.components?.latencyPressure ?? 0}
              icon={<Clock className="h-3 w-3" />}
            />
            <PressureComponent
              label="Errors"
              value={pressure.components?.errorPressure ?? 0}
              icon={<AlertTriangle className="h-3 w-3" />}
            />
            <PressureComponent
              label="Timeouts"
              value={pressure.components?.timeoutPressure ?? 0}
              icon={<Signal className="h-3 w-3" />}
            />
            <PressureComponent
              label="Budget"
              value={pressure.components?.budgetPressure ?? 0}
              icon={<Battery className="h-3 w-3" />}
            />
          </div>

          {/* Recommendation */}
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Shield className="h-4 w-4" />
            {pressure.recommendation || "System operational"}
          </div>
        </CardContent>
      </Card>

      {/* Manual Pressure Control */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-medium">Pressure Simulation</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex items-center gap-4">
            <input
              type="range"
              min="0"
              max="100"
              value={manualPressure * 100}
              onChange={(e) => setPressure(Number(e.target.value) / 100)}
              className="flex-1"
            />
            <span className="text-sm font-mono w-12">{(manualPressure * 100).toFixed(0)}%</span>
          </div>
          <p className="text-xs text-muted-foreground mt-2">
            Drag to simulate different pressure levels and observe adaptive behavior
          </p>
        </CardContent>
      </Card>

      {/* Main Stats */}
      <div className="grid gap-4 md:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium flex items-center gap-2">
              <Activity className="h-4 w-4" />
              Total Queued
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{metrics.totalQueued}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium flex items-center gap-2">
              <Zap className="h-4 w-4" />
              Active Requests
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{metrics.totalActive}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium flex items-center gap-2">
              <RefreshCw className="h-4 w-4" />
              Throughput
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{metrics.throughput}</div>
            <p className="text-xs text-muted-foreground">req/min</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium flex items-center gap-2">
              <Clock className="h-4 w-4" />
              Avg Latency
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{metrics.avgLatency.toFixed(0)}</div>
            <p className="text-xs text-muted-foreground">ms</p>
          </CardContent>
        </Card>
      </div>

      {/* Tabs for detailed views */}
      <Tabs defaultValue="classes">
        <TabsList className="flex-wrap">
          <TabsTrigger value="classes">Execution Classes</TabsTrigger>
          <TabsTrigger value="retries">Retry Orchestrator</TabsTrigger>
          <TabsTrigger value="selftuning">Self-Tuning</TabsTrigger>
          <TabsTrigger value="architecture">Architecture</TabsTrigger>
        </TabsList>

        <TabsContent value="classes" className="space-y-4">
          {classStats.length === 0 ? (
            <Card>
              <CardContent className="py-8">
                <p className="text-center text-muted-foreground">
                  No execution class data available. Start simulation to see metrics.
                </p>
              </CardContent>
            </Card>
          ) : (
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {classStats.map((cls) => {
                const config = CLASS_CONFIG[cls.className] || { name: cls.className, color: "", weight: 1 };
                return (
                  <Card key={cls.className}>
                    <CardHeader className="pb-2">
                      <div className="flex items-center justify-between">
                        <CardTitle className={`text-sm font-medium ${config.color}`}>
                          {config.name}
                        </CardTitle>
                        <Badge variant="outline">W: {config.weight}</Badge>
                      </div>
                    </CardHeader>
                    <CardContent className="space-y-2">
                      <div className="grid grid-cols-2 gap-2 text-sm">
                        <div>
                          <span className="text-muted-foreground">Queue:</span>
                          <span className="ml-1 font-mono">{cls.queueSize}</span>
                        </div>
                        <div>
                          <span className="text-muted-foreground">Active:</span>
                          <span className="ml-1 font-mono">{cls.activeRequests}</span>
                        </div>
                        <div>
                          <span className="text-muted-foreground">Avg Lat:</span>
                          <span className="ml-1 font-mono">{cls.avgLatency.toFixed(0)}ms</span>
                        </div>
                        <div>
                          <span className="text-muted-foreground">P99:</span>
                          <span className="ml-1 font-mono">{cls.p99Latency.toFixed(0)}ms</span>
                        </div>
                        <div>
                          <span className="text-muted-foreground">Throughput:</span>
                          <span className="ml-1 font-mono">{cls.throughput}/m</span>
                        </div>
                        <div>
                          <span className="text-muted-foreground">Shed:</span>
                          <span className="ml-1 font-mono text-red-500">{cls.shedCount}</span>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </TabsContent>

        <TabsContent value="retries" className="space-y-4">
          <div className="grid gap-4 md:grid-cols-3">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium">Scheduled Retries</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold">{metrics.retryMetrics?.pendingRetries ?? 0}</div>
                <p className="text-xs text-muted-foreground">pending execution</p>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium">Total Scheduled</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold">{metrics.retryMetrics?.totalRetriesScheduled ?? 0}</div>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium">Executed</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold text-green-500">{metrics.retryMetrics?.totalRetriesExecuted ?? 0}</div>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium">Exhausted</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold text-red-500">{metrics.retryMetrics?.totalRetriesExhausted ?? 0}</div>
                <p className="text-xs text-muted-foreground">max retries reached</p>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium">Expired</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold text-orange-500">{metrics.retryMetrics?.totalRetriesExpired ?? 0}</div>
                <p className="text-xs text-muted-foreground">deadline passed</p>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium">Avg Delay</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold">{(metrics.retryMetrics?.avgRetryDelay ?? 0).toFixed(0)}</div>
                <p className="text-xs text-muted-foreground">ms</p>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        <TabsContent value="selftuning" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Settings2 className="h-5 w-5 text-purple-500" />
                Feedback Control Loop
              </CardTitle>
              <CardDescription>Self-tuning control variables (PID-like controller)</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                <ControlVariableCard
                  name="Max Concurrency"
                  value={autonomousMetrics?.controlVariables?.maxConcurrency ?? 50}
                  min={10}
                  max={200}
                  unit="requests"
                />
                <ControlVariableCard
                  name="Admission Rate"
                  value={(autonomousMetrics?.controlVariables?.admissionRate ?? 1.0) * 100}
                  min={10}
                  max={100}
                  unit="%"
                />
                <ControlVariableCard
                  name="Backoff Multiplier"
                  value={autonomousMetrics?.controlVariables?.backoffMultiplier ?? 2.0}
                  min={1.5}
                  max={4.0}
                  unit="x"
                />
                <ControlVariableCard
                  name="Circuit Breaker"
                  value={(autonomousMetrics?.controlVariables?.circuitBreakerThreshold ?? 0.5) * 100}
                  min={10}
                  max={80}
                  unit="% errors"
                />
                <ControlVariableCard
                  name="Timeout Scale"
                  value={autonomousMetrics?.controlVariables?.timeoutScale ?? 1.0}
                  min={0.5}
                  max={3.0}
                  unit="x"
                />
                <Card className="p-4">
                  <div className="text-sm font-medium text-muted-foreground mb-2">Learning Status</div>
                  <div className="flex items-center gap-2">
                    <Badge variant={autonomousMetrics?.learning?.trend === "improving" ? "default" : "secondary"}>
                      {autonomousMetrics?.learning?.trend ?? "stable"}
                    </Badge>
                    <span className="text-sm">
                      Score: {((autonomousMetrics?.learning?.performanceScore ?? 1) * 100).toFixed(0)}%
                    </span>
                  </div>
                  <div className="mt-2 text-xs text-muted-foreground">
                    Stability: {((autonomousMetrics?.learning?.stabilityScore ?? 1) * 100).toFixed(0)}%
                  </div>
                </Card>
              </div>
            </CardContent>
          </Card>

          {/* Performance Metrics */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium">Autonomous Performance</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-sm">
                <div>
                  <span className="text-muted-foreground">Mode:</span>
                  <Badge className="ml-1" variant={autonomousMetrics?.mode === "NORMAL" ? "default" : "destructive"}>
                    {autonomousMetrics?.mode ?? "NORMAL"}
                  </Badge>
                </div>
                <div>
                  <span className="text-muted-foreground">Health:</span>
                  <span className="ml-1 font-mono">{((autonomousMetrics?.healthScore ?? 1) * 100).toFixed(0)}%</span>
                </div>
                <div>
                  <span className="text-muted-foreground">P99 Latency:</span>
                  <span className="ml-1 font-mono">{autonomousMetrics?.performance?.p99Latency?.toFixed(0) ?? 0}ms</span>
                </div>
                <div>
                  <span className="text-muted-foreground">Error Rate:</span>
                  <span className="ml-1 font-mono text-red-500">
                    {((autonomousMetrics?.performance?.errorRate ?? 0) * 100).toFixed(1)}%
                  </span>
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="architecture">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Brain className="h-5 w-5 text-purple-500" />
                Stage 5: Autonomous Runtime Architecture
              </CardTitle>
              <CardDescription>Self-Healing, Self-Tuning AI Runtime</CardDescription>
            </CardHeader>
            <CardContent>
              <pre className="text-xs bg-muted p-4 rounded-md overflow-x-auto">
{`┌─────────────────────────────────────────────────────────────────┐
│                    AUTONOMOUS RUNTIME                           │
│                                                                 │
│  CONTROL PLANE                      DATA PLANE                  │
│  ┌─────────────┐                    ┌─────────────┐              │
│  │ Supervisor  │ ◄── Monitor ────► │ Pressure    │              │
│  │ (Monitor)   │                    │ Controller  │              │
│  └─────────────┘                    └─────────────┘              │
│  ┌─────────────┐                    ┌─────────────┐              │
│  │ Feedback    │ ◄── Self-Tune ──► │ Execution   │              │
│  │ Loop        │                    │ Classes     │              │
│  └─────────────┘                    └─────────────┘              │
│  ┌─────────────┐                    ┌─────────────┐              │
│  │ Policy      │ ◄── Decide ─────► │ Retry       │              │
│  │ Engine      │                    │ Orchestrator│              │
│  └─────────────┘                    └─────────────┘              │
│                                                                 │
│                  ┌─────────────────────┐                         │
│                  │  Decision Engine    │                         │
│                  │  (Autonomous)       │                         │
│                  └─────────────────────┘                         │
└─────────────────────────────────────────────────────────────────┘

Key: ◄──► = Bidirectional feedback loop`}
              </pre>

              <div className="mt-4 space-y-2">
                <h4 className="font-medium">Stage 5 Key Features:</h4>
                <ul className="text-sm text-muted-foreground space-y-1 list-disc list-inside">
                  <li><strong>Self-Healing:</strong> Automatic detection and recovery from failures</li>
                  <li><strong>Self-Tuning:</strong> PID-like control for automatic parameter adjustment</li>
                  <li><strong>Learning:</strong> Adapts thresholds based on observed behavior</li>
                  <li><strong>Autonomous Decisions:</strong> No manual intervention required</li>
                  <li><strong>Graceful Degradation:</strong> Maintains service under pressure</li>
                </ul>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}

// Helper component for pressure components
function PressureComponent({ label, value, icon }: { label: string; value: number; icon: React.ReactNode }) {
  const percentage = Math.min((value ?? 0) * 100, 100);
  const color = percentage > 70 ? "text-red-500" : percentage > 40 ? "text-orange-500" : "text-green-500";

  return (
    <div className="text-center">
      <div className="flex items-center justify-center gap-1 mb-1">
        {icon}
        <span className="text-xs text-muted-foreground">{label}</span>
      </div>
      <div className={`text-sm font-mono ${color}`}>{percentage.toFixed(0)}%</div>
    </div>
  );
}

// Helper component for control variables
function ControlVariableCard({
  name,
  value,
  min,
  max,
  unit,
}: {
  name: string;
  value: number;
  min: number;
  max: number;
  unit: string;
}) {
  const percentage = ((value - min) / (max - min)) * 100;

  return (
    <Card className="p-4">
      <div className="text-sm font-medium text-muted-foreground mb-2">{name}</div>
      <div className="text-xl font-bold font-mono">
        {value.toFixed(unit === "%" ? 0 : unit === "x" ? 1 : 0)}
        <span className="text-sm font-normal text-muted-foreground ml-1">{unit}</span>
      </div>
      <Progress value={percentage} className="h-1 mt-2" />
      <div className="flex justify-between text-xs text-muted-foreground mt-1">
        <span>{min}</span>
        <span>{max}</span>
      </div>
    </Card>
  );
}
