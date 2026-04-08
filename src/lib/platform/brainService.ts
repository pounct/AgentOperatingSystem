// ============================================================
// Phoenix v9 — Brain Service (Platform Kernel Service)
//
// Platform service that initializes the BrainRegistry and
// registers all built-in brains at kernel startup.
//
// This is the composition root for the brain layer.
// The Execution Engine receives the registry via this service.
//
// Dependency order: supervisor → brain-service → execution-engine
// ============================================================

import type { PlatformService, ServiceHealth } from "@/lib/platform/types";
import {
  BrainRegistry,
  initBrainRegistry,
  getBrainRegistry,
} from "@/lib/agent/brainRegistry";
import { DefaultBrain } from "@/lib/agent/brains/defaultBrain";
import { PlannerBrain } from "@/lib/agent/brains/plannerBrain";
import { runtimeLog } from "@/lib/runtime-supervisor";

/** Built-in brains that are registered at platform init */
const BUILTIN_BRAINS = [
  new DefaultBrain(),
  new PlannerBrain(),
] as const;

// ── Brain Service Definition ────────────────────────────────

const brainService: PlatformService = {
  descriptor: {
    name: "brain-registry",
    version: "9.1.0",
    dependencies: ["supervisor"],
    priority: 2,
    description: "Agent brain registry — cognitive function management, brain discovery, hot-reload",
  },

  async init() {
    const registry = initBrainRegistry();

    // Register all built-in brains
    for (const brain of BUILTIN_BRAINS) {
      registry.register(brain);
    }

    runtimeLog("info", `Brain service initialized — ${registry.getTypes().length} brains registered: [${registry.getTypes().join(", ")}]`, {
      component: "BrainService",
    });
  },

  getStatus(): ServiceHealth {
    const registry = getBrainRegistry();
    if (!registry) {
      return {
        status: "unhealthy",
        message: "Brain registry not initialized",
        checkedAt: Date.now(),
      };
    }

    const stats = registry.getStats();
    return {
      status: "healthy",
      message: `${stats.totalBrains} brains registered, ${stats.totalInvocations} total invocations`,
      details: {
        brainTypes: stats.brainTypes,
        totalInvocations: stats.totalInvocations,
        totalBrainTimeMs: stats.totalBrainTimeMs,
      },
      checkedAt: Date.now(),
    };
  },

  getMetrics() {
    return getBrainRegistry()?.getStats() ?? null;
  },
};

// ── Export ───────────────────────────────────────────────────

/**
 * Get the brain service definition for kernel registration.
 */
export function getBrainService(): PlatformService {
  return brainService;
}
