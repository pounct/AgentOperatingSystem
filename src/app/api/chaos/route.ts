// ============================================================
// Phoenix v8.6 — Chaos Test API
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
    version: "8.6.0",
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
  });
}
