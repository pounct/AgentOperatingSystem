/**
 * Phoenix Signal Layer — Health Validator
 *
 * Semantic validation for gateway health responses.
 * Replaces raw console.error with structured signals.
 *
 * Taxonomy:
 *   OPERATIONAL — expected states (all providers down, single provider down)
 *   WARN        — anomalies (high latency, near-threshold)
 *   ERROR       — unexpected (corrupted data, inconsistent state)
 *
 * All validation output goes through the Signal Bus,
 * which handles deduplication, TTL, and escalation.
 *
 * v1.0
 */

import type { HealthResponse, ProviderHealthDTO } from "@/lib/phoenix-api";
import { emitSignal } from "./signal-bus";

// ─── Validation Result ─────────────────────────────────────────

export interface HealthValidationWarning {
  source: string;
  rule: string;
  message: string;
  severity: "operational" | "warn" | "error";
  context?: Record<string, unknown>;
}

// ─── Health Score Computation ──────────────────────────────────

/**
 * Compute a 0-100 system health score from the health response.
 *
 * Score factors:
 *  - Provider availability ratio (0-60 points)
 *  - Average latency penalty (0-20 points)
 *  - Circuit breaker state (0-20 points)
 */
export function computeHealthScore(health: HealthResponse): number {
  const providers = health.providers ?? [];
  const total = providers.length;
  if (total === 0) return 0;

  const alive = providers.filter(p => p.available).length;

  // Factor 1: Provider availability (0-60)
  const availabilityRatio = alive / total;
  const availabilityScore = availabilityRatio * 60;

  // Factor 2: Latency penalty (0-20, deducted)
  const availableProviders = providers.filter(p => p.available && p.latency_ms);
  let latencyPenalty = 0;
  if (availableProviders.length > 0) {
    const avgLatency = availableProviders.reduce((sum, p) => sum + (p.latency_ms ?? 0), 0) / availableProviders.length;
    if (avgLatency > 5000) latencyPenalty = 20;
    else if (avgLatency > 2000) latencyPenalty = 15;
    else if (avgLatency > 1000) latencyPenalty = 10;
    else if (avgLatency > 500) latencyPenalty = 5;
  }
  const latencyScore = Math.max(0, 20 - latencyPenalty);

  // Factor 3: Circuit breaker state (0-20, deducted)
  const openCircuits = providers.filter(p => p.circuit_state === "open").length;
  const halfOpenCircuits = providers.filter(p => p.circuit_state === "half_open").length;
  const circuitPenalty = openCircuits * 10 + halfOpenCircuits * 5;
  const circuitScore = Math.max(0, 20 - circuitPenalty);

  return Math.round(availabilityScore + latencyScore + circuitScore);
}

// ─── Semantic Validation ───────────────────────────────────────

/**
 * Validate a health response semantically.
 *
 * Checks for expected degradation states vs actual errors.
 * All findings are emitted as structured signals through the Signal Bus.
 *
 * @returns Array of validation warnings (also emitted via signal bus)
 */
