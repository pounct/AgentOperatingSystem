"use client";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Shield, AlertTriangle, CheckCircle, Clock, RefreshCw, Zap } from "lucide-react";

export function ReliabilityBudget() {
  // Mock reliability data - in production this would come from the runtime
  const reliabilityMetrics = {
    aimd: {
      currentConcurrency: 75,
      minConcurrency: 10,
      maxConcurrency: 100,
      lastAdjustment: "2s ago",
      trend: "stable",
    },
    budget: {
      retryBudget: 85,
      failureBudget: 20,
      globalBudget: 95,
    },
    providers: [
      { name: "openai", health: 0.95, latency: 120, circuitState: "closed" },
      { name: "anthropic", health: 0.92, latency: 180, circuitState: "closed" },
      { name: "ollama", health: 0.88, latency: 250, circuitState: "closed" },
    ],
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h2 className="text-2xl font-bold">Reliability Budget</h2>
        <p className="text-muted-foreground">Stage 3 Reliability Runtime Controls</p>
      </div>

      {/* AIMD Controller */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Zap className="h-5 w-5" />
            AIMD Concurrency Controller
          </CardTitle>
          <CardDescription>Additive Increase, Multiplicative Decrease</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="space-y-4">
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-sm font-medium">Current Concurrency</span>
                <span className="text-lg font-bold">{reliabilityMetrics.aimd.currentConcurrency}</span>
              </div>
              <Progress 
                value={(reliabilityMetrics.aimd.currentConcurrency / reliabilityMetrics.aimd.maxConcurrency) * 100} 
                className="h-2" 
              />
              <div className="flex justify-between text-xs text-muted-foreground mt-1">
                <span>Min: {reliabilityMetrics.aimd.minConcurrency}</span>
                <span>Max: {reliabilityMetrics.aimd.maxConcurrency}</span>
              </div>
            </div>
            <div className="flex items-center gap-4 text-sm">
              <Badge variant="outline">Trend: {reliabilityMetrics.aimd.trend}</Badge>
              <span className="text-muted-foreground">Last: {reliabilityMetrics.aimd.lastAdjustment}</span>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Budget Status */}
      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium flex items-center gap-2">
              <RefreshCw className="h-4 w-4" />
              Retry Budget
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{reliabilityMetrics.budget.retryBudget}%</div>
            <Progress value={reliabilityMetrics.budget.retryBudget} className="h-2 mt-2" />
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium flex items-center gap-2">
              <AlertTriangle className="h-4 w-4" />
              Failure Budget
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{reliabilityMetrics.budget.failureBudget}%</div>
            <Progress value={reliabilityMetrics.budget.failureBudget} className="h-2 mt-2" />
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium flex items-center gap-2">
              <Shield className="h-4 w-4" />
              Global Budget
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{reliabilityMetrics.budget.globalBudget}%</div>
            <Progress value={reliabilityMetrics.budget.globalBudget} className="h-2 mt-2" />
          </CardContent>
        </Card>
      </div>

      {/* Provider Health */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Shield className="h-5 w-5" />
            Provider Health
          </CardTitle>
          <CardDescription>Real-time provider status with EWMA health scoring</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="space-y-3">
            {reliabilityMetrics.providers.map((provider) => (
              <div key={provider.name} className="flex items-center justify-between p-3 rounded-lg border">
                <div className="flex items-center gap-3">
                  {provider.health > 0.9 ? (
                    <CheckCircle className="h-5 w-5 text-green-500" />
                  ) : provider.health > 0.7 ? (
                    <Clock className="h-5 w-5 text-yellow-500" />
                  ) : (
                    <AlertTriangle className="h-5 w-5 text-red-500" />
                  )}
                  <div>
                    <p className="font-medium capitalize">{provider.name}</p>
                    <p className="text-xs text-muted-foreground">
                      Health: {(provider.health * 100).toFixed(0)}% • Latency: {provider.latency}ms
                    </p>
                  </div>
                </div>
                <Badge 
                  variant={provider.circuitState === "closed" ? "default" : "destructive"}
                >
                  {provider.circuitState}
                </Badge>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Info */}
      <Card className="bg-muted/50">
        <CardContent className="py-4">
          <p className="text-sm text-muted-foreground">
            <strong>Stage 3 Reliability Runtime:</strong> This view shows the reliability primitives
            including AIMD concurrency control, retry budgets, failure budgets, and provider health 
            with EWMA scoring. For the full adaptive runtime with pressure control and execution 
            classes, see the <strong>Adaptive Runtime</strong> tab.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
