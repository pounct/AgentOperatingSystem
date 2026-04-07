// ============================================================
// Phoenix v8.9 — Dependency Failure Graph
//
// Dependency awareness between runtime loops.
//
// Problem: Loops are treated as independent, but in reality:
//   scheduler → depends on execution-engine
//   execution-engine → depends on providers
//   providers → depends on gateway
//   execution-monitor → depends on execution-engine
//
// If a dependency dies, restarting dependent loops is wasteful
// and can cause cascading failures.
//
// Solution: Directed acyclic graph (DAG) of loop dependencies.
//   - Define dependency edges (A depends on B)
//   - When B fails, pause dependents of B
//   - When B recovers, resume paused dependents
//   - Health score propagation (upstream failure → downstream degradation)
//
// Integration: Watchdog → DependencyGraph → smart pause/resume
// ============================================================

import {
  stopLoop,
  startLoop,
  getSupervisorStatus,
  runtimeLog,
} from "@/lib/runtime-supervisor";

// ── Types ───────────────────────────────────────────────────

/** Dependency edge: loop A depends on loop B */
export interface DependencyEdge {
  /** The dependent loop (needs the dependency to be healthy) */
  dependent: string;
  /** The dependency loop (must be healthy for dependent to function) */
  dependency: string;
  /** Whether this dependency is critical (default: true) */
  critical: boolean;
}

/** Per-loop dependency state */
export interface LoopDependencyState {
  /** Loop name */
  loopName: string;
  /** Loops this loop depends on */
  dependsOn: string[];
  /** Loops that depend on this loop */
  dependedBy: string[];
  /** Whether this loop is currently paused due to dependency failure */
  paused: boolean;
  /** Reason for pause (null if not paused) */
  pauseReason: string | null;
  /** Which dependency caused the pause */
  pausedBy: string | null;
  /** When the loop was paused */
  pausedAt: number | null;
  /** Total times paused */
  totalPaused: number;
  /** Total times resumed */
  totalResumed: number;
  /** Current health score (0-100, propagated from dependencies) */
  healthScore: number;
}

/** Dependency graph statistics */
export interface DependencyGraphStats {
  /** Total edges in the graph */
  totalEdges: number;
  /** Total nodes (loops with dependencies) */
  totalNodes: number;
  /** Currently paused loops */
  pausedLoops: string[];
  /** All loop states */
  loops: LoopDependencyState[];
  /** Critical dependency failures */
  criticalFailures: Array<{
    dependency: string;
    affectedDependents: string[];
  }>;
}

/** Dependency graph configuration */
export interface DependencyGraphConfig {
  /** Whether to auto-pause dependents on failure (default: true) */
  autoPause: boolean;
  /** Whether to auto-resume dependents on recovery (default: true) */
  autoResume: boolean;
  /** Delay in ms before pausing dependents (default: 2_000 = 2s) */
  pauseDelayMs: number;
  /** Delay in ms before resuming dependents (default: 5_000 = 5s) */
  resumeDelayMs: number;
  /** Health score thresholds */
  healthThresholds: {
    /** Below this → degraded (default: 50) */
    degraded: number;
    /** Below this → unhealthy (default: 25) */
    unhealthy: number;
  };
}

// ── Built-in Dependencies ──────────────────────────────────

/**
 * Default dependency graph for Phoenix runtime loops.
 *
 * Architecture:
 *   gateway → providers (gateway needs at least 1 provider alive)
 *   scheduler → execution-engine (scheduler needs execution engine)
 *   execution-engine → gateway (execution needs gateway for API calls)
 *   execution-monitor → execution-engine (monitor needs engine to monitor)
 *   runtime-watchdog → (none — watchdog is self-sufficient, critical)
 *   execution-gc → execution-engine (GC needs engine store)
 *   recovery → providers (recovery needs providers to recover)
 */
