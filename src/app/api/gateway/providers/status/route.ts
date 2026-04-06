/**
 * GET /api/gateway/providers/status
 *
 * Returns provider health, dynamic scoring, confidence scores,
 * tier information, fallback chain, cache/recovery status, queue metrics, and costs.
 * v5: structured logging, cost tracking, traffic control.
 */

import { NextResponse } from "next/server";
import {
  getProviders,
  AVAILABLE_MODELS,
  findBestProvider,
  getHealthCacheStats,
  getRequestMetrics,
  ensureProvidersProbed,
  startRecoveryLoop,
  getRecoveryState,
  getQueueStats,
  getCostTracker,
} from "@/lib/providers";

export const dynamic = "force-dynamic";

export async function GET() {
  ensureProvidersProbed();
  startRecoveryLoop();

  try {
    const providers = getProviders();
    const best = findBestProvider();
    const cacheStats = getHealthCacheStats();
    const metrics = getRequestMetrics();
    const recovery = getRecoveryState();
    const costs = getCostTracker();

    return NextResponse.json({
      providers: providers.map((p) => ({
        name: p.name,
        description: `${p.tier.toUpperCase()} tier — ${p.url}`,
        models_count: Object.keys(AVAILABLE_MODELS).length,
        available: p.circuitState !== "open",
        latency: Math.round(p.avgLatencyMs),
        score: Math.round(p.score),
        confidence: {
          score: Math.round(p.confidence.score),
          recent_success_rate: (p.confidence.recentSuccessRate * 100).toFixed(1),
          global_success_rate: (p.confidence.globalSuccessRate * 100).toFixed(1),
          latency_stability: (p.confidence.latencyStability * 100).toFixed(1),
          uptime: (p.confidence.uptime * 100).toFixed(1),
        },
        circuit_state: p.circuitState,
        circuit_history: {
          open_count: p.circuitHistory.openCount,
          recovery_count: p.circuitHistory.recoveryCount,
          total_open_time_ms: p.circuitHistory.totalOpenTimeMs,
        },
        tier: p.tier,
        timeout_ms: p.timeoutMs || 60000,
        health_cached: cacheStats.entries.some((e) => e.providerId === p.id),
        is_last_resort: p.isLastResort || false,
      })),
      active_provider: best?.name || null,
      fallback_chain: providers
        .filter((p) => p.circuitState !== "open" || p.isLastResort)
        .sort((a, b) => b.score - a.score)
        .map((p) => p.name),
      total_models: Object.keys(AVAILABLE_MODELS).length,
      health_cache: {
        size: cacheStats.size,
        ttl_ms: cacheStats.ttlMs,
        entries: cacheStats.entries.map((e) => ({
          provider: e.providerId,
          alive: e.alive,
          latency_ms: e.latencyMs,
          age_ms: e.ageMs,
          stale: e.stale,
        })),
      },
      recovery: {
        active: recovery.active,
        interval_ms: recovery.intervalMs,
        last_run: recovery.lastRunAt,
        providers_recovered: recovery.providersRecovered,
        total_attempts: recovery.totalAttempts,
        jitter_ms: recovery.jitterMs,
      },
      request_queue: getQueueStats(),
      cost_tracking: {
        total_input_tokens: costs.totalInputTokens,
        total_output_tokens: costs.totalOutputTokens,
        total_cost: costs.totalCost,
        by_model: costs.byModel,
        by_provider: costs.byProvider,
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
