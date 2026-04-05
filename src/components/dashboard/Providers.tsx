"use client";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { usePhoenixApi } from "@/hooks/usePhoenixApi";
import { normalizeProviders } from "@/lib/normalizers";
import { RefreshCw, CheckCircle, XCircle, Clock, Zap, Server, AlertTriangle, ArrowRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { motion } from "framer-motion";

const container = {
  hidden: { opacity: 0 },
  show: { opacity: 1, transition: { staggerChildren: 0.05 } },
};

const item = {
  hidden: { opacity: 0, y: 8 },
  show: { opacity: 1, y: 0 },
};

export function Providers() {
  const { providers, loading, fetchProviders } = usePhoenixApi();
  const providersVM = normalizeProviders(providers);

  const getLatencyStatus = (latency: number) => {
    if (latency < 100) return { label: "Fast", color: "text-green-600", bg: "bg-green-500/10" };
    if (latency < 300) return { label: "Normal", color: "text-amber-600", bg: "bg-amber-500/10" };
    return { label: "Slow", color: "text-red-600", bg: "bg-red-500/10" };
  };

  const availability = providersVM.totalCount > 0
    ? (providersVM.availableCount / providersVM.totalCount) * 100
    : 0;

  return (
    <motion.div variants={container} initial="hidden" animate="show" className="space-y-6">
      {/* Header */}
      <motion.div variants={item} className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight">Providers</h2>
          <p className="text-muted-foreground text-sm">LLM provider status and configuration</p>
        </div>
        <Button variant="outline" size="sm" onClick={() => fetchProviders()} disabled={loading.providers} className="gap-2">
          <RefreshCw className={cn("h-3.5 w-3.5", loading.providers && "animate-spin")} />
          Refresh
        </Button>
      </motion.div>

      {/* System Health Overview */}
      <motion.div variants={item}>
        <Card className="border-primary/10 bg-gradient-to-br from-card to-primary/5">
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <Server className="h-4 w-4 text-primary" />
              System Health
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-3">
              <div className="flex items-center justify-between text-sm">
                <span className="text-muted-foreground">Availability</span>
                <span className="font-semibold tabular-nums">{availability.toFixed(0)}%</span>
              </div>
              <Progress value={availability} className="h-2" />
              <div className="flex items-center gap-4 text-sm">
                <div className="flex items-center gap-1.5 text-green-600">
                  <CheckCircle className="h-3.5 w-3.5" />
                  <span>{providersVM.availableCount} Available</span>
                </div>
                <div className="flex items-center gap-1.5 text-red-600">
                  <XCircle className="h-3.5 w-3.5" />
                  <span>{providersVM.totalCount - providersVM.availableCount} Unavailable</span>
                </div>
              </div>
            </div>
          </CardContent>
        </Card>
      </motion.div>

      {/* Provider Cards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {loading.providers ? (
          Array.from({ length: 3 }).map((_, i) => (
            <Card key={i} className="animate-pulse">
              <CardHeader className="pb-2">
                <div className="h-4 bg-muted rounded w-24" />
                <div className="h-3 bg-muted rounded w-32 mt-2" />
              </CardHeader>
              <CardContent>
                <div className="space-y-2">
                  <div className="h-3 bg-muted rounded w-full" />
                  <div className="h-3 bg-muted rounded w-3/4" />
                </div>
              </CardContent>
            </Card>
          ))
        ) : providersVM.providers.length === 0 ? (
          <Card className="col-span-full">
            <CardContent className="py-12 text-center">
              <Server className="h-10 w-10 text-muted-foreground mx-auto mb-3 opacity-30" />
              <p className="text-base font-medium">No providers available</p>
              <p className="text-sm text-muted-foreground mt-1">Check your gateway connection</p>
            </CardContent>
          </Card>
        ) : (
          providersVM.providers.map((provider) => {
            const latencyStatus = provider.latency > 0 ? getLatencyStatus(provider.latency) : null;

            return (
              <motion.div key={provider.name} variants={item}>
                <Card
                  className={cn(
                    "h-full transition-all duration-200 hover:shadow-md",
                    provider.available
                      ? "hover:border-primary/20"
                      : "opacity-70"
                  )}
                >
                  <CardHeader className="pb-2">
                    <div className="flex items-start justify-between">
                      <div className="flex items-center gap-2.5">
                        <div
                          className={cn(
                            "w-8 h-8 rounded-lg flex items-center justify-center",
                            provider.available
                              ? "bg-green-500/10"
                              : "bg-red-500/10"
                          )}
                        >
                          {provider.available ? (
                            <Zap className="h-4 w-4 text-green-500" />
                          ) : (
                            <AlertTriangle className="h-4 w-4 text-red-500" />
                          )}
                        </div>
                        <div>
                          <CardTitle className="text-sm font-semibold">{provider.name}</CardTitle>
                          <CardDescription className="text-xs">{provider.description || "LLM Provider"}</CardDescription>
                        </div>
                      </div>
                      <Badge
                        variant={provider.available ? "default" : "destructive"}
                        className={cn(
                          "text-[10px]",
                          provider.available && "bg-green-500/10 text-green-600 hover:bg-green-500/15 border-green-500/20"
                        )}
                      >
                        {provider.available ? "Active" : "Down"}
                      </Badge>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs text-muted-foreground">Models</span>
                      <Badge variant="outline" className="text-[10px] font-mono">
                        {provider.modelsCount}
                      </Badge>
                    </div>
                    {provider.available && latencyStatus && (
                      <div className="flex items-center justify-between">
                        <span className="text-xs text-muted-foreground flex items-center gap-1">
                          <Clock className="h-3 w-3" />
                          Latency
                        </span>
                        <div className="flex items-center gap-1.5">
                          <span className={cn("text-xs font-medium tabular-nums", latencyStatus.color)}>
                            {provider.latency}ms
                          </span>
                          <Badge
                            variant="outline"
                            className={cn("text-[9px] px-1.5 py-0", latencyStatus.bg, latencyStatus.color)}
                          >
                            {latencyStatus.label}
                          </Badge>
                        </div>
                      </div>
                    )}
                    {provider.available && (
                      <div className="pt-2 border-t">
                        <div className="flex items-center gap-1.5">
                          <div className="w-1.5 h-1.5 rounded-full bg-green-500 animate-pulse" />
                          <span className="text-xs text-green-600 font-medium">Operational</span>
                        </div>
                      </div>
                    )}
                  </CardContent>
                </Card>
              </motion.div>
            );
          })
        )}
      </div>

      {/* Fallback Chain */}
      {providersVM.fallbackChain.length > 0 && (
        <motion.div variants={item}>
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Fallback Chain</CardTitle>
              <CardDescription>Provider priority order for request routing</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="flex flex-wrap items-center gap-2">
                {providersVM.fallbackChain.map((provider, index) => (
                  <div key={provider} className="flex items-center gap-2">
                    <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-muted/50 border border-border/50">
                      <span className="text-xs font-bold text-muted-foreground w-4">{index + 1}</span>
                      <span className="text-sm font-medium">{provider}</span>
                    </div>
                    {index < providersVM.fallbackChain.length - 1 && (
                      <ArrowRight className="h-3.5 w-3.5 text-muted-foreground/40" />
                    )}
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </motion.div>
      )}
    </motion.div>
  );
}
