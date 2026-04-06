"use client";

import { useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Brain, ChevronDown, ChevronRight, Lightbulb, AlertTriangle } from "lucide-react";
import { cn } from "@/lib/utils";
import { motion, AnimatePresence } from "framer-motion";
import { StatusBadge, StepStatusIcon } from "./StatusBadge";
import type { AgentSession } from "./types";

interface ExecutionResultProps {
  activeResult: AgentSession;
}

export function ExecutionResult({ activeResult }: ExecutionResultProps) {
  const [expandedStep, setExpandedStep] = useState<number | null>(null);

  return (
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
  );
}
