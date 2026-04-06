/**
 * GET    /api/agent/scheduler           — Get scheduler status and queue
 * POST   /api/agent/scheduler/pause     — Pause the scheduler
 * POST   /api/agent/scheduler/resume    — Resume the scheduler
 * DELETE /api/agent/scheduler/:taskId   — Cancel a scheduled task
 *
 * v7 Agent OS — Scheduler API
 */

import { NextRequest, NextResponse } from "next/server";
import { getScheduler, initScheduler } from "@/lib/agent";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const scheduler = getScheduler();
    if (!scheduler) {
      // Initialize if not running
      const s = initScheduler();
      s.start();
      return NextResponse.json({
        status: "initialized",
        scheduler: s.getStats(),
      });
    }

    return NextResponse.json({
      status: scheduler.isPaused() ? "paused" : "running",
      scheduler: scheduler.getStats(),
      queue: scheduler.getQueue().map((t) => ({
        id: t.id,
        goal: t.goal.slice(0, 100),
        priority: t.priority,
        status: t.status,
        execute_at: new Date(t.executeAt).toISOString(),
        retry_count: t.retryCount,
      })),
      active_tasks: scheduler.getActiveTasks().map((t) => ({
        id: t.id,
        goal: t.goal.slice(0, 100),
        priority: t.priority,
        started_at: t.startedAt ? new Date(t.startedAt).toISOString() : null,
      })),
    });
  } catch (err) {
    return NextResponse.json(
      { error: { code: "INTERNAL_ERROR", message: err instanceof Error ? err.message : "Internal error" } },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const scheduler = getScheduler();

    if (!scheduler) {
      return NextResponse.json(
        { error: { code: "NOT_INITIALIZED", message: "Scheduler not initialized" } },
        { status: 503 }
      );
    }

    if (body.action === "pause") {
      scheduler.pause();
      return NextResponse.json({ status: "paused" });
    }

    if (body.action === "resume") {
      scheduler.resume();
      return NextResponse.json({ status: "resumed" });
    }

    if (body.action === "config") {
      scheduler.updateConfig(body.config || {});
      return NextResponse.json({ status: "config_updated" });
    }

    return NextResponse.json(
      { error: { code: "BAD_REQUEST", message: "Action must be 'pause', 'resume', or 'config'" } },
      { status: 400 }
    );
  } catch (err) {
    return NextResponse.json(
      { error: { code: "INTERNAL_ERROR", message: err instanceof Error ? err.message : "Internal error" } },
      { status: 500 }
    );
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const taskId = searchParams.get("id");

    if (!taskId) {
      return NextResponse.json(
        { error: { code: "BAD_REQUEST", message: "Task ID is required" } },
        { status: 400 }
      );
    }

    const scheduler = getScheduler();
    if (!scheduler) {
      return NextResponse.json(
        { error: { code: "NOT_INITIALIZED", message: "Scheduler not initialized" } },
        { status: 503 }
      );
    }

    const cancelled = scheduler.cancel(taskId);
    if (!cancelled) {
      return NextResponse.json(
        { error: { code: "NOT_FOUND", message: `Task "${taskId}" not found` } },
        { status: 404 }
      );
    }

    return NextResponse.json({ status: "cancelled", task_id: taskId });
  } catch (err) {
    return NextResponse.json(
      { error: { code: "INTERNAL_ERROR", message: err instanceof Error ? err.message : "Internal error" } },
      { status: 500 }
    );
  }
}
