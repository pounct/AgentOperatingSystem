// ============================================================
// Phoenix v8 Platform — Service Definitions
//
// Defines all platform services as PlatformService instances
// that can be registered with the kernel.
//
// Service dependency order:
//   supervisor → telemetry → execution → agent-runtime → scheduler
// ============================================================

import type {
  PlatformService,
  ServiceHealth,
} from "@/lib/platform/types";
import { runtimeLog } from "@/lib/runtime-supervisor";
import { initSupervisor } from "@/lib/runtime-supervisor";
import { initTelemetry, getTelemetryStatus } from "@/lib/telemetry";
import { initExecutionEngine, getExecutionEngine, initExecutionGC, getExecutionGC } from "@/lib/execution";
import { getAgentStats, getRuntimeStatus, getMemoryStats } from "@/lib/agent";
import { initScheduler, getScheduler } from "@/lib/agent";

// ── Service: Runtime Supervisor ─────────────────────────────

const supervisorService: PlatformService = {
  descriptor: {
    name: "supervisor",
    version: "7.2.0",
    dependencies: [],
    priority: 1,
    description: "Process lifecycle management, crash guards, loop registry",
  },
  init() {
    initSupervisor();
  },
  getStatus(): ServiceHealth {
    return {
      status: "healthy",
      message: "Runtime supervisor active",
      checkedAt: Date.now(),
    };
  },
};

// ── Service: Telemetry ──────────────────────────────────────

const telemetryService: PlatformService = {
  descriptor: {
    name: "telemetry",
    version: "8.0.0",
    dependencies: ["supervisor"],
    priority: 2,
    description: "Event bus, execution tracer, metrics collector, trace store",
  },
  init() {
    initTelemetry();
  },
  getStatus(): ServiceHealth {
    const status = getTelemetryStatus();
    return {
      status: status.totalEvents === 0 ? "healthy" : "healthy",
      message: `${status.totalEvents} events, ${status.activeSpans} active spans, ${status.completedTraces} traces`,
      details: {
        totalEvents: status.totalEvents,
        totalSpans: status.totalSpans,
        activeSpans: status.activeSpans,
        completedTraces: status.completedTraces,
        metricsCount: status.metricsCount,
      },
      checkedAt: Date.now(),
    };
  },
  getMetrics() {
    return getTelemetryStatus();
  },
};

// ── Service: Execution Engine ───────────────────────────────

const executionEngineService: PlatformService = {
  descriptor: {
    name: "execution-engine",
    version: "8.0.0",
    dependencies: ["supervisor", "telemetry"],
    priority: 3,
    description: "Execution lifecycle, state machine, step orchestration",
  },
  init() {
    const engine = initExecutionEngine();
    // Initialize and start the execution GC with the engine's store
    initExecutionGC(engine.getStore());
  },
  async start() {
    const gc = getExecutionGC();
    if (gc) {
      gc.start();
    }
  },
  getStatus(): ServiceHealth {
    const engine = getExecutionEngine();
    const status = engine.getStatus();
    return {
      status: "healthy",
      message: `${status.runningCount} running, ${status.storeSize} executions stored`,
      details: {
        runningCount: status.runningCount,
        storeSize: status.storeSize,
        stats: status.stats,
      },
      checkedAt: Date.now(),
    };
  },
  getMetrics() {
    const engine = getExecutionEngine();
    return engine.getStats();
  },
};

// ── Service: Agent Runtime ──────────────────────────────────

const agentRuntimeService: PlatformService = {
  descriptor: {
    name: "agent-runtime",
    version: "7.0.0",
    dependencies: ["supervisor", "telemetry", "execution-engine"],
    priority: 4,
    description: "Task planner, tool registry, memory layer, reflection loop",
  },
  getStatus(): ServiceHealth {
    const stats = getAgentStats();
    const memoryStats = getMemoryStats();
    return {
      status: "healthy",
      message: `${stats.totalSessions} sessions, ${stats.totalStepsExecuted} steps`,
      details: {
        sessions: stats.totalSessions,
        stepsExecuted: stats.totalStepsExecuted,
        toolCalls: stats.totalToolCalls,
        memoryEntries: memoryStats.totalCount,
      },
      checkedAt: Date.now(),
    };
  },
  getMetrics() {
    return getAgentStats();
  },
};

// ── Service: Agent Scheduler ────────────────────────────────

const schedulerService: PlatformService = {
  descriptor: {
    name: "scheduler",
    version: "7.0.0",
    dependencies: ["supervisor", "agent-runtime"],
    priority: 5,
    description: "Priority queue, rate limiting, retry with backoff",
  },
  init() {
    initScheduler();
  },
  getStatus(): ServiceHealth {
    const scheduler = getScheduler();
    if (!scheduler) {
      return { status: "unknown", message: "Scheduler not initialized", checkedAt: Date.now() };
    }
    const stats = scheduler.getStats();
    return {
      status: stats.isPaused ? "degraded" : "healthy",
      message: `Queue: ${stats.queueSize}, Active: ${stats.activeTasks}, Completed: ${stats.completedTasks}`,
      details: stats,
      checkedAt: Date.now(),
    };
  },
  getMetrics() {
    const scheduler = getScheduler();
    return scheduler ? scheduler.getStats() : {};
  },
};

// ── Service: Gateway ────────────────────────────────────────

const gatewayService: PlatformService = {
  descriptor: {
    name: "gateway",
    version: "7.2.0",
    dependencies: ["supervisor"],
    priority: 3,
    description: "LLM provider routing, circuit breaker, cost tracking",
  },
  getStatus(): ServiceHealth {
    return {
      status: "healthy",
      message: "Phoenix Gateway active",
      checkedAt: Date.now(),
    };
  },
};

// ── All Platform Services ───────────────────────────────────

/**
 * Get all platform service definitions in dependency order.
 */
export function getPlatformServices(): PlatformService[] {
  return [
    supervisorService,
    telemetryService,
    executionEngineService,
    agentRuntimeService,
    schedulerService,
    gatewayService,
  ];
}

/**
 * Get a specific service definition by name.
 */
export function getPlatformServiceByName(name: string): PlatformService | undefined {
  return getPlatformServices().find((s) => s.descriptor.name === name);
}
