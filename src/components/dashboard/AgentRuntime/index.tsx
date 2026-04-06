"use client";

import { useState, useEffect, useCallback } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Target, Play, Loader2, RefreshCw, Trash2 } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { StatsGrid } from "./StatsGrid";
import { ArchitectureDiagram } from "./ArchitectureDiagram";
import { ExecutionResult } from "./ExecutionResult";
import { SessionHistory } from "./SessionHistory";
import type { AgentSession, RuntimeStatus, SessionListItem } from "./types";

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
// Main Component
// ============================================================

export function AgentRuntime() {
  const [goal, setGoal] = useState("");
  const [strategy, setStrategy] = useState("dag");
  const [executing, setExecuting] = useState(false);
  const [runtimeStatus, setRuntimeStatus] = useState<RuntimeStatus | null>(null);
  const [sessions, setSessions] = useState<SessionListItem[]>([]);
  const [activeResult, setActiveResult] = useState<AgentSession | null>(null);

  // --- Data fetching ---

  const fetchStatus = useCallback(async () => {
    try {
      const res = await fetch("/api/agent/sessions?view=status");
      if (res.ok) setRuntimeStatus(await res.json());
    } catch (err) {
      console.error("[AgentRuntime] fetchStatus error:", err);
    }
  }, []);

  const fetchSessions = useCallback(async () => {
    try {
      const res = await fetch("/api/agent/task");
      if (res.ok) {
        const data = await res.json();
        setSessions(data.sessions || []);
      }
    } catch (err) {
      console.error("[AgentRuntime] fetchSessions error:", err);
    }
  }, []);

  useEffect(() => {
    fetchStatus();
    fetchSessions();
    const interval = setInterval(fetchStatus, 5000);
    return () => clearInterval(interval);
  }, [fetchStatus, fetchSessions]);

  // --- Actions ---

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

        try {
          const sessRes = await fetch(`/api/agent/sessions?id=${data.session_id}`);
          if (sessRes.ok) {
            const fullSession = await sessRes.json();
            session.steps = fullSession.steps || [];
            session.reflectionHistory = fullSession.reflectionHistory || [];
          }
        } catch (err) {
          console.error("[AgentRuntime] fetchSession error:", err);
        }

        setActiveResult(session);
        setGoal("");
        fetchSessions();
        fetchStatus();
      }
    } catch (err) {
      console.error("[AgentRuntime] executeGoal error:", err);
    } finally {
      setExecuting(false);
    }
  }, [goal, strategy, executing, fetchSessions, fetchStatus]);

  const clearSessions = useCallback(async () => {
    try {
      await fetch("/api/agent/sessions", { method: "DELETE" });
      fetchSessions();
      fetchStatus();
    } catch (err) {
      console.error("[AgentRuntime] clearSessions error:", err);
    }
  }, [fetchSessions, fetchStatus]);

  // --- Render ---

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
                <span className="text-xs text-muted-foreground">Strategy</span>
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
            <ExecutionResult activeResult={activeResult} />
          </motion.div>
        )}
      </AnimatePresence>

      {/* Stats Grid */}
      <motion.div variants={item}>
        <StatsGrid runtimeStatus={runtimeStatus} />
      </motion.div>

      {/* Architecture Diagram */}
      <motion.div variants={item}>
        <ArchitectureDiagram />
      </motion.div>

      {/* Session History */}
      <motion.div variants={item}>
        <SessionHistory sessions={sessions} />
      </motion.div>
    </motion.div>
  );
}
