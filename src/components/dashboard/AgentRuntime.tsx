"use client";

import { useState, useEffect, useCallback } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Brain, Play, CheckCircle, XCircle, Clock, Loader2,
  Wrench, Database, RefreshCw, ArrowRight, Target,
  Lightbulb, Zap, BarChart3, Layers, RotateCcw,
  ChevronDown, ChevronRight, AlertTriangle, Trash2,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { motion, AnimatePresence } from "framer-motion";

// ============================================================
// Types
// ============================================================

interface AgentSession {
  id: string;
  goal: string;
  status: string;
  plan: AgentPlan | null;
  steps: StepResult[];
  reflectionHistory: ReflectionRecord[];
  createdAt: number;
  completedAt: number | null;
  error: string | null;
}

interface AgentPlan {
  id: string;
  goal: string;
  steps: PlanStep[];
  strategy: string;
}

interface PlanStep {
  id: string;
  index: number;
  description: string;
  action: { type: string; prompt?: string; toolName?: string };
  status: string;
}

interface StepResult {
  stepId: string;
  stepIndex: number;
  status: string;
  output: string;
  durationMs: number;
  reflection: ReflectionRecord | null;
  error: string | null;
  tokensUsed: { input: number; output: number };
}

interface ReflectionRecord {
  stepId: string;
  evaluation: string;
  qualityScore: number;
  issues: string[];
  suggestedFix: string;
  action: string;
}

interface RuntimeStatus {
  version: string;
  architecture?: string;
  sessions: { active: number; maxSessions: number };
  stats: {
    totalSessions: number;
    completedSessions: number;
    failedSessions: number;
    totalStepsExecuted: number;
    totalToolCalls: number;
    totalReflections: number;
    totalTokensUsed: { input: number; output: number };
    averageStepsPerSession: number;
    averageReflectionScore: number;
    dagExecutions?: number;
    parallelStepsExecuted?: number;
    averageDAGDepth?: number;
  };
  memory: {
    workingCount: number;
    shortTermCount: number;
    longTermCount: number;
    totalCount: number;
    contextTokens: number;
    maxContextTokens: number;
    needsCompression: boolean;
    persistence?: { adapter: string; persisted?: number; recovered?: number };
  };
  tools: {
    totalTools: number;
    builtInTools: number;
    customTools: number;
    byCategory: Record<string, number>;
    totalCalls: number;
    successRate: string;
  };
  capabilities?: Record<string, boolean>;
  scheduler?: {
    queueSize: number;
    activeTasks: number;
    completedTasks: number;
    failedTasks: number;
    rateLimitRemaining: number;
    isPaused: boolean;
  };
}

// ============================================================
// Animation
// ============================================================

const container = {
  hidden: { opacity: 0 },
  show: { opacity: 1, transition: { staggerChildren: 0.06 } },
};
const item = {
  hidden: { opacity: 0, y: 10 },
  show: { opacity: 1, y: 0 },
};

// ============================================================
// Component
// ============================================================

