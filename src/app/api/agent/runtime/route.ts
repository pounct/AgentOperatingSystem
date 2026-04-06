/**
 * GET /api/agent/runtime
 *
 * Full Agent OS runtime status including:
 *   - State machine states for all sessions
 *   - DAG execution stats
 *   - Memory persistence status
 *   - Tool sandbox status
 *   - Context builder metrics
 *
 * v7 Agent OS — Runtime introspection endpoint
 */

import { NextResponse } from "next/server";
import {
  getRuntimeStatus, getAgentStats, getAllSessions,
  getStateMachine, getAllTools, getToolRegistryStats,
  getMemoryStats,
} from "@/lib/agent";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const status = getRuntimeStatus();
    const stats = getAgentStats();
    const sessions = getAllSessions();
    const tools = getAllTools();
    const memoryStats = getMemoryStats();

    // Collect state machine snapshots for all active sessions
    const stateMachines = sessions.map((s) => {
      const sm = getStateMachine(s.id);
      if (!sm) return null;
      const snapshot = sm.getSnapshot();
      return {
        session_id: s.id,
        current_state: snapshot.currentState,
        time_in_state_ms: snapshot.timeInStateMs,
        total_transitions: snapshot.totalTransitions,
        is_terminal: snapshot.isTerminal,
        last_transitions: sm.getHistory(5).map((t) => ({
          from: t.from,
          to: t.to,
          reason: t.reason,
          duration_ms: t.durationInStateMs,
        })),
      };
    }).filter(Boolean);

    return NextResponse.json({
      version: status.version,
      architecture: status.architecture,
      timestamp: Date.now(),
      capabilities: status.capabilities,
      sessions: {
        active: sessions.length,
        max: status.sessions.maxSessions,
        by_status: {
          created: sessions.filter((s) => s.status === "created").length,
          planning: sessions.filter((s) => s.status === "planning").length,
          executing: sessions.filter((s) => s.status === "executing").length,
          reflecting: sessions.filter((s) => s.status === "reflecting").length,
          completed: sessions.filter((s) => s.status === "completed").length,
          failed: sessions.filter((s) => s.status === "failed").length,
          paused: sessions.filter((s) => s.status === "paused").length,
        },
      },
      stats: {
        totalSessions: stats.totalSessions,
        completedSessions: stats.completedSessions,
        failedSessions: stats.failedSessions,
        successRate: stats.totalSessions > 0
          ? `${((stats.completedSessions / stats.totalSessions) * 100).toFixed(1)}%`
          : "N/A",
        totalStepsExecuted: stats.totalStepsExecuted,
        totalReflections: stats.totalReflections,
        averageStepsPerSession: stats.averageStepsPerSession,
        averageReflectionScore: stats.averageReflectionScore,
        dagExecutions: stats.dagExecutions,
        parallelStepsExecuted: stats.parallelStepsExecuted,
        averageDAGDepth: stats.averageDAGDepth,
      },
      tools: {
        total: tools.length,
        byCategory: getToolRegistryStats().byCategory,
        sandboxed: tools.filter((t) => t.sandbox?.enabled).length,
      },
      memory: {
        totalEntries: memoryStats.totalCount,
        contextTokens: memoryStats.contextTokens,
        maxContextTokens: memoryStats.maxContextTokens,
        needsCompression: memoryStats.needsCompression,
        persistence: "persistence" in memoryStats ? memoryStats.persistence : { adapter: "hybrid" },
      },
      stateMachines,
      scheduler: status.scheduler,
    });
  } catch (err) {
    return NextResponse.json(
      { error: { code: "INTERNAL_ERROR", message: err instanceof Error ? err.message : "Internal error" } },
      { status: 500 }
    );
  }
}
