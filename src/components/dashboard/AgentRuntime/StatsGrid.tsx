"use client";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Brain, Wrench, Database, RotateCcw } from "lucide-react";
import type { RuntimeStatus } from "./types";

interface StatsGridProps {
  runtimeStatus: RuntimeStatus | null;
}

export function StatsGrid({ runtimeStatus }: StatsGridProps) {
  const stats = runtimeStatus?.stats;
  const memStats = runtimeStatus?.memory;
  const toolStats = runtimeStatus?.tools;

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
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
    </div>
  );
}
