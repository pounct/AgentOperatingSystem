/**
 * GET /api/gateway/health
 *
 * Local-only health check with auto-probing, persistent metrics,
 * recovery loop status, confidence scores, and traffic control.
 * v4.2: request queue stats, probe jitter, traffic control metrics.
 */

import { NextResponse } from "next/server";
import {
  getProviders,
  AVAILABLE_MODELS,
  getGatewayStartTime,
  getRequestMetrics,
  getHealthCacheStats,
  ensureProvidersProbed,
  startRecoveryLoop,
  getRecoveryState,
  getQueueStats,
} from "@/lib/providers";

export const dynamic = "force-dynamic";

export async function GET() {
  // Trigger background probing and recovery loop on first access
  ensureProvidersProbed();
  startRecoveryLoop();

  try {
    const providers = getProviders();
    const alive = providers.filter(
      (p) => p.circuitState !== "open"
    ).length;
    const metrics = getRequestMetrics();
    const cacheStats = getHealthCacheStats();
    const recovery = getRecoveryState();

    return NextResponse.json({
      status: "healthy",
      provider: "phoenix-gateway",
      version: "4.2.0",
      uptime_seconds: Math.floor((Date.now() - getGatewayStartTime()) / 1000),
      providers: providers.map((p) => ({
        name: p.name,
        url: p.url,
        available: p.circuitState !== "open",
        latency_ms: Math.round(p.avgLatencyMs),
        circuit_state: p.circuitState,
        score: Math.round(p.score),
        confidence: Math.round(p.confidence.score),
        tier: p.tier,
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
        recovery_loop: {
          active: recovery.active,
          interval_ms: recovery.intervalMs,
          last_run: recovery.lastRunAt,
          open_providers_recovered: recovery.providersRecovered,
          jitter_ms: recovery.jitterMs,
        },
        request_queue: getQueueStats(),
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
