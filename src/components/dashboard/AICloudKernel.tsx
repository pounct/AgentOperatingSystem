"use client";

import { useState, useEffect } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { 
  Activity, 
  Brain, 
  TrendingUp, 
  AlertTriangle, 
  Server, 
  Zap,
  Target,
  DollarSign,
  Clock,
  Shield,
  BarChart3,
  LineChart,
  PieChart
} from "lucide-react";

// Types for our AI Cloud Kernel data
interface ProviderHealth {
  provider: string;
  state: "healthy" | "degraded" | "unstable" | "failing" | "cooldown";
  healthScore: number;
  trafficPercentage: number;
  successRate: number;
  avgLatency: number;
  trend: "improving" | "stable" | "declining";
}

interface Anomaly {
  id: string;
  type: string;
  severity: "low" | "medium" | "high" | "critical";
  provider?: string;
  description: string;
  timestamp: number;
}

interface TelemetryStats {
  totalRecords: number;
  totalAnomalies: number;
  providers: string[];
}

interface LearningMetrics {
  accuracy: number;
  sampleCount: number;
  successRate: number;
}

interface RoutingWeights {
  capability: number;
  health: number;
  latency: number;
  reliability: number;
  cost: number;
  quality: number;
}

// State colors for provider health
const stateColors: Record<string, string> = {
  healthy: "bg-green-500",
  degraded: "bg-yellow-500",
  unstable: "bg-orange-500",
  failing: "bg-red-500",
  cooldown: "bg-purple-500",
};

const stateBadges: Record<string, string> = {
  healthy: "bg-green-500/20 text-green-400 border-green-500/30",
  degraded: "bg-yellow-500/20 text-yellow-400 border-yellow-500/30",
  unstable: "bg-orange-500/20 text-orange-400 border-orange-500/30",
  failing: "bg-red-500/20 text-red-400 border-red-500/30",
  cooldown: "bg-purple-500/20 text-purple-400 border-purple-500/30",
};

const severityColors: Record<string, string> = {
  low: "bg-blue-500",
  medium: "bg-yellow-500",
  high: "bg-orange-500",
  critical: "bg-red-500",
};