export function AgentRuntime() {
  const [goal, setGoal] = useState("");
  const [strategy, setStrategy] = useState("dag");
  const [executing, setExecuting] = useState(false);
  const [expandedStep, setExpandedStep] = useState<number | null>(null);
  const [runtimeStatus, setRuntimeStatus] = useState<RuntimeStatus | null>(null);
  const [sessions, setSessions] = useState<Array<{ id: string; goal: string; status: string; stepsCompleted: number; stepsTotal: number; createdAt: number; durationMs: number }>>([]);
  const [activeResult, setActiveResult] = useState<AgentSession | null>(null);

  const fetchStatus = useCallback(async () => {
    try {
      const res = await fetch("/api/agent/sessions?view=status");
      if (res.ok) setRuntimeStatus(await res.json());
    } catch { /* ignore */ }
  }, []);

  const fetchSessions = useCallback(async () => {
    try {
      const res = await fetch("/api/agent/task");
      if (res.ok) {
        const data = await res.json();
        setSessions(data.sessions || []);
      }
    } catch { /* ignore */ }
  }, []);

  useEffect(() => {
    fetchStatus();
    fetchSessions();
    const interval = setInterval(() => {
      fetchStatus();
    }, 5000);
    return () => clearInterval(interval);
  }, [fetchStatus, fetchSessions]);

  const executeGoal = useCallback(async () => {
    if (!goal.trim() || executing) return;
    setExecuting(true);
    setActiveResult(null);

    try {
      const res = await fetch("/api/agent/task", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ goal, strategy }),
      });

      if (res.ok) {
        const data = await res.json();
        const session: AgentSession = {
          id: data.session_id,
          goal: data.plan?.goal || goal,
          status: data.status,
          plan: data.plan,
          steps: [],
          reflectionHistory: [],
          createdAt: Date.now() - (data.duration_ms || 0),
          completedAt: data.status === "completed" ? Date.now() : null,
          error: data.error || null,
        };

        // Fetch the full session for step details
        try {
          const sessRes = await fetch(`/api/agent/sessions?id=${data.session_id}`);
          if (sessRes.ok) {
            const fullSession = await sessRes.json();
            session.steps = fullSession.steps || [];
            session.reflectionHistory = fullSession.reflectionHistory || [];
          }
        } catch { /* ignore */ }

        setActiveResult(session);
        setGoal("");
        fetchSessions();
        fetchStatus();
      }
    } catch {
      // Error handling
    } finally {
      setExecuting(false);
    }
  }, [goal, strategy, executing, fetchSessions, fetchStatus]);

  const clearSessions = useCallback(async () => {
    try {
      await fetch("/api/agent/sessions", { method: "DELETE" });
      fetchSessions();
      fetchStatus();
    } catch { /* ignore */ }
  }, [fetchSessions, fetchStatus]);

  const stats = runtimeStatus?.stats;
  const memStats = runtimeStatus?.memory;
  const toolStats = runtimeStatus?.tools;

  return (
    <motion.div variants={container} initial="hidden" animate="show" className="space-y-6">
      {/* Header */}
      <motion.div variants={item}>
        <div className="relative overflow-hidden rounded-xl bg-gradient-to-br from-primary/10 via-primary/5 to-transparent border border-primary/10 p-6">
          <div className="relative z-10">
            <div className="flex items-center justify-between">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-xl font-bold tracking-tight">Agent Runtime</h2>
                  <Badge variant="outline" className="text-[10px]">v7.0</Badge>
                </div>
                <p className="text-sm text-muted-foreground mt-1">
                  Agent Operating System — DAG execution, state machine, persistent memory, sandbox, scheduler
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={clearSessions}
                  className="gap-1.5 text-xs"
                >
                  <Trash2 className="h-3 w-3" />
                  Clear
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => { fetchStatus(); fetchSessions(); }}
                  className="gap-1.5"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          </div>
          <div className="absolute -right-8 -top-8 w-32 h-32 bg-primary/5 rounded-full blur-2xl" />
        </div>
      </motion.div>

      {/* Goal Input */}
      <motion.div variants={item}>
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <Target className="h-4 w-4 text-primary" />
              Execute a Goal
            </CardTitle>
            <CardDescription>
              The agent will plan, execute, reflect, and return results
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <Textarea
              value={goal}
              onChange={(e) => setGoal(e.target.value)}
              placeholder="Enter a goal... e.g. 'Explain how circuit breakers work' or 'Write a sorting algorithm in Python'"
              className="min-h-[80px] resize-none text-sm"
              disabled={executing}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                  executeGoal();
                }
              }}
            />
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Select value={strategy} onValueChange={setStrategy} disabled={executing}>
                  <SelectTrigger className="w-[150px] h-8 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="dag">DAG (Parallel)</SelectItem>
                    <SelectItem value="sequential">Sequential</SelectItem>
                    <SelectItem value="adaptive">Adaptive</SelectItem>
                    <SelectItem value="parallel">Parallel</SelectItem>
                  </SelectContent>
                </Select>
                <span className="text-xs text-muted-foreground">
                  Strategy
                </span>
              </div>
              <Button
                onClick={executeGoal}
                disabled={!goal.trim() || executing}
                size="sm"
                className="gap-2"
              >
                {executing ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Executing...
                  </>
                ) : (
                  <>
                    <Play className="h-3.5 w-3.5" />
                    Execute
                  </>
                )}
              </Button>
            </div>
          </CardContent>
        </Card>
      </motion.div>

      {/* Active Result */}
      <AnimatePresence>
        {activeResult && (
          <motion.div
            variants={item}
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
          >
            <Card>
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between">
                  <div>
                    <CardTitle className="flex items-center gap-2 text-base">
                      <Brain className="h-4 w-4 text-primary" />
                      Execution Result
                    </CardTitle>
                    <CardDescription className="mt-1">
                      {activeResult.goal.slice(0, 100)}
                      {activeResult.goal.length > 100 && "..."}
                    </CardDescription>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusBadge status={activeResult.status} />
                    {activeResult.completedAt && (
                      <span className="text-xs text-muted-foreground">
                        {(activeResult.completedAt - activeResult.createdAt) / 1000}s
                      </span>
                    )}
                  </div>
                </div>
              </CardHeader>
              <CardContent>
                {/* Plan Steps */}
                {activeResult.plan && (
                  <div className="space-y-2 mb-4">
                    <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
                      Plan ({activeResult.plan.steps.length} steps)
                    </p>
                    {activeResult.plan.steps.map((step, i) => {
                      const stepResult = activeResult.steps.find((s) => s.stepId === step.id);
                      const isExpanded = expandedStep === i;
                      const reflection = stepResult?.reflection;

                      return (
                        <div
                          key={step.id}
                          className={cn(
                            "rounded-lg border transition-colors",
                            step.status === "completed" && "border-green-500/20 bg-green-500/5",
                            step.status === "failed" && "border-red-500/20 bg-red-500/5",
                            step.status === "running" && "border-primary/20 bg-primary/5",
                            step.status === "pending" && "border-border/50",
                            step.status === "reflecting" && "border-yellow-500/20 bg-yellow-500/5",
                          )}
                        >
                          <div
                            className="flex items-center gap-2 p-2.5 cursor-pointer"
                            onClick={() => setExpandedStep(isExpanded ? null : i)}
                          >
                            {isExpanded ? (
                              <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
                            ) : (
                              <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />
                            )}
                            <StepStatusIcon status={step.status} />
                            <span className="text-sm font-medium flex-1 truncate">
                              {step.description.slice(0, 80)}
                            </span>
                            <div className="flex items-center gap-1.5">
                              <Badge
                                variant="outline"
                                className={cn(
                                  "text-[9px] px-1 py-0",
                                  step.action.type === "llm_call" && "bg-purple-500/10 text-purple-600 border-purple-500/20",
                                  step.action.type === "tool_call" && "bg-orange-500/10 text-orange-600 border-orange-500/20",
                                )}
                              >
                                {step.action.type === "llm_call" ? "LLM" : step.action.type === "tool_call" ? "TOOL" : step.action.type}
                              </Badge>
                              {stepResult && (
                                <span className="text-[10px] text-muted-foreground tabular-nums">
                                  {stepResult.durationMs}ms
                                </span>
                              )}
                            </div>
                          </div>

                          <AnimatePresence>
                            {isExpanded && stepResult && (
                              <motion.div
                                initial={{ height: 0, opacity: 0 }}
                                animate={{ height: "auto", opacity: 1 }}
                                exit={{ height: 0, opacity: 0 }}
                                className="overflow-hidden"
                              >
                                <div className="px-4 pb-3 pt-1 border-t border-border/30">
                                  {/* Step Output */}
                                  <div className="bg-muted/30 rounded-md p-3 mb-3 max-h-60 overflow-y-auto">
                                    <p className="text-xs text-muted-foreground mb-1 font-medium">Output</p>
                                    <pre className="text-xs whitespace-pre-wrap font-mono leading-relaxed">
                                      {stepResult.output.slice(0, 2000)}
                                      {stepResult.output.length > 2000 && "..."}
                                    </pre>
                                  </div>

                                  {/* Reflection */}
                                  {reflection && (
                                    <div className={cn(
                                      "rounded-md p-3 border",
                                      reflection.evaluation === "satisfactory" && "bg-green-500/5 border-green-500/20",
                                      reflection.evaluation === "partial" && "bg-yellow-500/5 border-yellow-500/20",
                                      reflection.evaluation === "error" && "bg-red-500/5 border-red-500/20",
                                      reflection.evaluation === "insufficient" && "bg-orange-500/5 border-orange-500/20",
                                    )}>
                                      <div className="flex items-center gap-2 mb-2">
                                        <Lightbulb className="h-3.5 w-3.5" />
                                        <span className="text-xs font-medium">Reflection</span>
                                        <Badge
                                          variant="outline"
                                          className={cn(
                                            "text-[9px] px-1 py-0",
                                            reflection.evaluation === "satisfactory" && "bg-green-500/10 text-green-600",
                                            reflection.evaluation === "partial" && "bg-yellow-500/10 text-yellow-600",
                                            reflection.evaluation === "error" && "bg-red-500/10 text-red-600",
                                          )}
                                        >
                                          {reflection.evaluation}
                                        </Badge>
                                        <span className="text-[10px] text-muted-foreground tabular-nums">
                                          score: {(reflection.qualityScore * 100).toFixed(0)}%
                                        </span>
                                      </div>
                                      {reflection.issues.length > 0 && (
                                        <div className="flex flex-wrap gap-1 mb-1.5">
                                          {reflection.issues.map((issue, j) => (
                                            <span key={j} className="text-[10px] px-1.5 py-0.5 bg-muted rounded text-muted-foreground">
                                              {issue}
                                            </span>
                                          ))}
                                        </div>
                                      )}
                                      <p className="text-xs text-muted-foreground">
                                        Action: <span className="font-medium">{reflection.action}</span>
                                        {" — "}{reflection.suggestedFix}
                                      </p>
                                    </div>
                                  )}

                                  {/* Token usage */}
                                  {(stepResult.tokensUsed.input > 0 || stepResult.tokensUsed.output > 0) && (
                                    <div className="flex gap-3 mt-2 text-[10px] text-muted-foreground">
                                      <span>In: {stepResult.tokensUsed.input} tokens</span>
                                      <span>Out: {stepResult.tokensUsed.output} tokens</span>
                                    </div>
                                  )}
                                </div>
                              </motion.div>
                            )}
                          </AnimatePresence>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Final result summary */}
                {activeResult.status === "completed" && activeResult.steps.length > 0 && (
                  <div className="rounded-lg bg-primary/5 border border-primary/10 p-3">
                    <p className="text-xs font-medium text-primary mb-1">Final Result</p>
                    <p className="text-sm leading-relaxed">
                      {activeResult.steps[activeResult.steps.length - 1]?.output?.slice(0, 500)}
                    </p>
                  </div>
                )}

                {activeResult.error && (
                  <div className="rounded-lg bg-destructive/5 border border-destructive/20 p-3 mt-2">
                    <div className="flex items-center gap-2 mb-1">
                      <AlertTriangle className="h-3.5 w-3.5 text-destructive" />
                      <span className="text-xs font-medium text-destructive">Error</span>
                    </div>
                    <p className="text-sm text-destructive/80">{activeResult.error}</p>
                  </div>
                )}
              </CardContent>
            </Card>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Stats Grid */}
      <motion.div variants={item} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Agent Stats */}
        <Card className="h-full">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center gap-2">
              <Brain className="h-3.5 w-3.5 text-primary" />
              Agent Stats
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs text-muted-foreground">Sessions</span>
                <span className="text-sm font-medium tabular-nums">{stats?.totalSessions ?? 0}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-xs text-muted-foreground">Completed</span>
                <span className="text-sm font-medium text-green-600 tabular-nums">{stats?.completedSessions ?? 0}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-xs text-muted-foreground">Failed</span>
                <span className="text-sm font-medium text-red-600 tabular-nums">{stats?.failedSessions ?? 0}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-xs text-muted-foreground">Avg Steps</span>
                <span className="text-sm font-medium tabular-nums">{stats?.averageStepsPerSession ?? 0}</span>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Tools */}
        <Card className="h-full">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center gap-2">
              <Wrench className="h-3.5 w-3.5 text-orange-500" />
              Tool Registry
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs text-muted-foreground">Total Tools</span>
                <span className="text-sm font-medium tabular-nums">{toolStats?.totalTools ?? 0}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-xs text-muted-foreground">Built-in</span>
                <span className="text-sm font-medium tabular-nums">{toolStats?.builtInTools ?? 0}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-xs text-muted-foreground">Custom</span>
                <span className="text-sm font-medium tabular-nums">{toolStats?.customTools ?? 0}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-xs text-muted-foreground">Success Rate</span>
                <span className="text-sm font-medium tabular-nums">{toolStats?.successRate ?? "0.0"}%</span>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Memory */}
        <Card className="h-full">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center gap-2">
              <Database className="h-3.5 w-3.5 text-blue-500" />
              Memory Layer
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs text-muted-foreground">Total Entries</span>
                <span className="text-sm font-medium tabular-nums">{memStats?.totalCount ?? 0}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-xs text-muted-foreground">Context</span>
                <span className="text-sm font-medium tabular-nums">
                  {memStats?.contextTokens ?? 0}/{memStats?.maxContextTokens ?? 8000}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-xs text-muted-foreground">Working</span>
                <span className="text-sm font-medium tabular-nums">{memStats?.workingCount ?? 0}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-xs text-muted-foreground">Long-term</span>
                <span className="text-sm font-medium tabular-nums">{memStats?.longTermCount ?? 0}</span>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Reflection + DAG */}
        <Card className="h-full">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center gap-2">
              <RotateCcw className="h-3.5 w-3.5 text-purple-500" />
              Execution Stats
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs text-muted-foreground">Reflections</span>
                <span className="text-sm font-medium tabular-nums">{stats?.totalReflections ?? 0}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-xs text-muted-foreground">Avg Score</span>
                <span className="text-sm font-medium tabular-nums">
                  {((stats?.averageReflectionScore ?? 0) * 100).toFixed(0)}%
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-xs text-muted-foreground">DAG Executions</span>
                <span className="text-sm font-medium tabular-nums text-purple-600">{stats?.dagExecutions ?? 0}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-xs text-muted-foreground">Parallel Steps</span>
                <span className="text-sm font-medium tabular-nums">{stats?.parallelStepsExecuted ?? 0}</span>
              </div>
            </div>
          </CardContent>
        </Card>
      </motion.div>

      {/* Architecture Diagram */}
      <motion.div variants={item}>
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base flex items-center gap-2">
              <Layers className="h-4 w-4 text-primary" />
              Architecture
            </CardTitle>
            <CardDescription>Phoenix Agent OS v7 — full execution stack</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="flex flex-col items-center gap-2">
              {[
                { label: "User Goal", icon: Target, color: "text-primary bg-primary/10 border-primary/20" },
                { label: "Scheduler (Priority Queue)", icon: Clock, color: "text-cyan-600 bg-cyan-500/10 border-cyan-500/20" },
                { label: "Task Planner → DAG", icon: Lightbulb, color: "text-purple-600 bg-purple-500/10 border-purple-500/20" },
                { label: "State Machine (Lifecycle)", icon: RotateCcw, color: "text-indigo-600 bg-indigo-500/10 border-indigo-500/20" },
                { label: "Context Builder (7 Sources)", icon: Layers, color: "text-teal-600 bg-teal-500/10 border-teal-500/20" },
                { label: "Tool Sandbox (Abort + Timeout)", icon: Wrench, color: "text-orange-600 bg-orange-500/10 border-orange-500/20" },
                { label: "Memory Layer (Persistent)", icon: Database, color: "text-blue-600 bg-blue-500/10 border-blue-500/20" },
                { label: "Phoenix Gateway → Providers", icon: Zap, color: "text-amber-600 bg-amber-500/10 border-amber-500/20" },
              ].map((layer, i, arr) => (
                <div key={i} className="flex flex-col items-center gap-1">
                  <div className={cn(
                    "flex items-center gap-2 px-4 py-2 rounded-lg border text-sm font-medium",
                    layer.color,
                  )}>
                    <layer.icon className="h-3.5 w-3.5" />
                    {layer.label}
                  </div>
                  {i < arr.length - 1 && (
                    <ArrowRight className="h-4 w-4 text-muted-foreground/40" />
                  )}
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      </motion.div>

      {/* Sessions History */}
      <motion.div variants={item}>
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Session History</CardTitle>
            <CardDescription>Recent agent executions</CardDescription>
          </CardHeader>
          <CardContent>
            {sessions.length === 0 ? (
              <div className="text-center py-8 text-muted-foreground">
                <Brain className="h-8 w-8 mx-auto mb-2 opacity-30" />
                <p className="text-sm">No sessions yet</p>
                <p className="text-xs mt-1">Execute a goal above to get started</p>
              </div>
            ) : (
              <div className="space-y-2 max-h-60 overflow-y-auto">
                {sessions.map((session) => (
                  <div
                    key={session.id}
                    className="flex items-center justify-between p-2.5 rounded-lg border border-border/50 hover:bg-muted/30 transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <StatusBadge status={session.status} />
                      <div className="min-w-0">
                        <p className="text-sm font-medium truncate">{session.goal}</p>
                        <p className="text-[10px] text-muted-foreground">
                          {session.stepsCompleted}/{session.stepsTotal} steps · {(session.durationMs / 1000).toFixed(1)}s
                        </p>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </motion.div>
    </motion.div>
  );
}

// ============================================================
// Sub-components
// ============================================================

function StatusBadge({ status }: { status: string }) {
  return (
    <Badge
      variant="outline"
      className={cn(
        "text-[10px] shrink-0",
        status === "completed" && "bg-green-500/10 text-green-600 border-green-500/20",
        status === "executing" && "bg-primary/10 text-primary border-primary/20",
        status === "failed" && "bg-red-500/10 text-red-600 border-red-500/20",
        status === "paused" && "bg-yellow-500/10 text-yellow-600 border-yellow-500/20",
        status === "created" && "bg-blue-500/10 text-blue-600 border-blue-500/20",
      )}
    >
      {status}
    </Badge>
  );
}

function StepStatusIcon({ status }: { status: string }) {
  switch (status) {
    case "completed":
      return <CheckCircle className="h-3.5 w-3.5 text-green-500 shrink-0" />;
    case "failed":
      return <XCircle className="h-3.5 w-3.5 text-red-500 shrink-0" />;
    case "running":
      return <Loader2 className="h-3.5 w-3.5 text-primary animate-spin shrink-0" />;
    case "reflecting":
      return <Lightbulb className="h-3.5 w-3.5 text-yellow-500 shrink-0" />;
    default:
      return <Clock className="h-3.5 w-3.5 text-muted-foreground shrink-0" />;
  }
}
