"use client";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { StatsCard } from "./StatsCard";
import { usePhoenixApi } from "@/hooks/usePhoenixApi";
import { normalizeHealth, normalizeProviders, normalizeModels, normalizeUsage } from "@/lib/normalizers";
import {
  Server, Cpu, BarChart3, Wallet, Activity,
  CheckCircle, XCircle, Clock, ArrowUpRight,
  ArrowDownRight, Zap, TrendingUp, Shield, RefreshCw
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { motion } from "framer-motion";

interface OverviewProps {
  apiKey: string;
}

// Stagger animation for cards
const container = {
  hidden: { opacity: 0 },
  show: {
    opacity: 1,
    transition: { staggerChildren: 0.06 },
  },
};

const item = {
  hidden: { opacity: 0, y: 10 },
  show: { opacity: 1, y: 0 },
};

export function Overview({ apiKey }: OverviewProps) {
  const { health, providers, models, usage, loading, refreshAll } = usePhoenixApi(apiKey);

  const healthVM = normalizeHealth(health);
  const providersVM = normalizeProviders(providers);
  const modelsVM = normalizeModels(models);
  const usageVM = normalizeUsage(usage);

  const totalProviders = providersVM.totalCount;
  const availableProviders = providersVM.availableCount;
  const totalModels = modelsVM.totalModels;
  const totalUsage = usageVM.currentSpend;
  const remainingBudget = usageVM.remainingBudget;

  const recentActivity = [
    { id: 1, model: "llama3.2:latest", action: "Text generation", tokens: 768, cost: 0.0012, time: "2 min ago", status: "success" },
    { id: 2, model: "gpt-4o", action: "Text generation", tokens: 1536, cost: 0.0256, time: "15 min ago", status: "success" },
    { id: 3, model: "mistral:7b", action: "Text generation", tokens: 384, cost: 0.0008, time: "1 hour ago", status: "success" },
    { id: 4, model: "codellama:34b", action: "Code generation", tokens: 2048, cost: 0.0032, time: "2 hours ago", status: "success" },
    { id: 5, model: "deepseek-coder:33b", action: "Text generation", tokens: 512, cost: 0.0003, time: "3 hours ago", status: "cached" },
  ];

  // Mini chart data (simulated sparkline)
  const sparklineData = [35, 42, 38, 50, 45, 62, 58, 70, 65, 72, 68, 75];
  const maxVal = Math.max(...sparklineData);

  return (
    <motion.div variants={container} initial="hidden" animate="show" className="space-y-6">
      {/* Welcome Banner */}
      <motion.div variants={item}>
        <div className="relative overflow-hidden rounded-xl bg-gradient-to-br from-primary/10 via-primary/5 to-transparent border border-primary/10 p-6">
          <div className="relative z-10">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-xl font-bold tracking-tight">Phoenix Dashboard</h2>
                <p className="text-sm text-muted-foreground mt-1">
                  Intelligent AI model orchestration with real-time monitoring
                </p>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={refreshAll}
                className="gap-2"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Refresh
              </Button>
            </div>
          </div>
          {/* Decorative element */}
          <div className="absolute -right-8 -top-8 w-32 h-32 bg-primary/5 rounded-full blur-2xl" />
          <div className="absolute -right-4 -bottom-4 w-24 h-24 bg-primary/3 rounded-full blur-xl" />
        </div>
      </motion.div>

      {/* Stats Grid */}
      <motion.div variants={item} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatsCard
          title="Total Providers"
          value={totalProviders}
          description={`${availableProviders} available`}
          icon={Server}
          loading={loading.providers}
          trend={{ value: 12, isPositive: true }}
        />
        <StatsCard
          title="Available Models"
          value={totalModels}
          description="Across all providers"
          icon={Cpu}
          loading={loading.models}
          trend={{ value: 8, isPositive: true }}
        />
        <StatsCard
          title="Total Usage"
          value={`$${totalUsage.toFixed(4)}`}
          description="This billing period"
          icon={BarChart3}
          loading={loading.usage}
        />
        <StatsCard
          title="Remaining Budget"
          value={`$${remainingBudget.toFixed(2)}`}
          description={usageVM.budgetLimit > 0 ? `of $${usageVM.budgetLimit.toFixed(2)} limit` : "Set API key"}
          icon={Wallet}
          loading={loading.usage}
        />
      </motion.div>

      {/* Health & Activity Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Provider Health */}
        <motion.div variants={item}>
          <Card className="h-full">
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-base">
                <Activity className="h-4 w-4 text-primary" />
                Provider Health
              </CardTitle>
              <CardDescription>Real-time status of LLM providers</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="space-y-3">
                {loading.providers ? (
                  <div className="space-y-3">
                    {[1, 2, 3].map((i) => (
                      <div key={i} className="h-14 bg-muted/50 animate-pulse rounded-lg" />
                    ))}
                  </div>
                ) : providersVM.providers.length === 0 ? (
                  <div className="text-center py-8 text-muted-foreground">
                    <Server className="h-8 w-8 mx-auto mb-2 opacity-30" />
                    <p className="text-sm">No providers available</p>
                    <p className="text-xs mt-1">Check your gateway connection</p>
                  </div>
                ) : (
                  providersVM.providers.map((provider) => (
                    <div
                      key={provider.name}
                      className={cn(
                        "flex items-center justify-between p-3 rounded-lg border transition-colors",
                        provider.available
                          ? "border-border/50 hover:border-primary/20 hover:bg-primary/5"
                          : "border-destructive/20 bg-destructive/5"
                      )}
                    >
                      <div className="flex items-center gap-3">
                        <div
                          className={cn(
                            "w-8 h-8 rounded-lg flex items-center justify-center",
                            provider.available
                              ? "bg-green-500/10"
                              : "bg-red-500/10"
                          )}
                        >
                          {provider.available ? (
                            <CheckCircle className="h-4 w-4 text-green-500" />
                          ) : (
                            <XCircle className="h-4 w-4 text-red-500" />
                          )}
                        </div>
                        <div>
                          <p className="font-medium text-sm">{provider.name}</p>
                          <p className="text-xs text-muted-foreground">
                            {provider.modelsCount} models
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <Badge
                          variant={provider.available ? "default" : "destructive"}
                          className={cn(
                            "text-[10px]",
                            provider.available && "bg-green-500/10 text-green-600 hover:bg-green-500/15"
                          )}
                        >
                          {provider.available ? "Online" : "Offline"}
                        </Badge>
                        {provider.available && provider.latency > 0 && (
                          <span className="text-xs text-muted-foreground flex items-center gap-1 tabular-nums">
                            <Clock className="h-3 w-3" />
                            {provider.latency}ms
                          </span>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </CardContent>
          </Card>
        </motion.div>

        {/* Recent Activity */}
        <motion.div variants={item}>
          <Card className="h-full">
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle className="flex items-center gap-2 text-base">
                    <TrendingUp className="h-4 w-4 text-primary" />
                    Recent Activity
                  </CardTitle>
                  <CardDescription>Latest API requests</CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent>
              <div className="space-y-2.5 max-h-80 overflow-y-auto pr-1">
                {recentActivity.map((activity) => (
                  <div
                    key={activity.id}
                    className="flex items-center justify-between p-2.5 rounded-lg border border-border/50 hover:bg-muted/30 transition-colors"
                  >
                    <div className="flex items-center gap-3">
                      <div
                        className={cn(
                          "w-8 h-8 rounded-lg flex items-center justify-center",
                          activity.status === "success"
                            ? "bg-green-500/10"
                            : "bg-amber-500/10"
                        )}
                      >
                        <Zap
                          className={cn(
                            "h-3.5 w-3.5",
                            activity.status === "success"
                              ? "text-green-500"
                              : "text-amber-500"
                          )}
                        />
                      </div>
                      <div>
                        <p className="font-medium text-sm">{activity.model}</p>
                        <p className="text-xs text-muted-foreground">{activity.action}</p>
                      </div>
                    </div>
                    <div className="text-right">
                      <p className="text-sm font-medium tabular-nums">
                        ${activity.cost.toFixed(4)}
                      </p>
                      <p className="text-[10px] text-muted-foreground">{activity.time}</p>
                    </div>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </motion.div>
      </div>

      {/* Quick Stats Row */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {/* Gateway Status */}
        <motion.div variants={item}>
          <Card className="h-full">
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Gateway Status</CardTitle>
            </CardHeader>
            <CardContent>
              {loading.health ? (
                <div className="h-16 bg-muted/50 animate-pulse rounded-lg" />
              ) : (
                <div className="flex flex-col gap-3">
                  <div className="flex items-center gap-2">
                    <div
                      className={cn(
                        "w-2.5 h-2.5 rounded-full",
                        healthVM.isHealthy
                          ? "bg-green-500 animate-pulse"
                          : "bg-red-500"
                      )}
                    />
                    <span className="font-medium text-sm capitalize">
                      {healthVM.status}
                    </span>
                    <Badge variant="outline" className="text-[10px]">
                      v{healthVM.version}
                    </Badge>
                  </div>
                  {healthVM.providers.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {healthVM.providers.map((p) => (
                        <Badge
                          key={p.name}
                          variant={p.available ? "secondary" : "destructive"}
                          className="text-[10px]"
                        >
                          {p.name}
                          {p.latency > 0 && ` ${p.latency}ms`}
                        </Badge>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        </motion.div>

        {/* Quick Metrics */}
        <motion.div variants={item}>
          <Card className="h-full">
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Performance</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="space-y-3">
                {[
                  { label: "Avg Latency", value: "142ms", trend: "down", color: "text-green-600" },
                  { label: "Success Rate", value: "99.2%", trend: "up", color: "text-green-600" },
                  { label: "Requests/min", value: "47", trend: "up", color: "text-green-600" },
                ].map((metric) => (
                  <div key={metric.label} className="flex items-center justify-between">
                    <span className="text-sm text-muted-foreground">{metric.label}</span>
                    <div className="flex items-center gap-1.5">
                      <span className="text-sm font-medium tabular-nums">{metric.value}</span>
                      {metric.trend === "down" ? (
                        <ArrowDownRight className="h-3 w-3 text-green-500" />
                      ) : (
                        <ArrowUpRight className="h-3 w-3 text-green-500" />
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </motion.div>

        {/* Reliability */}
        <motion.div variants={item}>
          <Card className="h-full">
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Reliability</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="space-y-3">
                {[
                  { label: "Circuit Breakers", value: "3/3", status: "healthy" },
                  { label: "Fallback Chain", value: "Active", status: "healthy" },
                  { label: "Degradation", value: "None", status: "healthy" },
                ].map((item) => (
                  <div key={item.label} className="flex items-center justify-between">
                    <span className="text-sm text-muted-foreground">{item.label}</span>
                    <div className="flex items-center gap-1.5">
                      <Shield className="h-3 w-3 text-green-500" />
                      <span className="text-sm font-medium">{item.value}</span>
                    </div>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </motion.div>
      </div>

      {/* Request Volume Chart (Simple Bar Chart) */}
      <motion.div variants={item}>
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Request Volume (24h)</CardTitle>
            <CardDescription>API requests over the last 24 hours</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="flex items-end gap-1.5 h-32">
              {sparklineData.map((val, i) => (
                <div
                  key={i}
                  className="flex-1 rounded-t-sm bg-primary/20 hover:bg-primary/40 transition-colors relative group"
                  style={{ height: `${(val / maxVal) * 100}%` }}
                >
                  <div className="absolute -top-6 left-1/2 -translate-x-1/2 text-[9px] text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity tabular-nums whitespace-nowrap">
                    {val}
                  </div>
                </div>
              ))}
            </div>
            <div className="flex justify-between mt-2 text-[10px] text-muted-foreground">
              <span>00:00</span>
              <span>06:00</span>
              <span>12:00</span>
              <span>18:00</span>
              <span>Now</span>
            </div>
          </CardContent>
        </Card>
      </motion.div>
    </motion.div>
  );
}
