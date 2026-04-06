"use client";

import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { CheckCircle, XCircle, Clock, Loader2, Lightbulb } from "lucide-react";

export function StatusBadge({ status }: { status: string }) {
  return (
    <Badge
      variant="outline"
      className={cn(
        "text-[10px] shrink-0",
        status === "completed" && "bg-green-500/10 text-green-600 border-green-500/20",
        status === "executing" && "bg-primary/10 text-primary border-primary/20",
        status === "failed" && "bg-red-500/10 text-red-600 border-red-500/20",
        status === "paused" && "bg-yellow-500/10 text-yellow-600 border-yellow-500/20",
        status === "created" && "bg-blue-500/10 text-blue-600 border-blue-500/20",
      )}
    >
      {status}
    </Badge>
  );
}

export function StepStatusIcon({ status }: { status: string }) {
  switch (status) {
    case "completed":
      return <CheckCircle className="h-3.5 w-3.5 text-green-500 shrink-0" />;
    case "failed":
      return <XCircle className="h-3.5 w-3.5 text-red-500 shrink-0" />;
    case "running":
      return <Loader2 className="h-3.5 w-3.5 text-primary animate-spin shrink-0" />;
    case "reflecting":
      return <Lightbulb className="h-3.5 w-3.5 text-yellow-500 shrink-0" />;
    default:
      return <Clock className="h-3.5 w-3.5 text-muted-foreground shrink-0" />;
  }
}
