"use client";

import { useMemo } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { usePhoenixApi } from "@/hooks/usePhoenixApi";
import { normalizeUsage } from "@/lib/normalizers";
import { DEMO_API_KEYS } from "@/lib/phoenix-api";
import { Wallet, AlertTriangle, TrendingDown, DollarSign, CreditCard } from "lucide-react";
import { cn } from "@/lib/utils";

interface BudgetProps {
  apiKey: string;
}

export function Budget({ apiKey }: BudgetProps) {
  const { usage, loading } = usePhoenixApi(apiKey);

  // Normalize usage data - defensive, never crashes
  const usageVM = useMemo(() => normalizeUsage(usage), [usage]);

  // Calculate budget percentage - safe from undefined
  const budgetPercentage = useMemo(() => {
    if (!usageVM.budgetLimit || usageVM.budgetLimit === 0) return 0;
    return Math.min((usageVM.currentSpend / usageVM.budgetLimit) * 100, 100);
  }, [usageVM]);

  // Get budget status
  const getBudgetStatus = () => {
    if (!usageVM.budgetLimit || usageVM.budgetLimit === 0) {
      return { status: "No Budget", color: "text-muted-foreground", alert: null };
    }
    if (budgetPercentage >= 100) {
      return { status: "Exceeded", color: "text-red-600", alert: "error" };
    }
    if (budgetPercentage >= 80) {
      return { status: "Warning", color: "text-amber-600", alert: "warning" };
    }
    return { status: "Healthy", color: "text-green-600", alert: null };
  };

  const budgetStatus = getBudgetStatus();

  // Spending by model for breakdown - safe from undefined
  const spendingByModel = useMemo(() => {
    return usageVM.models
      .map((model) => ({
        model: model.name,
        cost: model.cost,
        percentage:
          usageVM.currentSpend > 0 ? (model.cost / usageVM.currentSpend) * 100 : 0,
      }))
      .sort((a, b) => b.cost - a.cost);
  }, [usageVM]);

  if (!apiKey) {
    return (
      <div className="space-y-6">
        <div>
          <h2 className="text-2xl font-bold">Budget</h2>
          <p className="text-muted-foreground">Track your spending and budget limits</p>
        </div>
        <Card>
          <CardContent className="py-12 text-center">
            <Wallet className="h-12 w-12 text-muted-foreground mx-auto mb-4" />
            <p className="text-lg font-medium">No API Key Selected</p>
            <p className="text-muted-foreground">Enter an API key to view budget information</p>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h2 className="text-2xl font-bold">Budget</h2>
        <p className="text-muted-foreground">Track your spending and budget limits</p>
      </div>

      {/* Alert for budget warnings */}
      {budgetStatus.alert && (
        <Alert variant={budgetStatus.alert === "error" ? "destructive" : "default"}>
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>
            {budgetStatus.alert === "error" ? "Budget Exceeded" : "Budget Warning"}
          </AlertTitle>
          <AlertDescription>
            {budgetStatus.alert === "error"
              ? "You have exceeded your budget limit. API requests will be blocked."
              : "You have used over 80% of your budget limit. Consider increasing your limit."}
          </AlertDescription>
        </Alert>
      )}

      {/* Budget Overview */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Wallet className="h-5 w-5" />
            Budget Overview
          </CardTitle>
          <CardDescription>Current spending vs budget limit</CardDescription>
        </CardHeader>
        <CardContent>
          {loading.usage ? (
            <div className="space-y-4">
              <div className="h-8 bg-muted animate-pulse rounded-lg" />
              <div className="h-4 bg-muted animate-pulse rounded w-1/2" />
            </div>
          ) : (
            <div className="space-y-6">
              {/* Progress Bar */}
              <div>
                <div className="flex justify-between items-center mb-2">
                  <span className="text-sm text-muted-foreground">Budget Used</span>
                  <span className={cn("text-sm font-medium", budgetStatus.color)}>
                    {budgetPercentage.toFixed(1)}%
                  </span>
                </div>
                <Progress
                  value={budgetPercentage}
                  className={cn(
                    "h-3",
                    budgetPercentage >= 100 && "[&>div]:bg-red-500",
                    budgetPercentage >= 80 && budgetPercentage < 100 && "[&>div]:bg-amber-500"
                  )}
                />
              </div>

              {/* Amount Display */}
              <div className="grid grid-cols-3 gap-4">
                <div className="text-center p-4 rounded-lg bg-muted/50">
                  <p className="text-2xl font-bold">${usageVM.currentSpend.toFixed(4)}</p>
                  <p className="text-sm text-muted-foreground">Current Spend</p>
                </div>
                <div className="text-center p-4 rounded-lg bg-muted/50">
                  <p className="text-2xl font-bold">${usageVM.budgetLimit.toFixed(2)}</p>
                  <p className="text-sm text-muted-foreground">Budget Limit</p>
                </div>
                <div className="text-center p-4 rounded-lg bg-muted/50">
                  <p className="text-2xl font-bold text-green-600">
                    ${usageVM.remainingBudget.toFixed(2)}
                  </p>
                  <p className="text-sm text-muted-foreground">Remaining</p>
                </div>
              </div>

              {/* Status Badge */}
              <div className="flex items-center justify-between">
                <span className="text-sm text-muted-foreground">Status</span>
                <Badge
                  variant={
                    budgetPercentage >= 100
                      ? "destructive"
                      : budgetPercentage >= 80
                      ? "outline"
                      : "default"
                  }
                  className={cn(
                    budgetPercentage >= 80 && budgetPercentage < 100 && "border-amber-500 text-amber-600"
                  )}
                >
                  {budgetStatus.status}
                </Badge>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Spending by Model */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <TrendingDown className="h-5 w-5" />
            Spending by Model
          </CardTitle>
          <CardDescription>Cost breakdown by model usage</CardDescription>
        </CardHeader>
        <CardContent>
          {loading.usage ? (
            <div className="space-y-3">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="h-10 bg-muted animate-pulse rounded-lg" />
              ))}
            </div>
          ) : spendingByModel.length > 0 ? (
            <div className="space-y-4">
              {spendingByModel.map((item) => (
                <div key={item.model} className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium truncate">{item.model}</span>
                    <span className="text-sm text-muted-foreground">
                      ${item.cost.toFixed(4)} ({item.percentage.toFixed(1)}%)
                    </span>
                  </div>
                  <Progress
                    value={item.percentage}
                    className="h-2"
                  />
                </div>
              ))}
            </div>
          ) : (
            <div className="py-8 text-center text-muted-foreground">
              No spending data available
            </div>
          )}
        </CardContent>
      </Card>

      {/* Demo API Keys */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <CreditCard className="h-5 w-5" />
            Demo API Keys
          </CardTitle>
          <CardDescription>Available demo keys for testing</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid gap-4">
            {DEMO_API_KEYS.map((demo) => (
              <div
                key={demo.key}
                className="flex items-center justify-between p-4 rounded-lg border"
              >
                <div>
                  <p className="font-medium">{demo.name}</p>
                  <p className="text-sm text-muted-foreground">{demo.key}</p>
                </div>
                <div className="text-right">
                  <p className="text-sm text-muted-foreground">Budget</p>
                  <p className="font-medium">${demo.budget.toFixed(2)}</p>
                </div>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Quick Stats */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Card className="p-4">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-green-100 dark:bg-green-900/30">
              <DollarSign className="h-5 w-5 text-green-600" />
            </div>
            <div>
              <p className="text-sm text-muted-foreground">Cost per Request</p>
              <p className="text-lg font-bold">
                ${usageVM.currentSpend > 0 ? (usageVM.currentSpend / 10).toFixed(4) : "0.0000"}
              </p>
            </div>
          </div>
        </Card>
        <Card className="p-4">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-amber-100 dark:bg-amber-900/30">
              <Wallet className="h-5 w-5 text-amber-600" />
            </div>
            <div>
              <p className="text-sm text-muted-foreground">Daily Average</p>
              <p className="text-lg font-bold">
                ${usageVM.currentSpend > 0 ? (usageVM.currentSpend / 30).toFixed(4) : "0.0000"}
              </p>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}
