/**
 * GET /api/gateway/costs
 *
 * Returns cost tracking data — tokens and costs per model and provider.
 * v5: Usage analytics for cost-aware routing decisions.
 */

import { NextResponse } from "next/server";
import { getCostTracker } from "@/lib/providers";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const costs = getCostTracker();
    return NextResponse.json(costs);
  } catch (error) {
    console.error("[COSTS ROUTE ERROR]", error);
    return NextResponse.json(
      { error: "Failed to fetch costs" },
      { status: 500 }
    );
  }
}
