/**
 * GET /api/gateway/providers/status
 *
 * Returns provider health, dynamic scoring, fallback chain, and cache status.
 * v3: auto-probe, globalThis singleton, dynamic scoring formula.
 */

import { NextResponse } from "next/server";
import {
  getProviders,
  AVAILABLE_MODELS,
  findBestProvider,
  getHealthCacheStats,
  getRequestMetrics,
  ensureProvidersProbed,
} from "@/lib/providers";

export const dynamic = "force-dynamic";

export async function GET() {
  // Trigger background probing
  ensureProvidersProbed();

  try {
    const providers = getProviders();
    const best = findBestProvider();
    const cacheStats = getHealthCacheStats();
    const metrics = getRequestMetrics();

    return NextResponse.json({
      providers: providers.map((p) => ({
        name: p.name,
        description: `Free Ollama endpoint (${p.url})`,
        models_count: Object.keys(AVAILABLE_MODELS).length,
        available: p.circuitState !== "open",
        latency: Math.round(p.avgLatencyMs),
        score: Math.round(p.score),
        score_breakdown: {
          success_rate: p.successCount + p.failureCount > 0
            ? ((p.successCount / (p.successCount + p.failureCount)) * 100).toFixed(1)
            : "100.0",
          failures: p.failureCount,
        },
        circuit_state: p.circuitState,
        timeout_ms: p.timeoutMs || 60000,
        health_cached: cacheStats.entries.some((e) => e.providerId === p.id),
      })),
      active_provider: best?.name || null,
      fallback_chain: providers
        .filter((p) => p.circuitState !== "open")
        .sort((a, b) => b.score - a.score)
        .map((p) => p.name),
      total_models: Object.keys(AVAILABLE_MODELS).length,
      health_cache: {
        size: cacheStats.size,
        ttl_ms: cacheStats.ttlMs,
        entries: cacheStats.entries.map((e) => ({
          provider: e.providerId,
          alive: e.alive,
          age_ms: e.ageMs,
          stale: e.stale,
        })),
      },
      metrics: {
        total_requests: metrics.totalRequests,
        success_rate: metrics.successRate,
        avg_latency_ms: metrics.avgLatencyMs,
      },
    });
  } catch (error) {
    console.error("[PROVIDERS ROUTE ERROR]", error);
    return NextResponse.json(
      { error: "Failed to fetch provider status" },
      { status: 500 }
    );
  }
}
