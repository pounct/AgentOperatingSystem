"use client";

import { useState, useEffect, useCallback } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { Input } from "@/components/ui/input";
import {
  Activity,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Brain,
  Clock,
  Gauge,
  Lock,
  Minus,
  Pause,
  Play,
  Radio,
  RefreshCw,
  Scale,
  Settings2,
  Shield,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  Signal,
  Skull,
  Sparkles,
  TrendingUp,
  Unlock,
  UserCheck,
  Users,
  Zap,
} from "lucide-react";

// ============ Types ============

interface RiskInfo {
  level: string;
  score: number;
  trend: string;
  dominantFactor: string;
}

interface PredictionInfo {
  overallRisk: number;
  worstCase: string | null;
  timeToEvent: number;
  confidence: number;
}

interface ControlVariables {
  maxConcurrency: number;
  admissionRate: number;
  retryBackoffMultiplier: number;
  circuitBreakerThreshold: number;
  timeoutScale: number;
}

interface ConstraintInfo {
  variable: string;
  type: string;
  reason: string;
}

interface StabilityInfo {
  state: string;
  oscillationRisk: number;
}

interface SafetyInfo {
  emergencyMode: boolean;
  violationCount: number;
}

interface DecisionSummary {
  id: string;
  timestamp: number;
  action: string;
  riskLevel: string;
  dominantSignal: string;
  prediction: string;
  explanation: string;
}

interface ControlSurfaceState {
  timestamp: number;
  mode: string;
  modeSince: number;
  risk: RiskInfo;
  prediction: PredictionInfo;
  controlVariables: ControlVariables;
  constraints: ConstraintInfo[];
  stability: StabilityInfo;
  safety: SafetyInfo;
  recentDecisions: DecisionSummary[];
  pendingApprovals: number;
}

interface ModeTransition {
  from: string;
  to: string;
  timestamp: number;
  trigger: string;
  dominantSignal?: string;
  confidence: number;
  reason: string;
}

interface DecisionTrace {
  id: string;
  timestamp: number;
  cycleNumber: number;
  metrics: {
    queueDepth: number;
    activeRequests: number;
    errorRate: number;
    p95Latency: number;
    capacityMargin: number;
    retryPressure: number;
  };
  signals: {
    queueGrowthRate: number;
    queueVelocity: number;
    errorAcceleration: number;
    errorVelocity: number;
    latencyDrift: number;
    latencyVariance: number;
    capacityTrend: number;
    retryGrowthRate: number;
  };
  predictions: {
    overallRisk: number;
    worstCase: string | null;
    queueSaturationETA: number;
    errorSpikeETA: number;
    latencyCollapseETA: number;
    capacityExhaustionETA: number;
    confidence: number;
  };
  risk: {
    globalRisk: number;
    globalLevel: string;
    queueRisk: number;
    errorRisk: number;
    latencyRisk: number;
    capacityRisk: number;
    retryRisk: number;
    dominantFactor: string;
    riskVelocity: number;
  };
  stability: {
    state: string;
    canAdjust: boolean;
    oscillationRisk: number;
    cooldownRemaining: number;
    frozenVariables: string[];
  };
  safety: {
    emergencyMode: boolean;
    boundsApplied: string[];
    violations: string[];
    rulesTriggered: string[];
  };
  decision: {
    action: string;
    reason: string;
    confidence: number;
    adjustments: Array<{
      variable: string;
      previousValue: number;
      newValue: number;
      percentChange: number;
      reason: string;
      source: string;
      confidence: number;
    }>;
  };
  humanOverride: boolean;
  overrideSource?: string;
  explanation: string;
  causalChain: string[];
}

interface ConfidenceMetrics {
  prediction: number;
  signal: number;
  stability: number;
  overall: number;
}

interface SignalAgreement {
  agreement: number;
  agreeingSignals: string[];
  disagreeingSignals: string[];
  consensus: boolean;
}

// ============ Constants ============

const RISK_COLORS: Record<string, string> = {
  SAFE: "bg-green-500",
  LOW: "bg-green-400",
  ELEVATED: "bg-yellow-500",
  HIGH: "bg-orange-500",
  CRITICAL: "bg-red-500",
};

const RISK_BG_COLORS: Record<string, string> = {
  SAFE: "bg-green-50 dark:bg-green-950 border-green-200 dark:border-green-800",
  LOW: "bg-green-50 dark:bg-green-950 border-green-200 dark:border-green-800",
  ELEVATED: "bg-yellow-50 dark:bg-yellow-950 border-yellow-200 dark:border-yellow-800",
  HIGH: "bg-orange-50 dark:bg-orange-950 border-orange-200 dark:border-orange-800",
  CRITICAL: "bg-red-50 dark:bg-red-950 border-red-200 dark:border-red-800",
};

