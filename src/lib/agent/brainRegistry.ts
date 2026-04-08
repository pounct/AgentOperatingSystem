// ============================================================
// Phoenix v9 — Brain Registry
//
// Central registry for AgentBrain implementations.
//
// The registry is the DI root for the brain layer:
//   - Execution engine asks registry for a brain by type
//   - Registry holds all brain singletons
//   - Brains are registered at platform init (composition root)
//
// Architecture rule:
//   Execution → BrainRegistry → AgentBrain
//   Execution NEVER imports brain implementations directly.
//
// Pattern: Service Locator (lightweight DI for singletons)
// ============================================================

import type { AgentBrain, BrainCapabilities } from "@/lib/contracts";
import { runtimeLog } from "@/lib/runtime-supervisor";

// ── Types ────────────────────────────────────────────────────

/** A registered brain entry */
export interface RegisteredBrain {
  /** The brain instance */
  brain: AgentBrain;
  /** When the brain was registered */
  registeredAt: number;
  /** Optional capability descriptor */
  capabilities?: BrainCapabilities;
}

/** Registry statistics */
export interface BrainRegistryStats {
  /** Total registered brain types */
  totalBrains: number;
  /** All registered brain types */
  brainTypes: Array<{
    type: string;
    description?: string;
  }>;
  /** Total invocations across all brains */
  totalInvocations: number;
  /** Total brain compute time (ms) */
  totalBrainTimeMs: number;
}

// ── BrainRegistry ────────────────────────────────────────────

/**
 * Brain Registry — the central place where all AgentBrain
 * implementations are registered and retrieved.
 *
 * Usage:
 * ```ts
 * const registry = new BrainRegistry();
 * registry.register(new DefaultBrain());
 * registry.register(new PlannerBrain());
 *
 * const brain = registry.get("default");
 * const decision = await brain.decide(state);
 * ```
 *
 * Thread-safe: all operations are synchronous (Map is safe).
 * Singleton-safe: use the init/get functions for global access.
 */
export class BrainRegistry {
  /** Registered brains by type */
  private brains: Map<string, RegisteredBrain>;

  /** Total invocations counter */
  private totalInvocations: number;

  /** Total brain compute time in ms */
  private totalBrainTimeMs: number;

  constructor() {
    this.brains = new Map();
    this.totalInvocations = 0;
    this.totalBrainTimeMs = 0;
  }

  /**
   * Register a brain implementation.
   *
   * If a brain with the same type already exists, it is replaced
   * and a warning is logged (hot reload scenario).
   *
   * @param brain - The brain instance to register
   * @param capabilities - Optional capability descriptor
   */
  register(brain: AgentBrain, capabilities?: BrainCapabilities): void {
    const existing = this.brains.get(brain.type);
    if (existing) {
      runtimeLog("warn", `Replacing existing brain "${brain.type}" (hot reload)`, {
        component: "BrainRegistry",
      });
    }

    this.brains.set(brain.type, {
      brain,
      registeredAt: Date.now(),
      capabilities,
    });

    runtimeLog("info", `Brain registered: "${brain.type}"${brain.description ? ` — ${brain.description}` : ""}`, {
      component: "BrainRegistry",
    });
  }

  /**
   * Get a brain by type.
   *
   * @param type - The brain type identifier
   * @returns The brain instance
   * @throws Error if brain type is not registered
   */
  get(type: string): AgentBrain {
    const entry = this.brains.get(type);
    if (!entry) {
      const available = Array.from(this.brains.keys()).join(", ");
      throw new Error(
        `Unknown brain type "${type}". Available: [${available || "none"}]`
      );
    }
    return entry.brain;
  }

  /**
   * Check if a brain type is registered.
   */
  has(type: string): boolean {
    return this.brains.has(type);
  }

  /**
   * Get all registered brain types.
   */
  getTypes(): string[] {
    return Array.from(this.brains.keys());
  }

  /**
   * Get optional capabilities for a brain type.
   */
  getCapabilities(type: string): BrainCapabilities | undefined {
    return this.brains.get(type)?.capabilities;
  }

  /**
   * Get a brain safely (returns null if not found).
   * Useful for optional brain lookups.
   */
  tryGet(type: string): AgentBrain | null {
    return this.brains.get(type)?.brain ?? null;
  }

  /**
   * Record a brain invocation (called by the execution engine).
   *
   * @param durationMs - How long the brain took to respond
   */
  recordInvocation(durationMs: number): void {
    this.totalInvocations++;
    this.totalBrainTimeMs += durationMs;
  }

  /**
   * Unregister a brain by type.
   *
   * @returns true if the brain was found and removed
   */
  unregister(type: string): boolean {
    const removed = this.brains.delete(type);
    if (removed) {
      runtimeLog("info", `Brain unregistered: "${type}"`, {
        component: "BrainRegistry",
      });
    }
    return removed;
  }

  /**
   * Get registry statistics.
   */
  getStats(): BrainRegistryStats {
    return {
      totalBrains: this.brains.size,
      brainTypes: Array.from(this.brains.entries()).map(([type, entry]) => ({
        type,
        description: entry.brain.description,
      })),
      totalInvocations: this.totalInvocations,
      totalBrainTimeMs: this.totalBrainTimeMs,
    };
  }

  /**
   * Clear all registered brains.
   */
  clear(): void {
    this.brains.clear();
    this.totalInvocations = 0;
    this.totalBrainTimeMs = 0;
  }
}

// ── Singleton Management ───────────────────────────────────

const REGISTRY_KEY = "__phoenixBrainRegistry";

/**
 * Initialize the brain registry singleton.
 *
 * @returns The singleton BrainRegistry instance
 */
export function initBrainRegistry(): BrainRegistry {
  const g = globalThis as unknown as Record<string, unknown>;
  if (!g[REGISTRY_KEY]) {
    g[REGISTRY_KEY] = new BrainRegistry();
    runtimeLog("info", "Phoenix Brain Registry v9 initialized", {
      component: "BrainRegistry",
    });
  }
  return g[REGISTRY_KEY] as BrainRegistry;
}

/**
 * Get the brain registry singleton.
 *
 * @returns The singleton BrainRegistry instance, or undefined
 */
export function getBrainRegistry(): BrainRegistry | undefined {
  const g = globalThis as unknown as Record<string, unknown>;
  return g[REGISTRY_KEY] as BrainRegistry | undefined;
}
