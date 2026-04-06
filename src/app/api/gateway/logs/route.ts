/**
 * GET /api/gateway/logs
 *
 * Returns recent structured log entries.
 * v5: Request-scoped logging with decision paths and latency.
 */

import { NextRequest, NextResponse } from "next/server";
import { getStructuredLog, clearStructuredLog } from "@/lib/providers";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const limit = parseInt(searchParams.get("limit") || "50", 10);
    const action = searchParams.get("action");

    // Clear logs
    if (action === "clear") {
      clearStructuredLog();
      return NextResponse.json({ status: "cleared" });
    }

    const logs = getStructuredLog(Math.min(limit, 200));
    return NextResponse.json({
      entries: logs,
      total: logs.length,
    });
  } catch (error) {
    console.error("[LOGS ROUTE ERROR]", error);
    return NextResponse.json(
      { error: "Failed to fetch logs" },
      { status: 500 }
    );
  }
}
