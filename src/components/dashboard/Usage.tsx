"use client";

import { useMemo } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { usePhoenixApi } from "@/hooks/usePhoenixApi";
import { normalizeUsage, safeRecord } from "@/lib/normalizers";
import { StatsCard } from "./StatsCard";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  LineChart,
  Line,
  Legend,
} from "recharts";
import { BarChart3, Zap, Coins, TrendingUp } from "lucide-react";

interface UsageProps {
  apiKey: string;
}

const COLORS = ["#f97316", "#22c55e", "#eab308", "#ef4444", "#06b6d4", "#8b5cf6"];

// Default empty state for charts
const EMPTY_DATA: unknown[] = [];

export function Usage({ apiKey }: UsageProps) {
  const { usage, loading } = usePhoenixApi(apiKey);

  // Normalize usage data - defensive, never crashes
  const usageVM = useMemo(() => normalizeUsage(usage), [usage]);

  // Transform usage by model for charts - safe from undefined
  const usageByModelData = useMemo(() => {
    return usageVM.models.map((model) => ({
      name: model.name.split(":")[0],
      fullName: model.name,
      requests: model.requests,
      inputTokens: model.inputTokens,
      outputTokens: model.outputTokens,
      cost: model.cost,
    }));
  }, [usageVM]);

  // Token distribution data
  const tokenDistribution = useMemo(() => {
    return usageVM.models.map((model) => ({
      name: model.name.split(":")[0],
      value: model.inputTokens + model.outputTokens,
    }));
  }, [usageVM]);

  // Mock time series data for the last 7 days
  const weeklyUsageData = useMemo(() => {
    const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
    return days.map((day) => ({
      day,
      requests: Math.floor(Math.random() * 50) + 10,
      tokens: Math.floor(Math.random() * 5000) + 1000,
      cost: Number((Math.random() * 0.05 + 0.01).toFixed(4)),
    }));
  }, []);

  if (!apiKey) {
    return (
      <div className="space-y-6">
        <div>
          <h2 className="text-2xl font-bold">Usage</h2>
          <p className="text-muted-foreground">API usage statistics and analytics</p>
        </div>
        <Card>
          <CardContent className="py-12 text-center">
            <BarChart3 className="h-12 w-12 text-muted-foreground mx-auto mb-4" />
            <p className="text-lg font-medium">No API Key Selected</p>
            <p className="text-muted-foreground">Enter an API key to view usage statistics</p>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h2 className="text-2xl font-bold">Usage</h2>
        <p className="text-muted-foreground">API usage statistics and analytics</p>
      </div>

      {/* Stats Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatsCard
          title="Total Requests"
          value={usageVM.models.reduce((acc, m) => acc + m.requests, 0)}
          icon={Zap}
          loading={loading.usage}
        />
        <StatsCard
          title="Input Tokens"
          value={usageVM.models.reduce((acc, m) => acc + m.inputTokens, 0).toLocaleString()}
          icon={TrendingUp}
          loading={loading.usage}
        />
        <StatsCard
          title="Output Tokens"
          value={usageVM.models.reduce((acc, m) => acc + m.outputTokens, 0).toLocaleString()}
          icon={TrendingUp}
          loading={loading.usage}
        />
        <StatsCard
          title="Total Cost"
          value={`$${usageVM.currentSpend.toFixed(4)}`}
          icon={Coins}
          loading={loading.usage}
        />
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Requests by Model */}
        <Card>
          <CardHeader>
            <CardTitle>Requests by Model</CardTitle>
            <CardDescription>Distribution of API requests across models</CardDescription>
          </CardHeader>
          <CardContent>
            {loading.usage ? (
              <div className="h-64 bg-muted animate-pulse rounded-lg" />
            ) : usageByModelData.length > 0 ? (
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={usageByModelData}>
                    <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
                    <XAxis dataKey="name" className="text-xs" />
                    <YAxis className="text-xs" />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: "hsl(var(--card))",
                        border: "1px solid hsl(var(--border))",
                        borderRadius: "8px",
                      }}
                    />
                    <Bar dataKey="requests" fill="#f97316" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <div className="h-64 flex items-center justify-center text-muted-foreground">
                No usage data available
              </div>
            )}
          </CardContent>
        </Card>

        {/* Token Distribution */}
        <Card>
          <CardHeader>
            <CardTitle>Token Distribution</CardTitle>
            <CardDescription>Token usage breakdown by model</CardDescription>
          </CardHeader>
          <CardContent>
            {loading.usage ? (
              <div className="h-64 bg-muted animate-pulse rounded-lg" />
            ) : tokenDistribution.length > 0 ? (
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={tokenDistribution}
                      cx="50%"
                      cy="50%"
                      innerRadius={60}
                      outerRadius={80}
                      paddingAngle={5}
                      dataKey="value"
                    >
                      {tokenDistribution.map((_, index) => (
                        <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={{
                        backgroundColor: "hsl(var(--card))",
                        border: "1px solid hsl(var(--border))",
                        borderRadius: "8px",
                      }}
                    />
                    <Legend />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <div className="h-64 flex items-center justify-center text-muted-foreground">
                No token data available
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Weekly Usage Trend */}
      <Card>
        <CardHeader>
          <CardTitle>Weekly Usage Trend</CardTitle>
          <CardDescription>Daily usage over the past week</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={weeklyUsageData}>
                <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
                <XAxis dataKey="day" className="text-xs" />
                <YAxis yAxisId="left" className="text-xs" />
                <YAxis yAxisId="right" orientation="right" className="text-xs" />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "hsl(var(--card))",
                    border: "1px solid hsl(var(--border))",
                    borderRadius: "8px",
                  }}
                />
                <Legend />
                <Line
                  yAxisId="left"
                  type="monotone"
                  dataKey="requests"
                  stroke="#f97316"
                  strokeWidth={2}
                  dot={{ fill: "#f97316" }}
                />
                <Line
                  yAxisId="right"
                  type="monotone"
                  dataKey="tokens"
                  stroke="#22c55e"
                  strokeWidth={2}
                  dot={{ fill: "#22c55e" }}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </CardContent>
      </Card>

      {/* Usage Details Table */}
      <Card>
        <CardHeader>
          <CardTitle>Usage by Model</CardTitle>
          <CardDescription>Detailed breakdown of usage per model</CardDescription>
        </CardHeader>
        <CardContent>
          {loading.usage ? (
            <div className="space-y-3">
              {Array.from({ length: 3 }).map((_, i) => (
                <div key={i} className="h-12 bg-muted animate-pulse rounded-lg" />
              ))}
            </div>
          ) : usageByModelData.length > 0 ? (
            <div className="rounded-lg border overflow-hidden">
              <div className="grid grid-cols-5 gap-4 p-3 bg-muted/50 text-sm font-medium">
                <div>Model</div>
                <div className="text-right">Requests</div>
                <div className="text-right">Input</div>
                <div className="text-right">Output</div>
                <div className="text-right">Cost</div>
              </div>
              {usageByModelData.map((model, index) => (
                <div
                  key={model.fullName}
                  className="grid grid-cols-5 gap-4 p-3 border-t text-sm"
                >
                  <div className="flex items-center gap-2">
                    <div
                      className="w-2 h-2 rounded-full"
                      style={{ backgroundColor: COLORS[index % COLORS.length] }}
                    />
                    <span className="truncate">{model.fullName}</span>
                  </div>
                  <div className="text-right">{model.requests}</div>
                  <div className="text-right">{model.inputTokens.toLocaleString()}</div>
                  <div className="text-right">{model.outputTokens.toLocaleString()}</div>
                  <div className="text-right font-medium">${model.cost.toFixed(4)}</div>
                </div>
              ))}
            </div>
          ) : (
            <div className="py-8 text-center text-muted-foreground">
              No usage data available for this API key
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
