"use client";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ArrowRight, Target, Clock, Lightbulb, Layers, Wrench, Database, RotateCcw, Zap } from "lucide-react";
import { cn } from "@/lib/utils";
import { motion } from "framer-motion";

const architectureLayers = [
  { label: "User Goal", icon: Target, color: "text-primary bg-primary/10 border-primary/20" },
  { label: "Scheduler (Priority Queue)", icon: Clock, color: "text-cyan-600 bg-cyan-500/10 border-cyan-500/20" },
  { label: "Task Planner \u2192 DAG", icon: Lightbulb, color: "text-purple-600 bg-purple-500/10 border-purple-500/20" },
  { label: "State Machine (Lifecycle)", icon: RotateCcw, color: "text-indigo-600 bg-indigo-500/10 border-indigo-500/20" },
  { label: "Context Builder (7 Sources)", icon: Layers, color: "text-teal-600 bg-teal-500/10 border-teal-500/20" },
  { label: "Tool Sandbox (Abort + Timeout)", icon: Wrench, color: "text-orange-600 bg-orange-500/10 border-orange-500/20" },
  { label: "Memory Layer (Persistent)", icon: Database, color: "text-blue-600 bg-blue-500/10 border-blue-500/20" },
  { label: "Phoenix Gateway \u2192 Providers", icon: Zap, color: "text-amber-600 bg-amber-500/10 border-amber-500/20" },
];

export function ArchitectureDiagram() {
  return (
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
          {architectureLayers.map((layer, i, arr) => (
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
  );
}
