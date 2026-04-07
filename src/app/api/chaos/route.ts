/* eslint-disable @typescript-eslint/no-require-imports */
// ============================================================
// Phoenix v8.9 — Chaos Test API
//
// POST /api/chaos/kill-loop?name=scheduler
//   - Stops a supervisor loop immediately
//   - Used to verify runtime watchdog detects stale loops
//
// POST /api/chaos/inject-failure?name=scheduler&count=5
//   - Records N failures in the circuit breaker for a loop
//   - Triggers OPEN state if threshold exceeded
//
// GET  /api/chaos/circuit-breaker
//   - Returns circuit breaker stats for all loops
//
// POST /api/chaos/circuit-breaker/reset?name=scheduler
//   - Resets a loop's circuit to CLOSED
//
// POST /api/chaos/circuit-breaker/force-open?name=scheduler
//   - Force-opens a loop's circuit
//
// POST /api/chaos/classify-failure?error=ECONNRESET&name=scheduler
//   - Classify a test error string using the failure classifier
//
// GET  /api/chaos/rate-limit-status
//   - Return restart rate limiter stats
//
// GET  /api/chaos/dependency-graph
//   - Return dependency graph stats + DOT format
//
// POST /api/chaos/snapshot
//   - Capture an immediate snapshot and return it
//
// GET  /api/chaos/snapshot-history?count=5
//   - Return the last N snapshots
//
// POST /api/chaos/dependency-fail?name=scheduler
//   - Simulate a dependency failure notification
//
// POST /api/chaos/dependency-recover?name=scheduler
//   - Simulate a dependency recovery notification
//
// GET  /api/chaos/status
//   - Returns full chaos test state (watchdog, circuit breaker, all loops)
//
// Security: All endpoints return 403 unless CHAOS_ENABLED=true env var
// ============================================================

import { NextResponse } from "next/server";
import {
  stopLoop,
  startLoop,
  getSupervisorStatus,
  registerLoop,
  runtimeLog,
} from "@/lib/runtime-supervisor";
import { getRuntimeWatchdog } from "@/lib/execution";
import {
  getCircuitBreaker,
  initCircuitBreaker,
} from "@/lib/execution/circuitBreaker";

/** Chaos API guard — disabled unless CHAOS_ENABLED=true */
function isChaosEnabled(): boolean {
  return process.env.CHAOS_ENABLED === "true";
}

function chaosDisabled() {
  return NextResponse.json(
    {
      error: "Chaos API disabled",
      message: "Set CHAOS_ENABLED=true to enable chaos testing endpoints",
    },
    { status: 403 }
  );
}

// ══════════════════════════════════════════════════════════════
// POST /api/chaos/kill-loop?name=<loopName>
// ══════════════════════════════════════════════════════════════

