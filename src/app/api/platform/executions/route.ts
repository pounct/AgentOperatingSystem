/**
 * GET /api/platform/executions
 *
 * List execution records with optional filters.
 * Query params: status, sessionId, limit, offset, since
 */

import { NextRequest, NextResponse } from "next/server";
import { ensurePlatformInitialized } from "@/lib/platform";
import { getExecutionEngine } from "@/lib/execution";
import type { ExecutionStatus } from "@/lib/platform/types";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  await ensurePlatformInitialized();

  try {
    const { searchParams } = request.nextUrl;
    const engine = getExecutionEngine();

    const filters: {
      status?: ExecutionStatus;
      sessionId?: string;
      limit?: number;
      offset?: number;
      since?: number;
    } = {};

    const status = searchParams.get("status");
    if (status) filters.status = status as ExecutionStatus;

    const sessionId = searchParams.get("sessionId");
    if (sessionId) filters.sessionId = sessionId;

    const limit = searchParams.get("limit");
    if (limit) filters.limit = parseInt(limit, 10);

    const offset = searchParams.get("offset");
    if (offset) filters.offset = parseInt(offset, 10);

    const since = searchParams.get("since");
    if (since) filters.since = parseInt(since, 10);

    const executions = engine.queryExecutions(filters);
    const stats = engine.getStats();

    return NextResponse.json({
      executions,
      pagination: {
        total: stats.totalExecutions,
        limit: filters.limit ?? 20,
        offset: filters.offset ?? 0,
        returned: executions.length,
      },
      stats,
    });
  } catch (error) {
    console.error("[EXECUTIONS API ERROR]", error);
    return NextResponse.json(
      { error: "Failed to fetch executions" },
      { status: 500 }
    );
  }
}
