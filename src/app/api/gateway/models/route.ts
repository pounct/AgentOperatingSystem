/**
 * GET /api/gateway/models
 *
 * Returns models in Phoenix-native format:
 * { models: { providerId: [modelNames] }, model_info: {...}, total: N }
 *
 * Also supports OpenAI-compatible format via ?format=openai query param.
 */

import { NextRequest, NextResponse } from "next/server";
import {
  AVAILABLE_MODELS,
  getModelsByProvider,
  getOpenAIModelsResponse,
} from "@/lib/providers";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const format = searchParams.get("format");

    // OpenAI-compatible format: /api/gateway/models?format=openai
    if (format === "openai") {
      return NextResponse.json(getOpenAIModelsResponse());
    }

    // Phoenix-native format (default)
    const modelsByProvider = getModelsByProvider();
    const modelNames = Object.keys(AVAILABLE_MODELS);
    const providerIds = Object.keys(modelsByProvider);

    return NextResponse.json({
      models: modelsByProvider,
      model_info: AVAILABLE_MODELS,
      fallback_order: providerIds,
      total: modelNames.length,
    });
  } catch (error) {
    console.error("[MODELS ROUTE ERROR]", error);
    return NextResponse.json(
      { error: "Failed to fetch models" },
      { status: 500 }
    );
  }
}
