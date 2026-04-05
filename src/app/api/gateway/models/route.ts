/**
 * GET /api/gateway/models
 * Returns available model names and detailed model_info
 */

import { NextResponse } from "next/server";
import { AVAILABLE_MODELS } from "../lib/models";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const modelNames = Object.keys(AVAILABLE_MODELS);

    return NextResponse.json({
      models: {
        "ollama-free": modelNames,
      },
      model_info: AVAILABLE_MODELS,
      fallback_order: ["ollama-free"],
      total: modelNames.length,
    });
  } catch (error) {
    return NextResponse.json(
      { error: "Failed to fetch models" },
      { status: 500 }
    );
  }
}