const BUILT_IN_DEPENDENCIES: DependencyEdge[] = [
  { dependent: "scheduler", dependency: "execution-engine", critical: true },
  { dependent: "execution-monitor", dependency: "execution-engine", critical: false },
  { dependent: "execution-gc", dependency: "execution-engine", critical: false },
  { dependent: "recovery", dependency: "providers", critical: false },
];

// ── Defaults ────────────────────────────────────────────────

export const DEFAULT_DEPENDENCY_GRAPH_CONFIG: Required<DependencyGraphConfig> = {
  autoPause: true,
  autoResume: true,
  pauseDelayMs: 2_000,
  resumeDelayMs: 5_000,
  healthThresholds: {
    degraded: 50,
    unhealthy: 25,
  },
};

// ── DependencyGraph ────────────────────────────────────────

/**
 * Dependency graph for runtime loops.
 *
 * Manages a directed acyclic graph (DAG) of loop dependencies.
 * When a dependency loop fails or becomes unhealthy, the graph
 * can pause dependent loops to prevent cascading failures.
 *
 * Health scores propagate downward: if a dependency is unhealthy,
 * its dependents receive reduced health scores.
 *
 * @example
 * ```ts
 * const graph = new DependencyGraph();
 * graph.notifyFailure("providers"); // scheduler stays running
 * graph.notifyFailure("execution-engine"); // scheduler gets paused
 * ```
 */
export class DependencyGraph {
  /** All dependency edges */
  private edges: DependencyEdge[];

  /** Per-loop state */
  private loopStates: Map<string, LoopDependencyState>;

  /** Pending pause/resume timers */
  private pendingTimers: Map<string, ReturnType<typeof setTimeout>>;

  /** Configuration */
  private config: Required<DependencyGraphConfig>;

  /** Whether the dependency graph is active */
  private active: boolean;

  constructor(config?: Partial<DependencyGraphConfig>) {
    this.config = { ...DEFAULT_DEPENDENCY_GRAPH_CONFIG, ...config };
    this.edges = [...BUILT_IN_DEPENDENCIES];
    this.loopStates = new Map();
    this.pendingTimers = new Map();
    this.active = true;
  }

  // ══════════════════════════════════════════════════════════
  // GRAPH MANAGEMENT
  // ══════════════════════════════════════════════════════════

  /**
   * Add a dependency edge to the graph.
   */
  addEdge(dependent: string, dependency: string, critical: boolean = true): void {
    // Check for cycles (simple DFS)
    if (this.wouldCreateCycle(dependent, dependency)) {
      runtimeLog("error", `Dependency graph: cycle detected — rejected edge ${dependent} → ${dependency}`, {
        component: "DependencyGraph",
      });
      return;
    }

    // Remove existing edge if present
    this.edges = this.edges.filter(
      (e) => !(e.dependent === dependent && e.dependency === dependency)
    );

    this.edges.push({ dependent, dependency, critical });
    this.ensureLoopState(dependent);
    this.ensureLoopState(dependency);

    runtimeLog("info", `Dependency graph: added edge ${dependent} → ${dependency} (critical: ${critical})`, {
      component: "DependencyGraph",
    });
  }

  /**
   * Remove a dependency edge from the graph.
   */
  removeEdge(dependent: string, dependency: string): void {
    const count = this.edges.length;
    this.edges = this.edges.filter(
      (e) => !(e.dependent === dependent && e.dependency === dependency)
    );
    if (this.edges.length < count) {
      runtimeLog("info", `Dependency graph: removed edge ${dependent} → ${dependency}`, {
        component: "DependencyGraph",
      });
    }
  }

  /**
   * Check if adding an edge would create a cycle.
   */
  private wouldCreateCycle(dependent: string, dependency: string): boolean {
    // If dependency eventually depends on dependent → cycle
    const visited = new Set<string>();
    const queue = [dependency];

    while (queue.length > 0) {
      const current = queue.shift()!;
      if (current === dependent) return true;
      if (visited.has(current)) continue;
      visited.add(current);

      // Find all nodes that 'current' depends on
      for (const edge of this.edges) {
        if (edge.dependent === current) {
          queue.push(edge.dependency);
        }
      }
    }

    return false;
  }

