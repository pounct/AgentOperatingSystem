/**
 * POST /api/agent/task
 *
 * Create and execute an agent task (goal).
 * The agent will plan, execute steps, reflect, and return results.
 *
 * v6 Agent Runtime
 */

import { NextRequest, NextResponse } from "next/server";
import { executeGoal, getAllSessions } from "@/lib/agent";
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
