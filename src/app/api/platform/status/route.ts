/**
 * GET /api/platform/status
 *
 * Phoenix v8 Platform status — kernel, services, execution engine, telemetry.
 */

import { NextResponse } from "next/server";
import { ensurePlatformInitialized } from "@/lib/platform";
import { getKernel } from "@/lib/kernel";
import { getTelemetryStatus } from "@/lib/telemetry";
import { getExecutionEngine, getExecutionGC, DEFAULT_EXECUTION_POLICY } from "@/lib/execution";
import { getSupervisorStatus } from "@/lib/runtime-supervisor";

export const dynamic = "force-dynamic";

export async function GET() {
  await ensurePlatformInitialized();

  try {
    const kernel = getKernel();
    const kernelStatus = kernel.getStatus();
    const telemetryStatus = getTelemetryStatus();
    const engine = getExecutionEngine();
    const engineStatus = engine.getStatus();
    const executionStats = engineStatus.stats;
    const supervisorStatus = getSupervisorStatus();

    return NextResponse.json({
      platform: "phoenix-agent-platform",
      version: "8.0.0",
      architecture: "Agent Execution Platform",
      kernel: {
        state: kernelStatus.state,
        serviceCount: kernelStatus.serviceCount,
        runningCount: kernelStatus.runningCount,
        failedCount: kernelStatus.failedCount,
        startedAt: kernelStatus.startedAt,
        services: kernelStatus.services.map((s) => ({
          name: s.name,
          version: s.version,
          state: s.state,
          priority: s.priority,
          dependencies: s.dependencies,
          health: s.health,
          startedAt: s.startedAt,
          error: s.error,
        })),
      },
      execution: {
        totalExecutions: executionStats.totalExecutions,
        runningExecutions: executionStats.runningExecutions,
        completedExecutions: executionStats.completedExecutions,
        failedExecutions: executionStats.failedExecutions,
        totalStepsExecuted: executionStats.totalStepsExecuted,
        averageDurationMs: executionStats.averageDurationMs,
        totalTokensUsed: executionStats.totalTokensUsed,
        storeSize: engineStatus.storeSize,
        runningCount: engineStatus.runningCount,
        policies: {
          defaults: DEFAULT_EXECUTION_POLICY,
        },
        gc: getExecutionGC()?.getStats() ?? null,
      },
      telemetry: telemetryStatus,
      supervisor: {
        pid: supervisorStatus.pid,
        uptimeSeconds: supervisorStatus.uptimeSeconds,
        loops: supervisorStatus.loops.map((l) => ({
          name: l.name,
          running: l.running,
          priority: l.priority,
          totalRuns: l.totalRuns,
          totalErrors: l.totalErrors,
          backoffActive: l.backoffActive,
        })),
      },
    });
  } catch (error) {
    console.error("[PLATFORM STATUS ERROR]", error);
    return NextResponse.json(
      { error: "Platform status check failed" },
      { status: 500 }
    );
  }
}
