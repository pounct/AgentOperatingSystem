/* eslint-disable @typescript-eslint/no-require-imports */
/**
 * GET /api/gateway/health
 *
 * Local-only health check with auto-probing, persistent metrics,
 * recovery loop status, confidence scores, traffic control, and cost tracking.
 * v7: Agent OS status, DAG stats, scheduler info, state machine overview.
 * v8: Platform kernel, execution engine, telemetry integration.
 * v8.5: Runtime Safety Layer (budget, admission, monitor, watchdog, pressure, journal).
 * v8.6: Circuit Breaker (restart storm prevention), Chaos API.
 * v8.7: Restart Rate Limiter, Failure Classifier.
 * v8.8: Runtime State Snapshotter (crash recovery).
 * v8.9: Dependency Failure Graph (loop dependency awareness).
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
  getCostTracker,
} from "@/lib/providers";
import {
  getRuntimeStatus, getAgentStats, getAllTools,
  getMemoryStats,
} from "@/lib/agent";
import { getScheduler } from "@/lib/agent";
import { getSupervisorStatus } from "@/lib/runtime-supervisor";
import { getKernel } from "@/lib/kernel";
import { getTelemetryStatus } from "@/lib/telemetry";
import {
  getExecutionEngine, getExecutionGC, DEFAULT_EXECUTION_POLICY,
  getExecutionBudget, getAdmissionGate, getExecutionMonitor,
  getRuntimeWatchdog, getSchedulerPressure, getExecutionJournal,
  getCircuitBreaker, initCircuitBreaker,
} from "@/lib/execution";

export const dynamic = "force-dynamic";

export async function GET() {
  // Trigger background probing and recovery loop on first access
  ensureProvidersProbed();
  startRecoveryLoop();

  // Initialize v8.5 platform (idempotent)
  const { ensurePlatformInitialized } = await import("@/lib/platform");
  await ensurePlatformInitialized();

  try {
    const providers = getProviders();
    const alive = providers.filter(
      (p) => p.circuitState !== "open"
    ).length;
    const metrics = getRequestMetrics();
    const cacheStats = getHealthCacheStats();
    const recovery = getRecoveryState();
    const costs = getCostTracker();
    const runtimeStatus = getRuntimeStatus();
    const agentStats = getAgentStats();
    const tools = getAllTools();
    const scheduler = getScheduler();
    const memoryStats = getMemoryStats();
    const supervisor = getSupervisorStatus();

    return NextResponse.json({
      status: "healthy",
      provider: "phoenix-agent-platform",
      version: "8.9.0",
      architecture: "Agent Execution Platform",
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
        total_tools: tools.length,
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
        cost_tracking: {
          total_input_tokens: costs.totalInputTokens,
          total_output_tokens: costs.totalOutputTokens,
          total_cost: costs.totalCost,
          models_tracked: Object.keys(costs.byModel).length,
          providers_tracked: Object.keys(costs.byProvider).length,
        },
      },
      agent_os: {
        version: runtimeStatus.version,
        architecture: runtimeStatus.architecture,
        capabilities: runtimeStatus.capabilities,
        sessions: runtimeStatus.sessions,
        stats: {
          totalSessions: agentStats.totalSessions,
          completedSessions: agentStats.completedSessions,
          failedSessions: agentStats.failedSessions,
          totalStepsExecuted: agentStats.totalStepsExecuted,
          totalReflections: agentStats.totalReflections,
          dagExecutions: agentStats.dagExecutions,
          parallelStepsExecuted: agentStats.parallelStepsExecuted,
          averageDAGDepth: agentStats.averageDAGDepth,
        },
        memory: {
          totalEntries: memoryStats.totalCount,
          contextTokens: memoryStats.contextTokens,
          needsCompression: memoryStats.needsCompression,
          persistence: "persistence" in memoryStats ? memoryStats.persistence : { adapter: "hybrid" },
        },
        scheduler: scheduler ? scheduler.getStats() : null,
      },
      supervisor: {
        pid: supervisor.pid,
        uptime_seconds: supervisor.uptimeSeconds,
        initialized: supervisor.initialized,
        recent_crashes: supervisor.recentCrashes,
        loops: supervisor.loops.map((l) => ({
          name: l.name,
          running: l.running,
          priority: l.priority,
          base_interval_ms: l.baseIntervalMs,
          current_interval_ms: l.currentIntervalMs,
          total_runs: l.totalRuns,
          total_errors: l.totalErrors,
          consecutive_errors: l.consecutiveErrors,
          backoff_active: l.backoffActive,
          jitter_percent: l.jitterPercent,
        })),
      },
      platform: {
        kernel_state: getKernel().getKernelState(),
        services_running: getKernel().getStatus().runningCount,
        services_total: getKernel().getStatus().serviceCount,
        services: getKernel().getStatus().services.map((s) => ({
          name: s.name,
          state: s.state,
          health: s.health?.status ?? "unknown",
        })),
        execution: (() => {
          const engineStatus = getExecutionEngine().getStatus();
          const stats = engineStatus.stats;
          const gc = getExecutionGC()?.getStats();
          const monitor = getExecutionMonitor()?.getStats();
          const budget = getExecutionBudget();
          const journal = getExecutionJournal()?.getStats();
          return {
            total_executions: stats.totalExecutions,
            running_executions: stats.runningExecutions,
            completed_executions: stats.completedExecutions,
            failed_executions: stats.failedExecutions,
            store_size: engineStatus.storeSize,
            policies: DEFAULT_EXECUTION_POLICY,
            gc: gc ? {
              total_sweeps: gc.totalSweeps,
              total_removed: gc.totalRemoved,
              total_compacted: gc.totalCompacted,
              last_sweep_at: gc.lastSweepAt,
              emergency_threshold: gc.policy.emergencyThreshold,
              full_retention_ms: gc.policy.fullRetentionMs,
              summary_retention_ms: gc.policy.summaryRetentionMs,
            } : null,
            monitor: monitor ? {
              active: true,
              total_checks: monitor.totalChecks,
              total_stuck: monitor.totalStuck,
              total_cancelled: monitor.totalCancelled,
              monitored_count: monitor.monitoredCount,
              stuck_count: monitor.stuckCount,
              heartbeat_timeout_ms: monitor.config.heartbeatTimeoutMs,
            } : null,
            budget: budget ? {
              active: true,
              active_budgets: budget.getActiveBudgets().length,
            } : null,
            journal: journal ? {
              active: true,
              total_entries: journal.totalEntries,
              execution_count: journal.executionCount,
              total_evicted: journal.totalEvicted,
            } : null,
          };
        })(),
        safety_layer: (() => {
          const watchdog = getRuntimeWatchdog()?.getStats();
          const admission = getAdmissionGate()?.getStats();
          const pressure = getSchedulerPressure()?.getStats();
          const breaker = getCircuitBreaker() ?? initCircuitBreaker();
          const circuitStats = breaker.getStats();
          return {
            circuit_breaker: {
              active: true,
              monitored: circuitStats.monitoredCount,
              open: circuitStats.openCount,
              half_open: circuitStats.halfOpenCount,
              closed: circuitStats.closedCount,
              loops: circuitStats.loops.map((l) => ({
                name: l.loopName,
                state: l.state,
                failure_count: l.currentFailureCount,
                remaining_cooldown_ms: l.remainingCooldownMs,
                total_opens: l.totalOpenCount,
                total_closes: l.totalCloseCount,
              })),
            },
            watchdog: watchdog ? {
              active: watchdog.selfRunning,
              total_checks: watchdog.totalChecks,
              total_stale_detected: watchdog.totalStaleDetected,
              total_restarts: watchdog.totalRestarts,
              monitored_count: watchdog.monitoredCount,
              stale_count: watchdog.staleCount,
            } : null,
            admission: admission ? {
              active: true,
              total_checks: admission.totalChecks,
              decisions: admission.decisions,
              current_pressure: admission.pressureLevel,
              watermarks: admission.watermarks,
            } : null,
            pressure: pressure ? {
              active: true,
              current_level: pressure.currentLevel,
              total_assessments: pressure.totalAssessments,
              level_counts: pressure.levelCounts,
            } : null,
            rate_limiter: (() => {
              try {
                const { getRestartRateLimiter } = require("@/lib/execution/restartRateLimiter");
                return getRestartRateLimiter()?.getStats() ?? null;
              } catch { return null; }
            })(),
            failure_classifier: (() => {
              try {
                const { getFailureClassifier } = require("@/lib/execution/failureClassifier");
                const stats = getFailureClassifier()?.getStats();
                return stats ? {
                  totalClassified: stats.totalClassified,
                  byCategory: stats.byCategory,
                } : null;
              } catch { return null; }
            })(),
            dependency_graph: (() => {
              try {
                const { getDependencyGraph } = require("@/lib/execution/dependencyGraph");
                const stats = getDependencyGraph()?.getStats();
                return stats ? {
                  pausedLoops: stats.pausedLoops,
                  criticalFailures: stats.criticalFailures,
                } : null;
              } catch { return null; }
            })(),
            snapshot: (() => {
              try {
                const { getRuntimeSnapshotter } = require("@/lib/execution/runtimeSnapshot");
                const stats = getRuntimeSnapshotter()?.getStats();
                return stats ? {
                  sequence: stats.sequence,
                  lastCapturedAt: stats.lastCapturedAt,
                } : null;
              } catch { return null; }
            })(),
          };
        })(),
        telemetry: {
          total_events: getTelemetryStatus().totalEvents,
          active_spans: getTelemetryStatus().activeSpans,
          completed_traces: getTelemetryStatus().completedTraces,
          metrics_count: getTelemetryStatus().metricsCount,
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
