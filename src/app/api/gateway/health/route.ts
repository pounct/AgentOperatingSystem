/**
 * GET /api/gateway/health
 *
 * Local-only health check — no external calls.
 * Returns in-memory state from provider adapter.
 */

import { NextResponse } from "next/server";
import {
  providerEndpoints,
  AVAILABLE_MODELS,
  gatewayStartTime,
} from "@/lib/providers";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const alive = providerEndpoints.filter(
      (p) => p.circuitState !== "open"
    ).length;

    return NextResponse.json({
      status: "healthy",
      provider: "phoenix-gateway",
      version: "3.0.0",
      uptime_seconds: Math.floor((Date.now() - gatewayStartTime) / 1000),
      providers: providerEndpoints.map((p) => ({
        name: p.name,
        url: p.url,
        available: p.circuitState !== "open",
        latency_ms: Math.round(p.avgLatencyMs),
        circuit_state: p.circuitState,
        score: Math.round(p.score),
        models_available: Object.keys(AVAILABLE_MODELS).length,
      })),
      summary: {
        total_providers: providerEndpoints.length,
        alive_providers: alive,
        total_models: Object.keys(AVAILABLE_MODELS).length,
      },
    });
  } catch (error) {
    console.error("[HEALTH ROUTE ERROR]", error);
    return NextResponse.json(
      { error: "Health check failed" },
      { status: 500 }
    );
  }
}