export async function POST(request: Request) {
  if (!isChaosEnabled()) return chaosDisabled();

  const { searchParams } = new URL(request.url);
  const action = searchParams.get("action");
  const loopName = searchParams.get("name");

  // ══════════════════════════════════════════════════════════
  // ACTION: kill-loop
  // ══════════════════════════════════════════════════════════
  if (action === "kill-loop") {
    if (!loopName) {
      return NextResponse.json(
        { error: "Missing ?name=<loopName>" },
        { status: 400 }
      );
    }

    const status = getSupervisorStatus();
    const loopExists = status.loops.some((l) => l.name === loopName);
    if (!loopExists) {
      return NextResponse.json(
        {
          error: `Loop "${loopName}" not found`,
          available: status.loops.map((l) => l.name),
        },
        { status: 404 }
      );
    }

    try {
      stopLoop(loopName);
      runtimeLog("warn", `CHAOS: Killed loop "${loopName}"`, {
        component: "ChaosAPI",
      });

      return NextResponse.json({
        action: "kill-loop",
        loop: loopName,
        status: "killed",
        message: `Loop "${loopName}" stopped. Watchdog should detect it within check interval.`,
        watchdog_active: getRuntimeWatchdog()?.isRunning() ?? false,
        circuit_breaker_active: getCircuitBreaker() !== undefined,
      });
    } catch (err) {
      const errorStr = err instanceof Error ? err.message : String(err);
      return NextResponse.json(
        { error: `Failed to kill loop: ${errorStr}` },
        { status: 500 }
      );
    }
  }

  // ══════════════════════════════════════════════════════════
  // ACTION: inject-failure
  // ══════════════════════════════════════════════════════════
  if (action === "inject-failure") {
    if (!loopName) {
      return NextResponse.json(
        { error: "Missing ?name=<loopName>" },
        { status: 400 }
      );
    }

    const count = parseInt(searchParams.get("count") ?? "1", 10);
    if (isNaN(count) || count < 1 || count > 100) {
      return NextResponse.json(
        { error: "count must be between 1 and 100" },
        { status: 400 }
      );
    }

    const breaker = getCircuitBreaker() ?? initCircuitBreaker();
    for (let i = 0; i < count; i++) {
      breaker.recordFailure(loopName);
    }

    const state = breaker.getLoopState(loopName);
    return NextResponse.json({
      action: "inject-failure",
      loop: loopName,
      failures_injected: count,
      circuit_state: state?.state ?? "unknown",
      failure_count: state?.currentFailureCount ?? 0,
      message:
        state?.state === "OPEN"
          ? `Circuit OPENED! Loop "${loopName}" is now disabled.`
          : `Circuit still ${state?.state ?? "unknown"}. Inject more failures to reach threshold.`,
    });
  }

  // ══════════════════════════════════════════════════════════
  // ACTION: circuit-breaker/reset
  // ══════════════════════════════════════════════════════════
  if (action === "circuit-breaker/reset") {
    if (!loopName) {
      return NextResponse.json(
        { error: "Missing ?name=<loopName>" },
        { status: 400 }
      );
    }

    const breaker = getCircuitBreaker() ?? initCircuitBreaker();
    breaker.reset(loopName);

    return NextResponse.json({
      action: "circuit-breaker/reset",
      loop: loopName,
      circuit_state: breaker.getLoopState(loopName)?.state,
      message: `Circuit breaker for "${loopName}" reset to CLOSED.`,
    });
  }

  // ══════════════════════════════════════════════════════════
  // ACTION: circuit-breaker/force-open
  // ══════════════════════════════════════════════════════════
  if (action === "circuit-breaker/force-open") {
    if (!loopName) {
      return NextResponse.json(
        { error: "Missing ?name=<loopName>" },
        { status: 400 }
      );
    }

    const breaker = getCircuitBreaker() ?? initCircuitBreaker();
    breaker.forceOpen(loopName);

    return NextResponse.json({
      action: "circuit-breaker/force-open",
      loop: loopName,
      circuit_state: "OPEN",
      message: `Circuit breaker for "${loopName}" force-opened. Loop is now disabled.`,
    });
  }

  // ══════════════════════════════════════════════════════════
  // ACTION: resume-loop
  // ══════════════════════════════════════════════════════════
  if (action === "resume-loop") {
    if (!loopName) {
      return NextResponse.json(
        { error: "Missing ?name=<loopName>" },
        { status: 400 }
      );
    }

    try {
      startLoop(loopName);
      runtimeLog("info", `CHAOS: Resumed loop "${loopName}"`, {
        component: "ChaosAPI",
      });

      return NextResponse.json({
        action: "resume-loop",
        loop: loopName,
        status: "resumed",
        message: `Loop "${loopName}" restarted.`,
      });
    } catch (err) {
      const errorStr = err instanceof Error ? err.message : String(err);
      return NextResponse.json(
        { error: `Failed to resume loop: ${errorStr}` },
        { status: 500 }
      );
    }
  }

  // ══════════════════════════════════════════════════════════
  // ACTION: classify-failure
  // ══════════════════════════════════════════════════════════
  if (action === "classify-failure") {
    const errorString = searchParams.get("error") ?? "unknown error";
    try {
      const { getFailureClassifier, initFailureClassifier } = require("@/lib/execution/failureClassifier");
      const classifier = getFailureClassifier() ?? initFailureClassifier();
      const result = classifier.classify(errorString, loopName ?? undefined);
      return NextResponse.json({
        action: "classify-failure",
        error: errorString,
        loop: loopName ?? "unknown",
        classification: result,
      });
    } catch (err) {
      const errorStr = err instanceof Error ? err.message : String(err);
      return NextResponse.json(
        { error: `Failure classifier not available: ${errorStr}` },
        { status: 500 }
      );
    }
  }

  // ══════════════════════════════════════════════════════════
  // ACTION: rate-limit-status
  // ══════════════════════════════════════════════════════════
  if (action === "rate-limit-status") {
    try {
      const { getRestartRateLimiter, initRestartRateLimiter } = require("@/lib/execution/restartRateLimiter");
      const limiter = getRestartRateLimiter() ?? initRestartRateLimiter();
      return NextResponse.json({
        action: "rate-limit-status",
        stats: limiter.getStats(),
      });
    } catch (err) {
      const errorStr = err instanceof Error ? err.message : String(err);
      return NextResponse.json(
        { error: `Restart rate limiter not available: ${errorStr}` },
        { status: 500 }
      );
    }
  }

  // ══════════════════════════════════════════════════════════
  // ACTION: dependency-graph
  // ══════════════════════════════════════════════════════════
  if (action === "dependency-graph") {
    try {
      const { getDependencyGraph, initDependencyGraph } = require("@/lib/execution/dependencyGraph");
      const graph = getDependencyGraph() ?? initDependencyGraph();
      return NextResponse.json({
        action: "dependency-graph",
        stats: graph.getStats(),
        dot_format: graph.toDot(),
      });
    } catch (err) {
      const errorStr = err instanceof Error ? err.message : String(err);
      return NextResponse.json(
        { error: `Dependency graph not available: ${errorStr}` },
        { status: 500 }
      );
    }
  }

  // ══════════════════════════════════════════════════════════
  // ACTION: snapshot
  // ══════════════════════════════════════════════════════════
  if (action === "snapshot") {
    try {
      const { getRuntimeSnapshotter, initRuntimeSnapshotter } = require("@/lib/execution/runtimeSnapshot");
      const snapshotter = getRuntimeSnapshotter() ?? initRuntimeSnapshotter();
      const snapshot = snapshotter.capture();
      return NextResponse.json({
        action: "snapshot",
        snapshot,
      });
    } catch (err) {
      const errorStr = err instanceof Error ? err.message : String(err);
      return NextResponse.json(
        { error: `Runtime snapshotter not available: ${errorStr}` },
        { status: 500 }
      );
    }
  }

  // ══════════════════════════════════════════════════════════
  // ACTION: snapshot-history
  // ══════════════════════════════════════════════════════════
  if (action === "snapshot-history") {
    const count = parseInt(searchParams.get("count") ?? "5", 10);
    try {
      const { getRuntimeSnapshotter, initRuntimeSnapshotter } = require("@/lib/execution/runtimeSnapshot");
      const snapshotter = getRuntimeSnapshotter() ?? initRuntimeSnapshotter();
      const snapshots = snapshotter.getRecentSnapshots(count);
      return NextResponse.json({
        action: "snapshot-history",
        count: snapshots.length,
        requested: count,
        snapshots,
      });
    } catch (err) {
      const errorStr = err instanceof Error ? err.message : String(err);
      return NextResponse.json(
        { error: `Runtime snapshotter not available: ${errorStr}` },
        { status: 500 }
      );
    }
  }

  // ══════════════════════════════════════════════════════════
  // ACTION: dependency-fail
  // ══════════════════════════════════════════════════════════
  if (action === "dependency-fail") {
    if (!loopName) {
      return NextResponse.json(
        { error: "Missing ?name=<loopName>" },
        { status: 400 }
      );
    }

    try {
      const { getDependencyGraph, initDependencyGraph } = require("@/lib/execution/dependencyGraph");
      const graph = getDependencyGraph() ?? initDependencyGraph();
      const paused = graph.notifyFailure(loopName, "chaos: simulated failure");
      return NextResponse.json({
        action: "dependency-fail",
        loop: loopName,
        paused_dependents: paused,
        stats: graph.getStats(),
      });
    } catch (err) {
      const errorStr = err instanceof Error ? err.message : String(err);
      return NextResponse.json(
        { error: `Dependency graph not available: ${errorStr}` },
        { status: 500 }
      );
    }
  }

  // ══════════════════════════════════════════════════════════
  // ACTION: dependency-recover
  // ══════════════════════════════════════════════════════════
  if (action === "dependency-recover") {
    if (!loopName) {
      return NextResponse.json(
        { error: "Missing ?name=<loopName>" },
        { status: 400 }
      );
    }

    try {
      const { getDependencyGraph, initDependencyGraph } = require("@/lib/execution/dependencyGraph");
      const graph = getDependencyGraph() ?? initDependencyGraph();
      const resumed = graph.notifyRecovery(loopName);
      return NextResponse.json({
        action: "dependency-recover",
        loop: loopName,
        resumed_loops: resumed,
        stats: graph.getStats(),
      });
    } catch (err) {
      const errorStr = err instanceof Error ? err.message : String(err);
      return NextResponse.json(
        { error: `Dependency graph not available: ${errorStr}` },
        { status: 500 }
      );
    }
  }

  // ══════════════════════════════════════════════════════════
  // Unknown action
  // ══════════════════════════════════════════════════════════
  return NextResponse.json(
    {
      error: "Unknown action",
      available_actions: [
        "kill-loop ?name=<loopName>",
        "resume-loop ?name=<loopName>",
        "inject-failure ?name=<loopName>&count=<N>",
        "circuit-breaker/reset ?name=<loopName>",
        "circuit-breaker/force-open ?name=<loopName>",
        "classify-failure ?error=<errorString>&name=<loopName>",
        "rate-limit-status",
        "dependency-graph",
        "snapshot",
        "snapshot-history ?count=<N>",
        "dependency-fail ?name=<loopName>",
        "dependency-recover ?name=<loopName>",
      ],
    },
    { status: 400 }
  );
}

