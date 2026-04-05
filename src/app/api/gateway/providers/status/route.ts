/**
 * GET /api/gateway/providers/status
 *
 * Returns provider health, scoring, and fallback chain.
 * Uses provider adapter layer for all state.
 */

import { NextResponse } from "next/server";
import {
  providerEndpoints,
  AVAILABLE_MODELS,
  findBestProvider,
} from "@/lib/providers";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const best = findBestProvider();

    return NextResponse.json({
      providers: providerEndpoints.map((p) => ({
        name: p.name,
        description: `Free Ollama endpoint (${p.url})`,
        models_count: Object.keys(AVAILABLE_MODELS).length,
        available: p.circuitState !== "open",
        latency: Math.round(p.avgLatencyMs),
        score: Math.round(p.score),
        circuit_state: p.circuitState,
      })),
      active_provider: best?.name || null,
      fallback_chain: providerEndpoints
        .sort((a, b) => b.score - a.score)
        .map((p) => p.name),
      total_models: Object.keys(AVAILABLE_MODELS).length,
    });
  } catch (error) {
    console.error("[PROVIDERS ROUTE ERROR]", error);
    return NextResponse.json(
      { error: "Failed to fetch provider status" },
      { status: 500 }
    );
  }
}
