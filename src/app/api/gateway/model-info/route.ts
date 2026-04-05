/**
 * GET /api/gateway/model-info
 *
 * Returns detailed info for all available models.
 * Uses provider adapter for model registry.
 */

import { NextResponse } from "next/server";
import { AVAILABLE_MODELS } from "@/lib/providers";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const modelList = Object.entries(AVAILABLE_MODELS).map(([id, info]) => ({
      ...info,
      name: id,
      provider: "OllamaFreeAPI",
      pricing: { input: 0, output: 0 },
    }));

    return NextResponse.json(modelList);
  } catch (error) {
    console.error("[MODEL-INFO ROUTE ERROR]", error);
    return NextResponse.json(
      { error: "Failed to fetch model info" },
      { status: 500 }
    );
  }
}
