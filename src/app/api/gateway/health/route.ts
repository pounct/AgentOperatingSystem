/**
 * GET /api/gateway/health
 *
 * Local-only health check with cached provider probing.
 * Returns in-memory state from provider adapter + request metrics.
 */

import { NextResponse } from "next/server";
import {
  providerEndpoints,
  AVAILABLE_MODELS,
  gatewayStartTime,
  getRequestMetrics,
  getHealthCacheStats,
} from "@/lib/providers";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const alive = providerEndpoints.filter(
      (p) => p.circuitState !== "open"
    ).length;

    const metrics = getRequestMetrics();
    const cacheStats = getHealthCacheStats();

    return NextResponse.json({
      status: "healthy",
      provider: "phoenix-gateway",
      version: "3.1.0",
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
