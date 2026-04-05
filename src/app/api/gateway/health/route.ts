/**
 * GET /api/gateway/health
 *
 * Local-only health check with auto-probing and persistent metrics.
 * v3: globalThis singleton for metrics, auto-probe on first access.
 */

import { NextResponse } from "next/server";
import {
  getProviders,
  AVAILABLE_MODELS,
  getGatewayStartTime,
  getRequestMetrics,
  getHealthCacheStats,
  ensureProvidersProbed,
} from "@/lib/providers";

export const dynamic = "force-dynamic";

export async function GET() {
  // Trigger background probing on first access
  ensureProvidersProbed();

  try {
    const providers = getProviders();
    const alive = providers.filter(
      (p) => p.circuitState !== "open"
    ).length;
    const metrics = getRequestMetrics();
    const cacheStats = getHealthCacheStats();

    return NextResponse.json({
      status: "healthy",
      provider: "phoenix-gateway",
      version: "3.2.0",
      uptime_seconds: Math.floor((Date.now() - getGatewayStartTime()) / 1000),
      providers: providers.map((p) => ({
        name: p.name,
        url: p.url,
        available: p.circuitState !== "open",
        latency_ms: Math.round(p.avgLatencyMs),
        circuit_state: p.circuitState,
        score: Math.round(p.score),
        models_available: Object.keys(AVAILABLE_MODELS).length,
      })),
      summary: {
        total_providers: providers.length,
        alive_providers: alive,
        total_models: Object.keys(AVAILABLE_MODELS).length,
      },
      metrics: {
        total_requests: metrics.totalRequests,
        success_rate: metrics.successRate,
        avg_latency_ms: metrics.avgLatencyMs,
        health_cache: {
          size: cacheStats.size,
          ttl_ms: cacheStats.ttlMs,
        },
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