  // ══════════════════════════════════════════════════════════
  // FAILURE & RECOVERY NOTIFICATIONS
  // ══════════════════════════════════════════════════════════

  /**
   * Notify the graph that a loop has failed or is unhealthy.
   *
   * Finds all loops that depend on this one and, for critical
   * dependencies, schedules them for pausing.
   *
   * @param failedLoop - The loop that failed
   * @param reason - Human-readable reason for the failure
   */
  notifyFailure(failedLoop: string, reason?: string): string[] {
    if (!this.active) return [];

    // Find all dependents of the failed loop
    const dependents = this.edges
      .filter((e) => e.dependency === failedLoop)
      .map((e) => ({ ...e }));

    const pausedLoops: string[] = [];

    for (const dep of dependents) {
      const state = this.ensureLoopState(dep.dependent);

      if (dep.critical && this.config.autoPause && !state.paused) {
        // Schedule pause with delay
        this.schedulePause(dep.dependent, failedLoop, reason ?? "dependency failure");
        pausedLoops.push(dep.dependent);
      }

      // Propagate health score reduction
      this.propagateHealth(failedLoop, "degraded");
    }

    if (dependents.length > 0) {
      runtimeLog("warn", `Dependency graph: "${failedLoop}" failed — affected ${dependents.length} dependent(s): [${dependents.map((d) => d.dependent).join(", ")}]`, {
        component: "DependencyGraph",
      });
    }

    return pausedLoops;
  }

  /**
   * Notify the graph that a loop has recovered.
   *
   * Resumes loops that were paused due to this dependency.
   *
   * @param recoveredLoop - The loop that recovered
   */
  notifyRecovery(recoveredLoop: string): string[] {
    if (!this.active) return [];

    const resumedLoops: string[] = [];

    // Find loops paused by this specific dependency
    for (const [loopName, state] of this.loopStates) {
      if (state.paused && state.pausedBy === recoveredLoop) {
        this.scheduleResume(loopName);
        resumedLoops.push(loopName);
      }
    }

    // Propagate health score improvement
    this.propagateHealth(recoveredLoop, "healthy");

    if (resumedLoops.length > 0) {
      runtimeLog("info", `Dependency graph: "${recoveredLoop}" recovered — resuming ${resumedLoops.length} dependent(s): [${resumedLoops.join(", ")}]`, {
        component: "DependencyGraph",
      });
    }

    return resumedLoops;
  }

  // ══════════════════════════════════════════════════════════
  // PAUSE / RESUME
  // ══════════════════════════════════════════════════════════

  /**
   * Schedule a pause for a dependent loop (with delay).
   */
  private schedulePause(
    loopName: string,
    pausedBy: string,
    reason: string
  ): void {
    // Cancel any existing timer
    const existing = this.pendingTimers.get(loopName);
    if (existing) {
      clearTimeout(existing);
      this.pendingTimers.delete(loopName);
    }

    this.pendingTimers.set(
      loopName,
      setTimeout(() => {
        this.pendingTimers.delete(loopName);
        this.pauseLoop(loopName, pausedBy, reason);
      }, this.config.pauseDelayMs)
    );
  }

  /**
   * Schedule a resume for a dependent loop (with delay).
   */
  private scheduleResume(loopName: string): void {
    const existing = this.pendingTimers.get(loopName);
    if (existing) {
      clearTimeout(existing);
      this.pendingTimers.delete(loopName);
    }

    this.pendingTimers.set(
      loopName,
      setTimeout(() => {
        this.pendingTimers.delete(loopName);
        this.resumeLoop(loopName);
      }, this.config.resumeDelayMs)
    );
  }

