/**
 * GET /api/gateway/models
 *
 * Returns models in OpenAI-compatible format (standard for AI gateways):
 * { object: "list", data: [{ id, object, owned_by, permission }] }
 *
 * Also supports Phoenix-native format via ?format=phoenix query param.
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

    // Phoenix-native format: /api/gateway/models?format=phoenix
    if (format === "phoenix") {
      const modelsByProvider = getModelsByProvider();
      const modelNames = Object.keys(AVAILABLE_MODELS);
      const providerIds = Object.keys(modelsByProvider);

      return NextResponse.json({
        models: modelsByProvider,
        model_info: AVAILABLE_MODELS,
        fallback_order: providerIds,
        total: modelNames.length,
      });
    }

    // OpenAI-compatible format (default) — standard for AI gateways
    return NextResponse.json(getOpenAIModelsResponse());
  } catch (error) {
    console.error("[MODELS ROUTE ERROR]", error);
    return NextResponse.json(
      { error: "Failed to fetch models" },
      { status: 500 }
    );
  }
}
