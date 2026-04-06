/**
 * GET    /api/agent/sessions         — List all sessions
 * GET    /api/agent/sessions/[id]    — Get specific session
 * DELETE /api/agent/sessions/[id]    — Delete session
 * DELETE /api/agent/sessions         — Clear all sessions
 *
 * v6 Agent Runtime
 */

import { NextRequest, NextResponse } from "next/server";
import {
  getSession, getAllSessions, deleteSession, clearAllSessions,
  getRuntimeStatus,
} from "@/lib/agent";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const sessionId = searchParams.get("id");
    const statusView = searchParams.get("view");

    // Runtime status
    if (statusView === "status") {
      return NextResponse.json(getRuntimeStatus());
    }

    // Specific session
    if (sessionId) {
      const session = getSession(sessionId);
      if (!session) {
        return NextResponse.json(
          { error: { code: "NOT_FOUND", message: `Session "${sessionId}" not found` } },
          { status: 404 }
        );
      }
      return NextResponse.json(session);
    }

    // All sessions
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

export async function DELETE(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const sessionId = searchParams.get("id");

    if (sessionId) {
      const deleted = deleteSession(sessionId);
      if (!deleted) {
        return NextResponse.json(
          { error: { code: "NOT_FOUND", message: `Session "${sessionId}" not found` } },
          { status: 404 }
        );
      }
      return NextResponse.json({ status: "deleted", session_id: sessionId });
    }

    // Clear all
    const count = clearAllSessions();
    return NextResponse.json({ status: "cleared", deleted_count: count });
  } catch (err) {
    return NextResponse.json(
      { error: { code: "INTERNAL_ERROR", message: "Failed to delete session(s)" } },
      { status: 500 }
    );
  }
}