  /**
   * Actually pause a loop (stop it + update state).
   */
  private pauseLoop(loopName: string, pausedBy: string, reason: string): void {
    const state = this.ensureLoopState(loopName);
    if (state.paused) return;

    try {
      stopLoop(loopName);
    } catch {
      // Loop may not exist
    }

    state.paused = true;
    state.pauseReason = reason;
    state.pausedBy = pausedBy;
    state.pausedAt = Date.now();
    state.totalPaused++;

    runtimeLog("warn", `Dependency graph: PAUSED "${loopName}" (dependency "${pausedBy}" failed, reason: ${reason})`, {
      component: "DependencyGraph",
    });
  }

  /**
   * Actually resume a loop (start it + update state).
   */
  private resumeLoop(loopName: string): void {
    const state = this.loopStates.get(loopName);
    if (!state || !state.paused) return;

    try {
      startLoop(loopName);
    } catch {
      // Loop may not exist
    }

    state.paused = false;
    state.pauseReason = null;
    state.pausedBy = null;
    state.pausedAt = null;
    state.totalResumed++;

    runtimeLog("info", `Dependency graph: RESUMED "${loopName}" (dependency recovered)`, {
      component: "DependencyGraph",
    });
  }

  // ══════════════════════════════════════════════════════════
  // HEALTH PROPAGATION
  // ══════════════════════════════════════════════════════════

  /**
   * Propagate health score changes through the dependency graph.
   *
   * When a node becomes unhealthy, all its transitive dependents
   * receive a reduced health score.
   */
  private propagateHealth(sourceLoop: string, direction: "degraded" | "healthy"): void {
    // BFS from source to all transitive dependents
    const visited = new Set<string>();
    const queue = [sourceLoop];

    while (queue.length > 0) {
      const current = queue.shift()!;
      if (visited.has(current)) continue;
      visited.add(current);

      for (const edge of this.edges) {
        if (edge.dependency === current) {
          const state = this.ensureLoopState(edge.dependent);

          if (direction === "degraded") {
            state.healthScore = Math.max(
              0,
              state.healthScore - (edge.critical ? 30 : 15)
            );
          } else {
            state.healthScore = Math.min(
              100,
              state.healthScore + (edge.critical ? 15 : 8)
            );
          }

          if (!edge.dependent.startsWith("runtime-")) {
            queue.push(edge.dependent);
          }
        }
      }
    }
  }

  // ══════════════════════════════════════════════════════════
  // QUERY
  // ══════════════════════════════════════════════════════════

  /**
   * Get dependency state for a specific loop.
   */
  getLoopState(loopName: string): LoopDependencyState | null {
    return this.loopStates.get(loopName) ?? null;
  }

  /**
   * Get all dependents of a loop (loops that need this loop).
   */
  getDependents(loopName: string): string[] {
    return this.edges
      .filter((e) => e.dependency === loopName)
      .map((e) => e.dependent);
  }

  /**
   * Get all dependencies of a loop (loops this one needs).
   */
  getDependencies(loopName: string): string[] {
    return this.edges
      .filter((e) => e.dependent === loopName)
      .map((e) => e.dependency);
  }

  /**
   * Check if a loop has any unmet dependencies (something it depends on is down).
   */
  hasUnmetDependencies(loopName: string): { hasUnmet: boolean; unmetDeps: string[] } {
    const deps = this.getDependencies(loopName);
    const unmetDeps: string[] = [];

    for (const dep of deps) {
      const depState = this.loopStates.get(dep);
      if (depState && depState.paused) {
        unmetDeps.push(dep);
      } else {
        // Check if dependency loop is actually running
        try {
          const supervisor = getSupervisorStatus();
          const loopStatus = supervisor.loops.find((l) => l.name === dep);
          if (loopStatus && !loopStatus.running) {
            unmetDeps.push(dep);
          }
        } catch {
          // Supervisor not available
        }
      }
    }

    return { hasUnmet: unmetDeps.length > 0, unmetDeps };
  }