// ══════════════════════════════════════════════════════════════
// GET /api/chaos/status — Full chaos test state
// ══════════════════════════════════════════════════════════════

export async function GET() {
  if (!isChaosEnabled()) return chaosDisabled();

  const supervisor = getSupervisorStatus();
  const watchdog = getRuntimeWatchdog();
  const breaker = getCircuitBreaker() ?? initCircuitBreaker();
  const circuitStats = breaker.getStats();

  return NextResponse.json({
    chaos_api: "enabled",
    version: "8.9.0",
    timestamp: Date.now(),
    supervisor: {
      pid: supervisor.pid,
      uptime_seconds: supervisor.uptimeSeconds,
      total_loops: supervisor.loops.length,
      running_loops: supervisor.loops.filter((l) => l.running).length,
      loops: supervisor.loops.map((l) => ({
        name: l.name,
        running: l.running,
        priority: l.priority,
        total_runs: l.totalRuns,
        total_errors: l.totalErrors,
        consecutive_errors: l.consecutiveErrors,
        backoff_active: l.backoffActive,
        current_interval_ms: l.currentIntervalMs,
      })),
    },
    watchdog: watchdog
      ? {
          active: watchdog.isRunning(),
          stats: watchdog.getStats(),
          loop_statuses: watchdog.getLoopStatuses(),
        }
      : null,
    circuit_breaker: {
      active: true,
      config: circuitStats.config,
      summary: {
        monitored: circuitStats.monitoredCount,
        open: circuitStats.openCount,
        half_open: circuitStats.halfOpenCount,
        closed: circuitStats.closedCount,
      },
      loops: circuitStats.loops.map((l) => ({
        name: l.loopName,
        state: l.state,
        failure_count: l.currentFailureCount,
        remaining_cooldown_ms: l.remainingCooldownMs,
        total_opens: l.totalOpenCount,
        total_closes: l.totalCloseCount,
      })),
    },
    rate_limiter: (() => {
      try {
        const { getRestartRateLimiter } = require("@/lib/execution/restartRateLimiter");
        return getRestartRateLimiter()?.getStats() ?? null;
      } catch { return null; }
    })(),
    failure_classifier: (() => {
      try {
        const { getFailureClassifier } = require("@/lib/execution/failureClassifier");
        return getFailureClassifier()?.getStats() ?? null;
      } catch { return null; }
    })(),
    dependency_graph: (() => {
      try {
        const { getDependencyGraph } = require("@/lib/execution/dependencyGraph");
        return getDependencyGraph()?.getStats() ?? null;
      } catch { return null; }
    })(),
    snapshot: (() => {
      try {
        const { getRuntimeSnapshotter } = require("@/lib/execution/runtimeSnapshot");
        return getRuntimeSnapshotter()?.getStats() ?? null;
      } catch { return null; }
    })(),
  });
}
