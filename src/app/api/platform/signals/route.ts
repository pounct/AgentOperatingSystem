/**
 * Phoenix Platform — Signal Stream API
 *
 * GET /api/platform/signals
 *   - Query params: limit, category, severity, since
 *   - Returns: { snapshot, events }
 *
 * GET /api/platform/signals/snapshot
 *   - Returns: SignalBusSnapshot (dedup state, top active signals)
 *
 * POST /api/platform/signals/clear
 *   - Clears all signals and buffer
 */

import { NextRequest, NextResponse } from "next/server";
import { getSignalBus } from "@/lib/signal-layer";

export async function GET(request: NextRequest) {
  try {
    const bus = getSignalBus();
    const { searchParams } = new URL(request.url);

    const limit = parseInt(searchParams.get("limit") ?? "50", 10);
    const category = searchParams.get("category") as string | null;
    const severity = searchParams.get("severity") as string | null;
    const since = searchParams.get("since")
      ? parseInt(searchParams.get("since")!, 10)
      : undefined;

    const events = bus.getRecentEvents({
      limit,
      category: category as "semantic" | "health" | "policy" | "recovery" | "execution" | "infrastructure" | "external" | undefined,
      severity: severity as "operational" | "warn" | "error" | "critical" | undefined,
      since,
    });

    const snapshot = bus.getSnapshot();

    return NextResponse.json({
      snapshot,
      events,
      meta: {
        requestedLimit: limit,
        returnedCount: events.length,
      },
    });
  } catch (err) {
    const errorStr = err instanceof Error ? err.message : String(err);
    return NextResponse.json(
      { error: { message: errorStr, code: "SIGNAL_BUS_ERROR" } },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const bus = getSignalBus();
    const body = await request.json();

    if (body.action === "clear") {
      bus.clear();
      return NextResponse.json({ ok: true, message: "Signal buffer cleared" });
    }

    if (body.action === "resolve" && body.source && body.rule) {
      const event = bus.resolve(body.source, body.rule, body.message);
      return NextResponse.json({ ok: true, event });
    }

    return NextResponse.json(
      { error: { message: "Unknown action. Use 'clear' or 'resolve'.", code: "INVALID_ACTION" } },
      { status: 400 }
    );
  } catch (err) {
    const errorStr = err instanceof Error ? err.message : String(err);
    return NextResponse.json(
      { error: { message: errorStr, code: "SIGNAL_BUS_ERROR" } },
      { status: 500 }
    );
  }
}