export function validateHealthSemantic(
  health: HealthResponse
): HealthValidationWarning[] {
  const warnings: HealthValidationWarning[] = [];
  const providers = health.providers ?? [];
  const total = providers.length;
  const alive = providers.filter(p => p.available).length;
  const healthScore = computeHealthScore(health);

  // ── Rule: all_providers_dead ──────────────────────────────────
  if (total > 0 && alive === 0) {
    const w: HealthValidationWarning = {
      source: "HealthResponse",
      rule: "all_providers_dead",
      message: `${total} provider(s) registered, 0 available — full outage`,
      severity: "operational",
      context: { totalProviders: total, healthScore },
    };
    warnings.push(w);
    emitSignal(w.source, w.rule, w.message, {
      severity: w.severity,
      category: "health",
      healthScore,
      context: w.context,
    });
  }

  // ── Rule: single_provider_down ────────────────────────────────
  else if (total > 1 && alive < total) {
    const deadProviders = providers.filter(p => !p.available);
    const w: HealthValidationWarning = {
      source: "HealthResponse",
      rule: "single_provider_down",
      message: `${deadProviders.length}/${total} provider(s) unavailable: ${deadProviders.map(p => p.name).join(", ")}`,
      severity: "operational",
      context: {
        deadProviders: deadProviders.map(p => p.name),
        aliveProviders: alive,
        totalProviders: total,
        healthScore,
      },
    };
    warnings.push(w);
    emitSignal(w.source, w.rule, w.message, {
      severity: w.severity,
      category: "health",
      healthScore,
      context: w.context,
    });
  }

  // ── Rule: resolution — all providers recovered ────────────────
  if (total > 0 && alive === total) {
    emitSignal("HealthResponse", "all_providers_dead", undefined as unknown as string, {
      isResolution: true,
      severity: "operational",
      category: "health",
      healthScore,
      context: { totalProviders: total },
    });
    emitSignal("HealthResponse", "single_provider_down", undefined as unknown as string, {
      isResolution: true,
      severity: "operational",
      category: "health",
      healthScore,
    });
  }

  // ── Rule: no_providers_registered ─────────────────────────────
  if (total === 0) {
    const w: HealthValidationWarning = {
      source: "HealthResponse",
      rule: "no_providers_registered",
      message: "No providers registered in the gateway",
      severity: "warn",
      context: { healthScore },
    };
    warnings.push(w);
    emitSignal(w.source, w.rule, w.message, {
      severity: w.severity,
      category: "health",
      healthScore,
    });
  }

  // ── Rule: high_latency ────────────────────────────────────────
  const highLatencyProviders = providers.filter(
    p => p.available && p.latency_ms && p.latency_ms > 2000
  );
  if (highLatencyProviders.length > 0) {
    const maxLatency = Math.max(...highLatencyProviders.map(p => p.latency_ms ?? 0));
    const w: HealthValidationWarning = {
      source: "Performance",
      rule: "high_latency",
      message: `${highLatencyProviders.length} provider(s) with latency > 2s (max: ${maxLatency}ms)`,
      severity: "operational",
      context: {
        providers: highLatencyProviders.map(p => ({ name: p.name, latency_ms: p.latency_ms })),
        maxLatency,
        healthScore,
      },
    };
    warnings.push(w);
    emitSignal(w.source, w.rule, w.message, {
      severity: w.severity,
      category: "semantic",
      healthScore,
      context: w.context,
    });
  }

  // ── Rule: circuit_breakers_open ───────────────────────────────
  const openCircuits = providers.filter(p => p.circuit_state === "open");
  if (openCircuits.length > 0) {
    const w: HealthValidationWarning = {
      source: "CircuitBreaker",
      rule: "circuits_open",
      message: `${openCircuits.length} circuit breaker(s) open: ${openCircuits.map(p => p.name).join(", ")}`,
      severity: alive === 0 ? "operational" : "warn",
      context: {
        openCircuits: openCircuits.map(p => p.name),
        healthScore,
      },
    };
    warnings.push(w);
    emitSignal(w.source, w.rule, w.message, {
      severity: w.severity,
      category: "recovery",
      healthScore,
      context: w.context,
    });
  } else if (openCircuits.length === 0 && alive > 0) {
    // Resolution
    emitSignal("CircuitBreaker", "circuits_open", undefined as unknown as string, {
      isResolution: true,
      category: "recovery",
      healthScore,
    });
  }

  return warnings;
}

/**
 * Convenience: validate health and return computed score.
 * Use this from API routes / normalizers.
 */
export function validateHealthAndGetScore(health: HealthResponse): {
  score: number;
  warnings: HealthValidationWarning[];
} {
  const score = computeHealthScore(health);
  const warnings = validateHealthSemantic(health);
  return { score, warnings };
}
