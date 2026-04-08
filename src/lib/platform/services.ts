// ============================================================
// Phoenix v9 Platform — Service Definitions
//
// Defines all platform services as PlatformService instances
// that can be registered with the kernel.
//
// Service dependency order:
//   supervisor → telemetry → brain-registry → execution-engine → agent-runtime → scheduler
//
// v8.5: Safety layer (budget, admission, monitor, watchdog, pressure, journal)
// v8.6: Circuit breaker (restart storm prevention)
// v8.7: Restart rate limiter + failure classification (smart recovery)
// v8.8: Runtime state snapshot (crash recovery)
// v8.9: Dependency failure graph (loop dependency awareness)
// v9:   Brain registry + AgentBrain contract (cognitive layer)
// ============================================================

import type {
  PlatformService,
  ServiceHealth,
} from "@/lib/platform/types";
import { runtimeLog } from "@/lib/runtime-supervisor";
import { initSupervisor } from "@/lib/runtime-supervisor";
import { initTelemetry, getTelemetryStatus } from "@/lib/telemetry";
import {
  initExecutionEngine, getExecutionEngine,
  initExecutionGC, getExecutionGC,
  initExecutionBudget, getExecutionBudget,
  initAdmissionGate, getAdmissionGate,
  initExecutionMonitor, getExecutionMonitor,
  initRuntimeWatchdog, getRuntimeWatchdog,
  initSchedulerPressure, getSchedulerPressure,
  initExecutionJournal, getExecutionJournal,
} from "@/lib/execution";
import { getAgentStats, getRuntimeStatus, getMemoryStats } from "@/lib/agent";
import { initScheduler, getScheduler } from "@/lib/agent";
import { initCircuitBreaker } from "@/lib/execution/circuitBreaker";
import { initRestartRateLimiter } from "@/lib/execution/restartRateLimiter";
import { initFailureClassifier } from "@/lib/execution/failureClassifier";
import { initRuntimeSnapshotter, getRuntimeSnapshotter } from "@/lib/execution/runtimeSnapshot";
import { initDependencyGraph } from "@/lib/execution/dependencyGraph";
import { getBrainService } from "@/lib/platform/brainService";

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
      status: "healthy",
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
    version: "8.9.0",
    dependencies: ["supervisor", "telemetry"],
    priority: 3,
    description: "Execution lifecycle, state machine, step orchestration, safety layer, resilience",
  },
  init() {
    const engine = initExecutionEngine();
    const store = engine.getStore();

    // v8.1: Execution GC
    initExecutionGC(store);

    // v8.5: Runtime Safety Layer
    initExecutionBudget(store);
    initAdmissionGate();
    initExecutionMonitor(store);
    initExecutionJournal();
    initSchedulerPressure();
    initRuntimeWatchdog();

    // v8.6: Circuit Breaker
    initCircuitBreaker();

    // v8.7: Restart Rate Limiter + Failure Classifier
    initRestartRateLimiter();
    initFailureClassifier();

    // v8.8: Runtime State Snapshot
    initRuntimeSnapshotter();

    // v8.9: Dependency Failure Graph
    initDependencyGraph();
  },
  async start() {
    // Start GC loop
    const gc = getExecutionGC();
    if (gc) {
      gc.start();
    }

    // Start execution monitor loop
    const monitor = getExecutionMonitor();
    if (monitor) {
      // Wire monitor's onCancel to engine's failExecution
      const engine = getExecutionEngine();
      monitor.onCancel = async (executionId: string, reason: string) => {
        runtimeLog("error", `Monitor cancelling stuck execution ${executionId.slice(0, 8)}: ${reason}`, {
          component: "ExecutionEngine",
        });
        await engine.failExecution(executionId, reason);
      };
      monitor.start();
    }

    // Start runtime watchdog loop (meta-supervision)
    const watchdog = getRuntimeWatchdog();
    if (watchdog) {
      watchdog.start();
    }

    // v8.8: Start runtime snapshotter
    const snapshotter = getRuntimeSnapshotter();
    if (snapshotter && !snapshotter.isRunning()) {
      snapshotter.start();
    }
  },
  getStatus(): ServiceHealth {
    const engine = getExecutionEngine();
    const status = engine.getStatus();
    const budget = getExecutionBudget();
    const monitor = getExecutionMonitor();
    const watchdog = getRuntimeWatchdog();
    const journal = getExecutionJournal();
    const admission = getAdmissionGate();
    const pressure = getSchedulerPressure();

    return {
      status: "healthy",
      message: `${status.runningCount} running, ${status.storeSize} stored, resilience layer active`,
      details: {
        runningCount: status.runningCount,
        storeSize: status.storeSize,
        stats: status.stats,
        safetyLayer: {
          budgetActive: !!budget,
          admissionActive: !!admission,
          monitorActive: monitor?.isRunning() ?? false,
          watchdogActive: watchdog?.isRunning() ?? false,
          journalActive: !!journal,
          pressureActive: !!pressure,
        },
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
    version: "8.5.0",
    dependencies: ["supervisor", "agent-runtime"],
    priority: 5,
    description: "Priority queue, rate limiting, retry with backoff, pressure controller",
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
    const pressure = getSchedulerPressure();
    const pressureLevel = pressure?.getCurrentLevel() ?? "low";
    return {
      status: stats.isPaused ? "degraded" : (pressureLevel === "emergency" ? "unhealthy" : "healthy"),
      message: `Queue: ${stats.queueSize}, Active: ${stats.activeTasks}, Pressure: ${pressureLevel}`,
      details: { ...stats, pressureLevel },
      checkedAt: Date.now(),
    };
  },
  getMetrics() {
    const scheduler = getScheduler();
    const pressure = getSchedulerPressure();
    return {
      scheduler: scheduler ? scheduler.getStats() : {},
      pressure: pressure ? pressure.getStats() : null,
    };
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
    getBrainService(),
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