  /**
   * Get global dependency graph statistics.
   */
  getStats(): DependencyGraphStats {
    // Discover loops from supervisor
    let supervisorLoops: string[] = [];
    try {
      const status = getSupervisorStatus();
      supervisorLoops = status.loops.map((l) => l.name);
    } catch {
      // Supervisor not available
    }

    // Ensure all known loops have state
    for (const name of supervisorLoops) {
      this.ensureLoopState(name);
    }

    const allLoops = Array.from(this.loopStates.values());
    const pausedLoops = allLoops.filter((l) => l.paused).map((l) => l.loopName);

    // Find critical failures
    const criticalFailures: Array<{ dependency: string; affectedDependents: string[] }> = [];
    for (const edge of this.edges) {
      if (edge.critical) {
        const edgeState = this.loopStates.get(edge.dependency);
        if (edgeState && (edgeState.paused || edgeState.healthScore < this.config.healthThresholds.degraded)) {
          criticalFailures.push({
            dependency: edge.dependency,
            affectedDependents: this.getDependents(edge.dependency),
          });
        }
      }
    }

    return {
      totalEdges: this.edges.length,
      totalNodes: allLoops.length,
      pausedLoops,
      loops: allLoops,
      criticalFailures,
    };
  }

  /**
   * Get a DOT-format representation of the graph (for debugging).
   */
  toDot(): string {
    const lines = ["digraph PhoenixDependencies {", "  rankdir=TB;", "  node [shape=box];"];

    for (const edge of this.edges) {
      const style = edge.critical ? " [color=red, penwidth=2]" : " [color=gray, style=dashed]";
      lines.push(`  "${edge.dependent}" -> "${edge.dependency}"${style};`);
    }

    for (const [name, state] of this.loopStates) {
      if (state.paused) {
        lines.push(`  "${name}" [style=filled, fillcolor=orange];`);
      }
    }

    lines.push("}");
    return lines.join("\n");
  }

  /**
   * Activate/deactivate the dependency graph.
   */
  setActive(active: boolean): void {
    this.active = active;
    runtimeLog("info", `Dependency graph ${active ? "activated" : "deactivated"}`, {
      component: "DependencyGraph",
    });
  }

  /**
   * Check if the dependency graph is active.
   */
  isActive(): boolean {
    return this.active;
  }

  /**
   * Reset all state (but keep edges).
   */
  resetState(): void {
    for (const timer of this.pendingTimers.values()) {
      clearTimeout(timer);
    }
    this.pendingTimers.clear();
    this.loopStates.clear();
  }

  /**
   * Ensure a loop has state in the graph.
   */
  private ensureLoopState(loopName: string): LoopDependencyState {
    let state = this.loopStates.get(loopName);
    if (!state) {
      state = {
        loopName,
        dependsOn: [],
        dependedBy: [],
        paused: false,
        pauseReason: null,
        pausedBy: null,
        pausedAt: null,
        totalPaused: 0,
        totalResumed: 0,
        healthScore: 100,
      };
      this.loopStates.set(loopName, state);
    }

    // Update dependency lists from edges
    state.dependsOn = this.edges
      .filter((e) => e.dependent === loopName)
      .map((e) => e.dependency);
    state.dependedBy = this.edges
      .filter((e) => e.dependency === loopName)
      .map((e) => e.dependent);

    return state;
  }
}

// ── Singleton Management ───────────────────────────────────

const DEP_GRAPH_KEY = "__phoenixDependencyGraph";

/**
 * Initialize the dependency graph singleton.
 */
export function initDependencyGraph(
  config?: Partial<DependencyGraphConfig>
): DependencyGraph {
  const g = globalThis as unknown as Record<string, unknown>;
  if (!g[DEP_GRAPH_KEY]) {
    const graph = new DependencyGraph(config);
    g[DEP_GRAPH_KEY] = graph;
    runtimeLog("info", "Phoenix Dependency Graph v8.9 initialized", {
      component: "DependencyGraph",
    });
  }
  return g[DEP_GRAPH_KEY] as DependencyGraph;
}

/**
 * Get the dependency graph singleton.
 */
export function getDependencyGraph(): DependencyGraph | undefined {
  const g = globalThis as unknown as Record<string, unknown>;
  return g[DEP_GRAPH_KEY] as DependencyGraph | undefined;
}
