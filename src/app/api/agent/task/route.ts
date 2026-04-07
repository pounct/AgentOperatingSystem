/**
 * POST /api/agent/task
 *
 * Create and execute an agent task (goal).
 * The agent will plan, execute steps via DAG, reflect, and return results.
 *
 * v7 Agent OS — supports priority scheduling and DAG execution
 */

import { NextRequest, NextResponse } from "next/server";
import { executeGoal, getAllSessions } from "@/lib/agent";
import { getScheduler } from "@/lib/agent";
import type { AgentTaskRequest } from "@/lib/agent";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const taskRequest: AgentTaskRequest = {
      goal: body.goal,
      session_id: body.session_id,
      strategy: body.strategy,
      model: body.model,
      tools: body.tools,
      max_steps: body.max_steps,
      context: body.context,
      priority: body.priority,
      scheduled_at: body.scheduled_at,
      sandbox_tools: body.sandbox_tools,
    };

    if (!taskRequest.goal || typeof taskRequest.goal !== "string") {
      return NextResponse.json(
        { error: { code: "BAD_REQUEST", message: "Goal is required and must be a string", request_id: `err_${Date.now()}` } },
        { status: 400 }
      );
    }

    if (taskRequest.goal.length > 2000) {
      return NextResponse.json(
        { error: { code: "BAD_REQUEST", message: "Goal must be under 2000 characters", request_id: `err_${Date.now()}` } },
        { status: 400 }
      );
    }

    // v7: If priority is specified and scheduled_at is set, use scheduler
    if (taskRequest.scheduled_at || (taskRequest.priority && taskRequest.priority > 10)) {
      const scheduler = getScheduler();
      if (scheduler) {
        const delay = taskRequest.scheduled_at
          ? Math.max(0, new Date(taskRequest.scheduled_at).getTime() - Date.now())
          : 0;

        const task = delay > 0
          ? scheduler.scheduleDelayed(taskRequest, delay, taskRequest.priority as 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15)
          : scheduler.schedule(taskRequest, taskRequest.priority as 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15);

        return NextResponse.json({
          status: "scheduled",
          task_id: task.id,
          priority: task.priority,
          execute_at: new Date(task.executeAt).toISOString(),
          queue_position: scheduler.getQueue().findIndex((t) => t.id === task.id) + 1,
        });
      }
    }

    const result = await executeGoal(taskRequest);

    return NextResponse.json({
      ...result,
      request_id: result.session_id,
    });
  } catch (err) {
    return NextResponse.json(
      { error: { code: "INTERNAL_ERROR", message: err instanceof Error ? err.message : "Internal error", request_id: `err_${Date.now()}` } },
      { status: 500 }
    );
  }
}

export async function GET() {
  try {
    const sessions = getAllSessions();
    return NextResponse.json({
      sessions,
      total: sessions.length,
    });
  } catch (err) {
    return NextResponse.json(
      { error: { code: "INTERNAL_ERROR", message: "Failed to list sessions" } },
      { status: 500 }
    );
  }
}
