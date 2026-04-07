"use client";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Brain } from "lucide-react";
import { StatusBadge } from "./StatusBadge";
import type { SessionListItem } from "./types";

interface SessionHistoryProps {
  sessions: SessionListItem[];
}

export function SessionHistory({ sessions }: SessionHistoryProps) {
  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base">Session History</CardTitle>
        <CardDescription>Recent agent executions</CardDescription>
      </CardHeader>
      <CardContent>
        {sessions.length === 0 ? (
          <div className="text-center py-8 text-muted-foreground">
            <Brain className="h-8 w-8 mx-auto mb-2 opacity-30" />
            <p className="text-sm">No sessions yet</p>
            <p className="text-xs mt-1">Execute a goal above to get started</p>
          </div>
        ) : (
          <div className="space-y-2 max-h-60 overflow-y-auto">
            {sessions.map((session) => (
              <div
                key={session.id}
                className="flex items-center justify-between p-2.5 rounded-lg border border-border/50 hover:bg-muted/30 transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <StatusBadge status={session.status} />
                  <div className="min-w-0">
                    <p className="text-sm font-medium truncate">{session.goal}</p>
                    <p className="text-[10px] text-muted-foreground">
                      {session.stepsCompleted}/{session.stepsTotal} steps · {(session.durationMs / 1000).toFixed(1)}s
                    </p>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