export function AICloudKernel() {
  const [providerHealth, setProviderHealth] = useState<ProviderHealth[]>([]);
  const [anomalies, setAnomalies] = useState<Anomaly[]>([]);
  const [telemetryStats, setTelemetryStats] = useState<TelemetryStats | null>(null);
  const [learningMetrics, setLearningMetrics] = useState<LearningMetrics | null>(null);
  const [routingWeights, setRoutingWeights] = useState<RoutingWeights | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let mounted = true;
    
    const load = async () => {
      // Simulate data loading
      await new Promise(resolve => setTimeout(resolve, 100));
      
      if (!mounted) return;
      
      // Mock data for demonstration
      setProviderHealth([
        { provider: "openai", state: "healthy", healthScore: 0.95, trafficPercentage: 100, successRate: 0.98, avgLatency: 850, trend: "stable" },
        { provider: "anthropic", state: "healthy", healthScore: 0.92, trafficPercentage: 100, successRate: 0.97, avgLatency: 920, trend: "improving" },
        { provider: "google", state: "degraded", healthScore: 0.75, trafficPercentage: 70, successRate: 0.89, avgLatency: 1500, trend: "declining" },
        { provider: "ollama", state: "healthy", healthScore: 0.88, trafficPercentage: 100, successRate: 0.95, avgLatency: 450, trend: "stable" },
      ]);

      setAnomalies([
        { id: "1", type: "latency_spike", severity: "medium", provider: "google", description: "Latency spike detected: 2500ms vs expected 1000ms", timestamp: Date.now() - 300000 },
        { id: "2", type: "error_burst", severity: "low", provider: "openai", description: "Minor error rate increase: 2% vs expected 1%", timestamp: Date.now() - 600000 },
      ]);

      setTelemetryStats({
        totalRecords: 8756,
        totalAnomalies: 12,
        providers: ["openai", "anthropic", "google", "ollama"],
      });

      setLearningMetrics({
        accuracy: 0.87,
        sampleCount: 8756,
        successRate: 0.96,
      });

      setRoutingWeights({
        capability: 0.25,
        health: 0.20,
        latency: 0.20,
        reliability: 0.15,
        cost: 0.10,
        quality: 0.10,
      });

      setIsLoading(false);
    };
    
    load();
    
    return () => {
      mounted = false;
    };
  }, []);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Activity className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header Stats */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <Card className="bg-gradient-to-br from-green-500/10 to-green-600/5 border-green-500/20">
          <CardContent className="pt-6">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-muted-foreground">Health Score</p>
                <p className="text-2xl font-bold text-green-400">94.2%</p>
              </div>
              <Shield className="h-8 w-8 text-green-400" />
            </div>
            <p className="text-xs text-muted-foreground mt-2">All systems operational</p>
          </CardContent>
        </Card>

        <Card className="bg-gradient-to-br from-blue-500/10 to-blue-600/5 border-blue-500/20">
          <CardContent className="pt-6">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-muted-foreground">Predictions</p>
                <p className="text-2xl font-bold text-blue-400">{learningMetrics?.accuracy ? `${(learningMetrics.accuracy * 100).toFixed(0)}%` : "N/A"}</p>
              </div>
              <Brain className="h-8 w-8 text-blue-400" />
            </div>
            <p className="text-xs text-muted-foreground mt-2">Model accuracy</p>
          </CardContent>
        </Card>

        <Card className="bg-gradient-to-br from-purple-500/10 to-purple-600/5 border-purple-500/20">
          <CardContent className="pt-6">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-muted-foreground">Executions</p>
                <p className="text-2xl font-bold text-purple-400">{telemetryStats?.totalRecords.toLocaleString() || "0"}</p>
              </div>
              <BarChart3 className="h-8 w-8 text-purple-400" />
            </div>
            <p className="text-xs text-muted-foreground mt-2">Historical records</p>
          </CardContent>
        </Card>

        <Card className="bg-gradient-to-br from-orange-500/10 to-orange-600/5 border-orange-500/20">
          <CardContent className="pt-6">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-muted-foreground">Anomalies</p>
                <p className="text-2xl font-bold text-orange-400">{telemetryStats?.totalAnomalies || 0}</p>
              </div>
              <AlertTriangle className="h-8 w-8 text-orange-400" />
            </div>
            <p className="text-xs text-muted-foreground mt-2">Detected this hour</p>
          </CardContent>
        </Card>
      </div>

      {/* Main Content Tabs */}
      <Tabs defaultValue="providers" className="space-y-4">
        <TabsList className="grid w-full grid-cols-4">
          <TabsTrigger value="providers">Provider Health</TabsTrigger>
          <TabsTrigger value="learning">Learning Engine</TabsTrigger>
          <TabsTrigger value="anomalies">Anomalies</TabsTrigger>
          <TabsTrigger value="weights">Routing Weights</TabsTrigger>
        </TabsList>

        {/* Provider Health Tab */}
        <TabsContent value="providers" className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {providerHealth.map((provider) => (
              <Card key={provider.provider} className="bg-card/50">
                <CardHeader className="pb-2">
                  <div className="flex items-center justify-between">
                    <CardTitle className="text-lg flex items-center gap-2">
                      <Server className="h-5 w-5" />
                      {provider.provider}
                    </CardTitle>
                    <Badge className={stateBadges[provider.state]}>
                      {provider.state.toUpperCase()}
                    </Badge>
                  </div>
                  <CardDescription>
                    Trend: {provider.trend === "improving" ? "📈" : provider.trend === "declining" ? "📉" : "➡️"} {provider.trend}
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="space-y-2">
                    <div className="flex justify-between text-sm">
                      <span>Health Score</span>
                      <span>{(provider.healthScore * 100).toFixed(0)}%</span>
                    </div>
                    <Progress value={provider.healthScore * 100} className="h-2" />
                  </div>

                  <div className="grid grid-cols-3 gap-4 text-sm">
                    <div>
                      <p className="text-muted-foreground">Traffic</p>
                      <p className="font-medium">{provider.trafficPercentage}%</p>
                    </div>
                    <div>
                      <p className="text-muted-foreground">Success</p>
                      <p className="font-medium">{(provider.successRate * 100).toFixed(1)}%</p>
                    </div>
                    <div>
                      <p className="text-muted-foreground">Latency</p>
                      <p className="font-medium">{provider.avgLatency}ms</p>
                    </div>
                  </div>

                  {/* Traffic indicator */}
                  <div className="flex items-center gap-2">
                    <div className="flex-1 h-1 bg-muted rounded-full overflow-hidden">
                      <div 
                        className={`h-full ${stateColors[provider.state]}`}
                        style={{ width: `${provider.trafficPercentage}%` }}
                      />
                    </div>
                    <span className="text-xs text-muted-foreground">
                      {provider.trafficPercentage}% capacity
                    </span>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </TabsContent>

        {/* Learning Engine Tab */}
        <TabsContent value="learning" className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <Card className="bg-card/50">
              <CardHeader>
                <CardTitle className="text-lg flex items-center gap-2">
                  <Target className="h-5 w-5" />
                  Prediction Accuracy
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-4xl font-bold text-green-400">
                  {learningMetrics?.accuracy ? `${(learningMetrics.accuracy * 100).toFixed(1)}%` : "N/A"}
                </div>
                <p className="text-sm text-muted-foreground mt-2">
                  Based on {learningMetrics?.sampleCount.toLocaleString() || 0} samples
                </p>
                <Progress value={(learningMetrics?.accuracy || 0) * 100} className="h-3 mt-4" />
              </CardContent>
            </Card>

            <Card className="bg-card/50">
              <CardHeader>
                <CardTitle className="text-lg flex items-center gap-2">
                  <Activity className="h-5 w-5" />
                  Success Rate
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-4xl font-bold text-blue-400">
                  {learningMetrics?.successRate ? `${(learningMetrics.successRate * 100).toFixed(1)}%` : "N/A"}
                </div>
                <p className="text-sm text-muted-foreground mt-2">
                  Overall execution success
                </p>
                <Progress value={(learningMetrics?.successRate || 0) * 100} className="h-3 mt-4" />
              </CardContent>
            </Card>

            <Card className="bg-card/50">
              <CardHeader>
                <CardTitle className="text-lg flex items-center gap-2">
                  <Brain className="h-5 w-5" />
                  Learning Status
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="flex items-center gap-2">
                  <div className="w-3 h-3 rounded-full bg-green-500 animate-pulse" />
                  <span className="text-lg font-medium">Active</span>
                </div>
                <p className="text-sm text-muted-foreground mt-2">
                  Continuously optimizing weights
                </p>
                <div className="mt-4 text-xs text-muted-foreground">
                  Last update: {new Date().toLocaleTimeString()}
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Learning Explanation */}
          <Card className="bg-gradient-to-br from-indigo-500/10 to-purple-500/10 border-indigo-500/20">
            <CardContent className="pt-6">
              <div className="flex items-start gap-4">
                <Brain className="h-8 w-8 text-indigo-400 mt-1" />
                <div>
                  <h3 className="text-lg font-semibold">Adaptive Learning</h3>
                  <p className="text-sm text-muted-foreground mt-1">
                    Phoenix continuously learns from every execution outcome. The learning engine adjusts
                    routing weights to optimize for success rate, latency, and cost based on real-world performance.
                  </p>
                  <div className="flex gap-4 mt-4">
                    <div className="flex items-center gap-2">
                      <TrendingUp className="h-4 w-4 text-green-400" />
                      <span className="text-sm">Self-improving</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <Zap className="h-4 w-4 text-yellow-400" />
                      <span className="text-sm">Real-time adaptation</span>
                    </div>
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Anomalies Tab */}
        <TabsContent value="anomalies" className="space-y-4">
          <Card className="bg-card/50">
            <CardHeader>
              <CardTitle className="text-lg flex items-center gap-2">
                <AlertTriangle className="h-5 w-5" />
                Recent Anomalies
              </CardTitle>
              <CardDescription>
                Automatically detected issues and suggested actions
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="space-y-4">
                {anomalies.length === 0 ? (
                  <div className="text-center py-8 text-muted-foreground">
                    <Shield className="h-12 w-12 mx-auto mb-4 text-green-400" />
                    <p>No anomalies detected</p>
                  </div>
                ) : (
                  anomalies.map((anomaly) => (
                    <div 
                      key={anomaly.id}
                      className="flex items-start gap-4 p-4 rounded-lg bg-muted/50 border"
                    >
                      <div className={`w-3 h-3 rounded-full mt-1.5 ${severityColors[anomaly.severity]}`} />
                      <div className="flex-1">
                        <div className="flex items-center gap-2">
                          <span className="font-medium capitalize">{anomaly.type.replace("_", " ")}</span>
                          <Badge variant="outline" className="text-xs">
                            {anomaly.severity}
                          </Badge>
                          {anomaly.provider && (
                            <Badge variant="secondary" className="text-xs">
                              {anomaly.provider}
                            </Badge>
                          )}
                        </div>
                        <p className="text-sm text-muted-foreground mt-1">
                          {anomaly.description}
                        </p>
                        <p className="text-xs text-muted-foreground mt-2">
                          {new Date(anomaly.timestamp).toLocaleString()}
                        </p>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Routing Weights Tab */}
        <TabsContent value="weights" className="space-y-4">
          <Card className="bg-card/50">
            <CardHeader>
              <CardTitle className="text-lg flex items-center gap-2">
                <PieChart className="h-5 w-5" />
                Dynamic Routing Weights
              </CardTitle>
              <CardDescription>
                Weights are continuously optimized by the learning engine
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="space-y-4">
                {routingWeights && Object.entries(routingWeights).map(([key, value]) => (
                  <div key={key} className="space-y-2">
                    <div className="flex justify-between text-sm">
                      <span className="capitalize flex items-center gap-2">
                        {key === "capability" && <Target className="h-4 w-4" />}
                        {key === "health" && <Shield className="h-4 w-4" />}
                        {key === "latency" && <Clock className="h-4 w-4" />}
                        {key === "reliability" && <Activity className="h-4 w-4" />}
                        {key === "cost" && <DollarSign className="h-4 w-4" />}
                        {key === "quality" && <LineChart className="h-4 w-4" />}
                        {key}
                      </span>
                      <span>{(value * 100).toFixed(0)}%</span>
                    </div>
                    <Progress value={value * 100} className="h-2" />
                  </div>
                ))}
              </div>

              <div className="mt-6 p-4 rounded-lg bg-muted/50">
                <p className="text-sm text-muted-foreground">
                  <strong>How it works:</strong> These weights determine how Phoenix scores and selects
                  providers. The learning engine adjusts these based on real-world outcomes to continuously
                  improve routing decisions.
                </p>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
