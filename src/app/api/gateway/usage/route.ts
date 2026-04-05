/**
 * GET /api/gateway/usage
 * Free tier — unlimited usage
 */

import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return NextResponse.json({
      user: "free_tier",
      budget_limit: 0,
      current_spend: 0,
      remaining_budget: Infinity,
      usage_by_model: {},
      tier: "free",
      rate_limit: "none",
    });
  } catch (error) {
    return NextResponse.json(
      { error: "Failed to fetch usage" },
      { status: 500 }
    );
  }
}