const MODE_ICONS: Record<string, React.ReactNode> = {
  AUTONOMOUS: <Zap className="h-4 w-4" />,
  ADVISORY: <Radio className="h-4 w-4" />,
  SUPERVISED: <Users className="h-4 w-4" />,
  MANUAL: <UserCheck className="h-4 w-4" />,
};

const MODE_COLORS: Record<string, string> = {
  AUTONOMOUS: "bg-purple-500",
  ADVISORY: "bg-blue-500",
  SUPERVISED: "bg-yellow-500",
  MANUAL: "bg-red-500",
};

const STABILITY_COLORS: Record<string, string> = {
  STABLE: "text-green-500",
  ADJUSTING: "text-yellow-500",
  FROZEN: "text-red-500",
  RECOVERING: "text-blue-500",
};

// ============ Main Component ============

export function NervousSystem() {
  const [state, setState] = useState<ControlSurfaceState | null>(null);
  const [traces, setTraces] = useState<DecisionTrace[]>([]);
  const [transitions, setTransitions] = useState<ModeTransition[]>([]);
  const [confidence, setConfidence] = useState<ConfidenceMetrics | null>(null);
  const [agreement, setAgreement] = useState<SignalAgreement | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedTrace, setSelectedTrace] = useState<DecisionTrace | null>(null);
  const [constraintForm, setConstraintForm] = useState({
    variable: "admissionRate",
    type: "range",
    min: "",
    max: "",
    value: "",
    reason: "",
  });

  const fetchData = useCallback(async () => {
    try {
      // Fetch main state
      const stateRes = await fetch("/api/nervous-system");
      const stateData = await stateRes.json();
      setState(stateData);

      // Fetch traces
      const tracesRes = await fetch("/api/nervous-system?action=decisions");
      const tracesData = await tracesRes.json();
      setTraces(tracesData.traces || []);

      // Fetch mode transitions
      const modeRes = await fetch("/api/nervous-system?action=mode");
      const modeData = await modeRes.json();
      
      // Fetch confidence
      const confRes = await fetch("/api/nervous-system?action=confidence");
      setConfidence(await confRes.json());

      // Fetch signal agreement
      const agreeRes = await fetch("/api/nervous-system?action=signals");
      const agreeData = await agreeRes.json();
      setAgreement(agreeData.agreement);

    } catch (error) {
      console.error("Failed to fetch nervous system data:", error);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
    const interval = setInterval(fetchData, 2000);
    return () => clearInterval(interval);
  }, [fetchData]);

  const setMode = async (mode: string) => {
    await fetch("/api/nervous-system", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "set_mode",
        mode,
        reason: `Manual mode change via dashboard`,
      }),
    });
    fetchData();
  };

  const setConstraint = async () => {
    const body: Record<string, unknown> = {
      action: "set_constraint",
      variable: constraintForm.variable,
      type: constraintForm.type,
      reason: constraintForm.reason || "Manual constraint",
    };

    if (constraintForm.type === "range") {
      body.min = parseFloat(constraintForm.min);
      body.max = parseFloat(constraintForm.max);
    } else if (constraintForm.type === "value" || constraintForm.type === "lock") {
      body.value = parseFloat(constraintForm.value);
    }

    await fetch("/api/nervous-system", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    
    setConstraintForm({ variable: "admissionRate", type: "range", min: "", max: "", value: "", reason: "" });
    fetchData();
  };

  const removeConstraint = async (variable: string) => {
    await fetch("/api/nervous-system", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "remove_constraint",
        variable,
        reason: "Removed via dashboard",
      }),
    });
    fetchData();
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <RefreshCw className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!state) {
    return (
      <div className="flex items-center justify-center h-64">
        <p className="text-muted-foreground">Unable to load nervous system state</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-2xl font-bold">Runtime Nervous System</h2>
            <Badge className="bg-purple-500 text-white">
              <Brain className="h-3 w-3 mr-1" />
              Stage 5+
            </Badge>
          </div>
          <p className="text-muted-foreground">Prediction-Based Prevention | Human-In-The-Loop</p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={fetchData}>
            <RefreshCw className="h-4 w-4 mr-1" /> Refresh
          </Button>
        </div>
      </div>

      {/* Main Status Card */}
      <Card className={`${RISK_BG_COLORS[state.risk.level] || ""} border`}>
        <CardHeader className="pb-2">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <CardTitle className="flex items-center gap-2">
              <Brain className="h-5 w-5" />
              Nervous System Status
            </CardTitle>
            <div className="flex items-center gap-2">
              <Badge className={`${MODE_COLORS[state.mode] || "bg-gray-500"} text-white`}>
                {MODE_ICONS[state.mode]}
                <span className="ml-1">{state.mode}</span>
              </Badge>
              <Badge className={`${RISK_COLORS[state.risk.level] || "bg-gray-500"} text-white`}>
                {state.risk.level}
              </Badge>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
            {/* Risk Score */}
            <div>
              <div className="flex items-center justify-between mb-1">
                <span className="text-sm font-medium">Risk Score</span>
                <span className="text-2xl font-bold">{(state.risk.score * 100).toFixed(1)}%</span>
              </div>
              <Progress value={state.risk.score * 100} className="h-2" />
              <div className="flex items-center gap-1 text-sm mt-1">
                {state.risk.trend === "rising" && <ArrowUp className="h-3 w-3 text-red-500" />}
                {state.risk.trend === "falling" && <ArrowDown className="h-3 w-3 text-green-500" />}
                {state.risk.trend === "stable" && <Minus className="h-3 w-3 text-gray-500" />}
                <span className="text-muted-foreground capitalize">{state.risk.trend}</span>
              </div>
            </div>

            {/* Prediction */}
            <div>
              <div className="flex items-center justify-between mb-1">
                <span className="text-sm font-medium">Prediction Risk</span>
                <span className="text-2xl font-bold">{(state.prediction.overallRisk * 100).toFixed(1)}%</span>
              </div>
              <Progress value={state.prediction.overallRisk * 100} className="h-2" />
              <p className="text-xs text-muted-foreground mt-1">
                Worst case: {state.prediction.worstCase || "None predicted"}
              </p>
            </div>

            {/* Confidence */}
            <div>
              <div className="flex items-center justify-between mb-1">
                <span className="text-sm font-medium">Confidence</span>
                <span className="text-2xl font-bold">
                  {((confidence?.overall ?? 1) * 100).toFixed(0)}%
                </span>
              </div>
              <Progress value={(confidence?.overall ?? 1) * 100} className="h-2" />
              <p className="text-xs text-muted-foreground mt-1">
                Signal: {((confidence?.signal ?? 1) * 100).toFixed(0)}% | 
                Stability: {((confidence?.stability ?? 1) * 100).toFixed(0)}%
              </p>
            </div>

            {/* Safety Status */}
            <div>
              <div className="flex items-center gap-2 mb-2">
                {state.safety.emergencyMode ? (
                  <Skull className="h-5 w-5 text-red-500" />
                ) : (
                  <ShieldCheck className="h-5 w-5 text-green-500" />
                )}
                <span className="font-medium">
                  {state.safety.emergencyMode ? "Emergency Mode" : "Safety Normal"}
                </span>
              </div>
              <div className="text-sm text-muted-foreground">
                Violations: {state.safety.violationCount}
              </div>
              <div className="text-sm text-muted-foreground">
                Constraints: {state.constraints.length}
              </div>
            </div>
          </div>

          {/* Dominant Factor */}
          <div className="mt-4 flex items-center gap-2 text-sm">
            <Signal className="h-4 w-4" />
            <span className="font-medium">Dominant Factor:</span>
            <Badge variant="outline">{state.risk.dominantFactor}</Badge>
            {state.prediction.timeToEvent !== Infinity && (
              <span className="text-muted-foreground">
                | Time to event: ~{Math.round(state.prediction.timeToEvent)}s
              </span>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Mode & Override Controls */}
      <div className="grid gap-4 lg:grid-cols-2">
        {/* Operating Mode Control */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium flex items-center gap-2">
              <Settings2 className="h-4 w-4" />
              Operating Mode
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-2 gap-2">
              <ModeButton
                mode="AUTONOMOUS"
                current={state.mode}
                icon={<Zap className="h-4 w-4" />}
                label="Autonomous"
                description="Phoenix acts independently"
                onClick={() => setMode("AUTONOMOUS")}
              />
              <ModeButton
                mode="ADVISORY"
                current={state.mode}
                icon={<Radio className="h-4 w-4" />}
                label="Advisory"
                description="Phoenix recommends"
                onClick={() => setMode("ADVISORY")}
              />
              <ModeButton
                mode="SUPERVISED"
                current={state.mode}
                icon={<Users className="h-4 w-4" />}
                label="Supervised"
                description="Approval required"
                onClick={() => setMode("SUPERVISED")}
              />
              <ModeButton
                mode="MANUAL"
                current={state.mode}
                icon={<UserCheck className="h-4 w-4" />}
                label="Manual"
                description="Human control"
                onClick={() => setMode("MANUAL")}
              />
            </div>
          </CardContent>
        </Card>

        {/* Signal Agreement */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium flex items-center gap-2">
              <Scale className="h-4 w-4" />
              Multi-Signal Agreement
            </CardTitle>
          </CardHeader>
          <CardContent>
            {agreement ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-sm">Agreement</span>
                  <span className="font-bold">{(agreement.agreement * 100).toFixed(0)}%</span>
                </div>
                <Progress value={agreement.agreement * 100} className="h-2" />
                
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div>
                    <span className="text-muted-foreground">Agreeing:</span>
                    <div className="flex flex-wrap gap-1 mt-1">
                      {agreement.agreeingSignals.map((s) => (
                        <Badge key={s} variant="secondary" className="text-xs">{s}</Badge>
                      ))}
                      {agreement.agreeingSignals.length === 0 && (
                        <span className="text-muted-foreground">None</span>
                      )}
                    </div>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Disagreeing:</span>
                    <div className="flex flex-wrap gap-1 mt-1">
                      {agreement.disagreeingSignals.map((s) => (
                        <Badge key={s} variant="outline" className="text-xs">{s}</Badge>
                      ))}
                    </div>
                  </div>
                </div>

                {agreement.consensus && (
                  <div className="flex items-center gap-1 text-green-500 text-sm">
                    <ShieldCheck className="h-4 w-4" />
                    Consensus reached
                  </div>
                )}
              </div>
            ) : (
              <p className="text-muted-foreground text-sm">No signal data</p>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Tabs for detailed views */}
      <Tabs defaultValue="timeline">
        <TabsList className="flex-wrap">
          <TabsTrigger value="timeline">Risk Timeline</TabsTrigger>
          <TabsTrigger value="decisions">Decision Trace</TabsTrigger>
          <TabsTrigger value="constraints">Constraints</TabsTrigger>
          <TabsTrigger value="control">Control Variables</TabsTrigger>
          <TabsTrigger value="architecture">Architecture</TabsTrigger>
        </TabsList>

        {/* Risk Timeline Tab */}
        <TabsContent value="timeline" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <TrendingUp className="h-5 w-5" />
                Risk Timeline
              </CardTitle>
              <CardDescription>Visual timeline of risk, predictions, and actions</CardDescription>
            </CardHeader>
            <CardContent>
              <ScrollArea className="h-96">
                {traces.length === 0 ? (
                  <p className="text-center text-muted-foreground py-8">
                    No decision traces yet. The nervous system is collecting data...
                  </p>
                ) : (
                  <div className="space-y-2">
                    {traces.slice().reverse().map((trace, idx) => (
                      <TimelineEvent
                        key={trace.id}
                        trace={trace}
                        isLatest={idx === 0}
                        onClick={() => setSelectedTrace(trace)}
                      />
                    ))}
                  </div>
                )}
              </ScrollArea>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Decision Trace Tab */}
        <TabsContent value="decisions" className="space-y-4">
          {selectedTrace ? (
            <DecisionTraceView trace={selectedTrace} onClose={() => setSelectedTrace(null)} />
          ) : (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Activity className="h-5 w-5" />
                  Decision Traces
                </CardTitle>
                <CardDescription>
                  Click on a timeline event to see the full causal chain
                </CardDescription>
              </CardHeader>
              <CardContent>
                <ScrollArea className="h-64">
                  {traces.length === 0 ? (
                    <p className="text-center text-muted-foreground py-8">
                      No decision traces available
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {traces.map((trace) => (
                        <div
                          key={trace.id}
                          className="flex items-center justify-between p-3 rounded-lg bg-muted hover:bg-muted/80 cursor-pointer"
                          onClick={() => setSelectedTrace(trace)}
                        >
                          <div className="flex items-center gap-3">
                            <Badge className={`${RISK_COLORS[trace.risk.globalLevel]} text-white`}>
                              {trace.risk.globalLevel}
                            </Badge>
                            <span className="font-mono text-sm">{trace.decision.action}</span>
                          </div>
                          <span className="text-xs text-muted-foreground">
                            {new Date(trace.timestamp).toLocaleTimeString()}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </ScrollArea>
              </CardContent>
            </Card>
          )}
        </TabsContent>

        {/* Constraints Tab */}
        <TabsContent value="constraints" className="space-y-4">
          <div className="grid gap-4 lg:grid-cols-2">
            {/* Active Constraints */}
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium flex items-center gap-2">
                  <Lock className="h-4 w-4" />
                  Active Constraints
                </CardTitle>
              </CardHeader>
              <CardContent>
                {state.constraints.length === 0 ? (
                  <p className="text-muted-foreground text-sm">No active constraints</p>
                ) : (
                  <div className="space-y-2">
                    {state.constraints.map((c, idx) => (
                      <div
                        key={idx}
                        className="flex items-center justify-between p-2 rounded bg-muted"
                      >
                        <div>
                          <span className="font-mono text-sm">{c.variable}</span>
                          <Badge variant="outline" className="ml-2">{c.type}</Badge>
                          <p className="text-xs text-muted-foreground">{c.reason}</p>
                        </div>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => removeConstraint(c.variable)}
                        >
                          <Unlock className="h-4 w-4" />
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Add Constraint Form */}
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium">Add Constraint</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="grid grid-cols-2 gap-2">
                  <select
                    className="bg-muted border rounded-md px-2 py-1 text-sm"
                    value={constraintForm.variable}
                    onChange={(e) => setConstraintForm({ ...constraintForm, variable: e.target.value })}
                  >
                    <option value="admissionRate">Admission Rate</option>
                    <option value="maxConcurrency">Max Concurrency</option>
                    <option value="retryBackoffMultiplier">Retry Backoff</option>
                    <option value="circuitBreakerThreshold">Circuit Breaker</option>
                    <option value="timeoutScale">Timeout Scale</option>
                  </select>
                  <select
                    className="bg-muted border rounded-md px-2 py-1 text-sm"
                    value={constraintForm.type}
                    onChange={(e) => setConstraintForm({ ...constraintForm, type: e.target.value as "range" | "lock" | "value" })}
                  >
                    <option value="range">Range</option>
                    <option value="lock">Lock</option>
                    <option value="value">Force Value</option>
                  </select>
                </div>

                {constraintForm.type === "range" && (
                  <div className="grid grid-cols-2 gap-2">
                    <Input
                      placeholder="Min"
                      type="number"
                      value={constraintForm.min}
                      onChange={(e) => setConstraintForm({ ...constraintForm, min: e.target.value })}
                    />
                    <Input
                      placeholder="Max"
                      type="number"
                      value={constraintForm.max}
                      onChange={(e) => setConstraintForm({ ...constraintForm, max: e.target.value })}
                    />
                  </div>
                )}

                {(constraintForm.type === "value" || constraintForm.type === "lock") && (
                  <Input
                    placeholder="Value"
                    type="number"
                    value={constraintForm.value}
                    onChange={(e) => setConstraintForm({ ...constraintForm, value: e.target.value })}
                  />
                )}

                <Input
                  placeholder="Reason"
                  value={constraintForm.reason}
                  onChange={(e) => setConstraintForm({ ...constraintForm, reason: e.target.value })}
                />

                <Button onClick={setConstraint} className="w-full">
                  <Lock className="h-4 w-4 mr-1" /> Set Constraint
                </Button>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        {/* Control Variables Tab */}
        <TabsContent value="control" className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            <ControlVariableDisplay
              name="Max Concurrency"
              value={state.controlVariables.maxConcurrency}
              min={5}
              max={200}
              unit="requests"
            />
            <ControlVariableDisplay
              name="Admission Rate"
              value={state.controlVariables.admissionRate * 100}
              min={10}
              max={100}
              unit="%"
            />
            <ControlVariableDisplay
              name="Retry Backoff"
              value={state.controlVariables.retryBackoffMultiplier}
              min={1.5}
              max={4.0}
              unit="x"
            />
            <ControlVariableDisplay
              name="Circuit Breaker"
              value={state.controlVariables.circuitBreakerThreshold * 100}
              min={10}
              max={80}
              unit="% err"
            />
            <ControlVariableDisplay
              name="Timeout Scale"
              value={state.controlVariables.timeoutScale}
              min={0.5}
              max={3.0}
              unit="x"
            />
            <Card className="p-4">
              <div className="text-sm font-medium text-muted-foreground mb-2">Stability State</div>
              <div className={`text-lg font-bold ${STABILITY_COLORS[state.stability.state] || ""}`}>
                {state.stability.state}
              </div>
              <div className="text-xs text-muted-foreground mt-1">
                Oscillation Risk: {(state.stability.oscillationRisk * 100).toFixed(0)}%
              </div>
            </Card>
          </div>
        </TabsContent>

        {/* Architecture Tab */}
        <TabsContent value="architecture">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Brain className="h-5 w-5 text-purple-500" />
                Runtime Nervous System Architecture
              </CardTitle>
              <CardDescription>Stage 5+ Prediction-Based Prevention</CardDescription>
            </CardHeader>
            <CardContent>
              <pre className="text-xs bg-muted p-4 rounded-md overflow-x-auto">
{`┌─────────────────────────────────────────────────────────────────────────┐
│                    RUNTIME NERVOUS SYSTEM (RNS)                          │
│                                                                          │
│   "Observe → Predict → Prevent → Adapt"                                  │
│                                                                          │
│   ┌───────────────────────────────────────────────────────────────────┐  │
│   │ SIGNAL PROCESSING LAYER                                           │  │
│   │   queueGrowthRate = Δqueue/Δt                                     │  │
│   │   errorAcceleration = d(errorRate)/dt                             │  │
│   │   latencyDrift = Δp95/Δt                                          │  │
│   │   capacityMargin = available/max                                  │  │
│   │   retryPressure = retries/totalRequests                           │  │
│   └───────────────────────────────────────────────────────────────────┘  │
│                              ↓                                           │
│   ┌───────────────────────────────────────────────────────────────────┐  │
│   │ PREDICTION ENGINE                                                 │  │
│   │   • Queue saturation ETA                                          │  │
│   │   • Error spike forecast                                          │  │
│   │   • Latency collapse prediction                                   │  │
│   │   • Capacity exhaustion timing                                    │  │
│   │   • Confidence scoring                                            │  │
│   └───────────────────────────────────────────────────────────────────┘  │
│                              ↓                                           │
│   ┌───────────────────────────────────────────────────────────────────┐  │
│   │ RISK ENGINE                                                       │  │
│   │   Composite Score = 0.20q + 0.25e + 0.20l + 0.15c + 0.10r + 0.10p│  │
│   │   Multi-signal agreement detection                                │  │
│   └───────────────────────────────────────────────────────────────────┘  │
│                              ↓                                           │
│   ┌───────────────────────┐    ┌───────────────────────┐                 │
│   │ STABILITY CONTROLLER  │    │ SAFETY GUARD          │                 │
│   │ • Anti-oscillation    │    │ • Hard limits         │                 │
│   │ • Cooldown periods    │    │ • Emergency mode      │                 │
│   │ • Variance guard      │    │ • Bounds enforcement  │                 │
│   └───────────────────────┘    └───────────────────────┘                 │
│                              ↓                                           │
│   ┌───────────────────────────────────────────────────────────────────┐  │
│   │ HUMAN OVERRIDE LAYER                                              │  │
│   │   AUTONOMOUS → ADVISORY → SUPERVISED → MANUAL                     │  │
│   │   • Soft override (bounds)                                        │  │
│   │   • Policy lock (freeze params)                                   │  │
│   │   • Manual control (human acts)                                   │  │
│   └───────────────────────────────────────────────────────────────────┘  │
│                              ↓                                           │
│   ┌───────────────────────────────────────────────────────────────────┐  │
│   │ DECISION TELEMETRY                                                │  │
│   │   Full causal chain: Metrics → Signals → Prediction → Risk        │  │
│   │                     → Stability → Safety → Decision               │  │
│   └───────────────────────────────────────────────────────────────────┘  │
└─────────────────────────────────────────────────────────────────────────┘`}
              </pre>

              <div className="mt-4 space-y-2">
                <h4 className="font-medium">Stage 5+ Key Innovations:</h4>
                <ul className="text-sm text-muted-foreground space-y-1 list-disc list-inside">
                  <li><strong>Prediction Layer:</strong> Forecast problems BEFORE they happen</li>
                  <li><strong>Stability Guard:</strong> Anti-oscillation protection with cooldown periods</li>
                  <li><strong>Safety Envelope:</strong> Hard limits on all control variables</li>
                  <li><strong>Human Override:</strong> 4 operating modes (AUTONOMOUS → ADVISORY → SUPERVISED → MANUAL)</li>
                  <li><strong>Decision Telemetry:</strong> Full causal chain for every decision</li>
                  <li><strong>Multi-Signal Agreement:</strong> Act only when signals agree</li>
                </ul>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}

// ============ Helper Components ============

function ModeButton({
  mode,
  current,
  icon,
  label,
  description,
  onClick,
}: {
  mode: string;
  current: string;
  icon: React.ReactNode;
  label: string;
  description: string;
  onClick: () => void;
}) {
  const isActive = mode === current;

  return (
    <Button
      variant={isActive ? "default" : "outline"}
      className={`h-auto flex-col items-start p-3 ${isActive ? MODE_COLORS[mode] + " text-white" : ""}`}
      onClick={onClick}
    >
      <div className="flex items-center gap-1">
        {icon}
        <span className="font-medium">{label}</span>
      </div>
      <span className="text-xs opacity-80">{description}</span>
    </Button>
  );
}

function TimelineEvent({
  trace,
  isLatest,
  onClick,
}: {
  trace: DecisionTrace;
  isLatest: boolean;
  onClick: () => void;
}) {
  const riskColor = RISK_COLORS[trace.risk.globalLevel] || "bg-gray-500";

  return (
    <div
      className={`flex items-start gap-3 p-3 rounded-lg cursor-pointer hover:bg-muted/80 ${isLatest ? "bg-muted" : ""}`}
      onClick={onClick}
    >
      {/* Risk indicator */}
      <div className={`w-2 h-full min-h-[60px] rounded-full ${riskColor}`} />

      {/* Content */}
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 mb-1">
          <Badge className={`${riskColor} text-white`}>
            {trace.risk.globalLevel}
          </Badge>
          <span className="font-mono text-sm">{trace.decision.action}</span>
          {isLatest && <Badge variant="outline" className="text-xs">Latest</Badge>}
        </div>
        <p className="text-sm text-muted-foreground truncate">
          {trace.explanation}
        </p>
        <div className="flex items-center gap-4 text-xs text-muted-foreground mt-1">
          <span>
            <Clock className="h-3 w-3 inline mr-1" />
            {new Date(trace.timestamp).toLocaleTimeString()}
          </span>
          <span>Dominant: {trace.risk.dominantFactor}</span>
          <span>Confidence: {(trace.decision.confidence * 100).toFixed(0)}%</span>
        </div>
      </div>
    </div>
  );
}

function DecisionTraceView({ trace, onClose }: { trace: DecisionTrace; onClose: () => void }) {
  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <CardTitle className="flex items-center gap-2">
            <Activity className="h-5 w-5" />
            Decision Trace #{trace.cycleNumber}
          </CardTitle>
          <Button variant="ghost" size="sm" onClick={onClose}>
            Back to List
          </Button>
        </div>
        <CardDescription>
          {new Date(trace.timestamp).toLocaleString()}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ScrollArea className="h-[500px]">
          <div className="space-y-6">
            {/* Explanation */}
            <div className="p-4 bg-muted rounded-lg">
              <h4 className="font-medium mb-2">Summary</h4>
              <p>{trace.explanation}</p>
            </div>

            {/* Causal Chain */}
            <div>
              <h4 className="font-medium mb-2">Causal Chain</h4>
              <div className="space-y-1">
                {trace.causalChain.map((step, idx) => (
                  <div key={idx} className="flex items-start gap-2 text-sm">
                    <span className="font-mono text-muted-foreground">{idx + 1}.</span>
                    <span>{step}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Metrics → Signals → Predictions → Risk → Decision */}
            <div className="grid gap-4 md:grid-cols-2">
              {/* Raw Metrics */}
              <Card className="p-3">
                <h5 className="font-medium text-sm mb-2">Raw Metrics</h5>
                <div className="grid grid-cols-2 gap-1 text-xs font-mono">
                  <div>Queue: {trace.metrics.queueDepth}</div>
                  <div>Active: {trace.metrics.activeRequests}</div>
                  <div>Errors: {(trace.metrics.errorRate * 100).toFixed(2)}%</div>
                  <div>P95: {trace.metrics.p95Latency.toFixed(0)}ms</div>
                  <div>Capacity: {(trace.metrics.capacityMargin * 100).toFixed(0)}%</div>
                  <div>Retry: {(trace.metrics.retryPressure * 100).toFixed(0)}%</div>
                </div>
              </Card>

              {/* Derived Signals */}
              <Card className="p-3">
                <h5 className="font-medium text-sm mb-2">Derived Signals (Δ/Δt)</h5>
                <div className="grid grid-cols-2 gap-1 text-xs font-mono">
                  <div>Queue Δ: {trace.signals.queueGrowthRate.toFixed(2)}</div>
                  <div>Error Δ: {(trace.signals.errorAcceleration * 100).toFixed(3)}%</div>
                  <div>Latency Δ: {trace.signals.latencyDrift.toFixed(1)}ms/s</div>
                  <div>Variance: {trace.signals.latencyVariance.toFixed(1)}</div>
                </div>
              </Card>

              {/* Predictions */}
              <Card className="p-3">
                <h5 className="font-medium text-sm mb-2">Predictions</h5>
                <div className="space-y-1 text-xs">
                  <div className="flex justify-between">
                    <span>Overall Risk:</span>
                    <span>{(trace.predictions.overallRisk * 100).toFixed(0)}%</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Worst Case:</span>
                    <span>{trace.predictions.worstCase || "None"}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Confidence:</span>
                    <span>{(trace.predictions.confidence * 100).toFixed(0)}%</span>
                  </div>
                </div>
              </Card>

              {/* Risk Scores */}
              <Card className="p-3">
                <h5 className="font-medium text-sm mb-2">Risk Components</h5>
                <div className="space-y-1">
                  {[
                    { label: "Queue", value: trace.risk.queueRisk },
                    { label: "Error", value: trace.risk.errorRisk },
                    { label: "Latency", value: trace.risk.latencyRisk },
                    { label: "Capacity", value: trace.risk.capacityRisk },
                    { label: "Retry", value: trace.risk.retryRisk },
                  ].map(({ label, value }) => (
                    <div key={label} className="flex items-center justify-between text-xs">
                      <span>{label}:</span>
                      <div className="flex items-center gap-2 flex-1 max-w-[100px]">
                        <Progress value={value * 100} className="h-1 flex-1" />
                        <span className="font-mono w-8">{(value * 100).toFixed(0)}%</span>
                      </div>
                    </div>
                  ))}
                </div>
              </Card>

              {/* Stability */}
              <Card className="p-3">
                <h5 className="font-medium text-sm mb-2">Stability Check</h5>
                <div className="space-y-1 text-xs">
                  <div className="flex justify-between">
                    <span>State:</span>
                    <span className={STABILITY_COLORS[trace.stability.state]}>{trace.stability.state}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Can Adjust:</span>
                    <span>{trace.stability.canAdjust ? "Yes" : "No"}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Oscillation Risk:</span>
                    <span>{(trace.stability.oscillationRisk * 100).toFixed(0)}%</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Cooldown:</span>
                    <span>{trace.stability.cooldownRemaining.toFixed(0)}s</span>
                  </div>
                </div>
              </Card>

              {/* Safety */}
              <Card className="p-3">
                <h5 className="font-medium text-sm mb-2">Safety Constraints</h5>
                <div className="space-y-1 text-xs">
                  <div className="flex justify-between">
                    <span>Emergency Mode:</span>
                    <span>{trace.safety.emergencyMode ? "Yes" : "No"}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Bounds Applied:</span>
                    <span>{trace.safety.boundsApplied.length}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Violations:</span>
                    <span className={trace.safety.violations.length > 0 ? "text-red-500" : ""}>
                      {trace.safety.violations.length}
                    </span>
                  </div>
                </div>
              </Card>
            </div>

            {/* Decision */}
            <Card className="p-4">
              <h5 className="font-medium mb-2">Final Decision</h5>
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <Badge className={`${RISK_COLORS[trace.risk.globalLevel]} text-white`}>
                    {trace.decision.action}
                  </Badge>
                  <span className="text-sm">{trace.decision.reason}</span>
                </div>

                {trace.decision.adjustments.length > 0 && (
                  <div className="mt-3">
                    <h6 className="text-sm font-medium mb-1">Adjustments</h6>
                    <div className="space-y-1">
                      {trace.decision.adjustments.map((adj, idx) => (
                        <div key={idx} className="flex items-center justify-between text-xs bg-muted p-2 rounded">
                          <span className="font-mono">{adj.variable}</span>
                          <span>
                            {adj.previousValue.toFixed(2)} → {adj.newValue.toFixed(2)}
                            <span className={adj.percentChange > 0 ? "text-red-500 ml-1" : "text-green-500 ml-1"}>
                              ({adj.percentChange > 0 ? "+" : ""}{(adj.percentChange * 100).toFixed(0)}%)
                            </span>
                          </span>
                          <Badge variant="outline" className="text-xs">{adj.source}</Badge>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </Card>
          </div>
        </ScrollArea>
      </CardContent>
    </Card>
  );
}

function ControlVariableDisplay({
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
