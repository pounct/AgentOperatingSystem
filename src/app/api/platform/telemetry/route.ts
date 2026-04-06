/**
 * GET /api/platform/telemetry
 *
 * Telemetry data — events, traces, metrics.
 * Query params: type (event type filter), limit, since
 */

import { NextRequest, NextResponse } from "next/server";
import { ensurePlatformInitialized } from "@/lib/platform";
import { getEventBus, getTracer, getMetrics, getTraceStore } from "@/lib/telemetry";
import type { PlatformEventType } from "@/lib/platform/types";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  await ensurePlatformInitialized();

  try {
    const { searchParams } = request.nextUrl;
    const eventBus = getEventBus();
    const tracer = getTracer();
    const metrics = getMetrics();
    const traceStore = getTraceStore();

    // Parse query params
    const type = searchParams.get("type") as PlatformEventType | null;
    const limit = searchParams.get("limit");
    const since = searchParams.get("since");
    const section = searchParams.get("section") ?? "all";

    const response: Record<string, unknown> = {};

    if (section === "all" || section === "events") {
      response.events = eventBus.getHistory({
        type: type ?? undefined,
        since: since ? parseInt(since, 10) : undefined,
        limit: limit ? parseInt(limit, 10) : 50,
      });
      response.totalEvents = eventBus.getHistoryCount();
    }

    if (section === "all" || section === "traces") {
      const recentTraces = tracer.getRecentExecutions(limit ? parseInt(limit, 10) : 10);
      response.traces = recentTraces.map((t) => ({
        executionId: t.executionId,
        sessionId: t.sessionId,
        goal: t.goal,
        status: t.status,
        startTime: t.startTime,
        endTime: t.endTime,
        durationMs: t.durationMs,
        totalSpans: t.totalSpans,
        totalEvents: t.totalEvents,
      }));
      response.activeSpans = tracer.getActiveSpans().map((s) => ({
        id: s.id,
        name: s.name,
        type: s.type,
        executionId: s.executionId,
        startTime: s.startTime,
        parentId: s.parentId,
      }));
    }

    if (section === "all" || section === "metrics") {
      response.metrics = metrics.getAllMetrics();
      response.metricsCount = metrics.getMetricCount();
    }

    if (section === "all" || section === "store") {
      response.traceStore = traceStore.getStats();
    }

    return NextResponse.json(response);
  } catch (error) {
    console.error("[TELEMETRY API ERROR]", error);
    return NextResponse.json(
      { error: "Failed to fetch telemetry" },
      { status: 500 }
    );
  }
}
