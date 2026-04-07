// ============================================================
// Phoenix Agent OS v7 — Execution DAG
//
// Transforms flat step lists with dependsOn arrays into a
// Directed Acyclic Graph, then executes steps with parallel
// fan-out based on topological layers.
//
// Key capabilities:
//   - Cycle detection (Kahn's algorithm)
//   - Topological layer computation
//   - Parallel layer execution via Promise.all
//   - Critical path analysis
//   - Dependency validation
// ============================================================

import {
  AgentStep,
  AgentStepResult,
  DAGGraph,
  DAGNode,
  DAGEdge,
  DAGExecutionStats,
} from "./types";

// ────────────────────────────────────────────────────────────
// Local Types
// ────────────────────────────────────────────────────────────

/** Result of executing a complete DAG */
export interface DAGExecutionResult {
  /** All step results keyed by step ID */
  results: Map<string, AgentStepResult>;
  /** Execution statistics (actual, measured) */
  stats: DAGExecutionStats;
  /** Wall-clock duration of each layer in ms */
  layerTimings: number[];
  /** Whether every step completed successfully */
  success: boolean;
  /** Human-readable error summary, null on success */
  error: string | null;
}

// ────────────────────────────────────────────────────────────
// DAG Builder
// ────────────────────────────────────────────────────────────

/**
 * Builds a DAG from a flat list of agent steps.
 *
 * - Creates nodes for every step
 * - Creates directed edges from each dependency to its dependent
 * - Detects cycles (sets `hasCycle: true` if found)
 * - Computes topological layers via Kahn's algorithm
 * - Identifies entry nodes (no deps) and exit nodes (no dependents)
 * - Sets `parallelGroup = layer` so all nodes in the same layer can run concurrently
 * - Estimates duration per node from `step.timeoutMs`
 */
export function buildDAG(steps: AgentStep[]): DAGGraph {
  const nodes = new Map<string, DAGNode>();
  const edges: DAGEdge[] = [];

  // ── Create nodes ──
  for (const step of steps) {
    nodes.set(step.id, {
      id: step.id,
      stepIndex: step.index,
      description: step.description,
      dependencies: new Set(step.dependsOn),
      dependents: new Set<string>(),
      layer: 0,
      parallelGroup: 0,
      estimatedDurationMs: step.timeoutMs,
    });
  }

  // ── Create edges & populate reverse adjacency (dependents) ──
  for (const step of steps) {
    for (const depId of step.dependsOn) {
      edges.push({ from: depId, to: step.id, type: "dependency" });
      const depNode = nodes.get(depId);
      if (depNode) {
        depNode.dependents.add(step.id);
      }
    }
  }

  // ── Compute topological layers via Kahn's algorithm ──
  const { layers, hasCycle } = computeTopologicalLayers(nodes);

  // ── Identify entry / exit nodes ──
  const entryNodes: string[] = [];
  const exitNodes: string[] = [];

  for (const [id, node] of nodes) {
    if (node.dependencies.size === 0) entryNodes.push(id);
    if (node.dependents.size === 0) exitNodes.push(id);
  }

  // ── Assign layer & parallelGroup to each node ──
  if (!hasCycle) {
    for (let layerIdx = 0; layerIdx < layers.length; layerIdx++) {
      for (const nodeId of layers[layerIdx]) {
        const node = nodes.get(nodeId);
        if (node) {
          node.layer = layerIdx;
          node.parallelGroup = layerIdx;
        }
      }
    }
  }

  return {
    nodes,
    edges,
    entryNodes,
    exitNodes,
    layers,
    maxDepth: hasCycle ? 0 : layers.length,
    hasCycle,
  };
}

/**
 * Kahn's algorithm — computes topological layers and detects cycles.
 *
 * Returns the ordered layers and a boolean indicating whether a cycle
 * was detected. When a cycle exists, the returned layers cover only
 * the acyclic prefix of the graph.
 */
function computeTopologicalLayers(
  nodes: Map<string, DAGNode>
): { layers: string[][]; hasCycle: boolean } {
  // Remaining in-degree for each node
  const inDegree = new Map<string, number>();
  for (const [id, node] of nodes) {
    inDegree.set(id, node.dependencies.size);
  }

  const layers: string[][] = [];
  const remaining = new Set(nodes.keys());

  while (remaining.size > 0) {
    // Collect all nodes whose remaining in-degree is 0
    const currentLayer: string[] = [];
    for (const id of remaining) {
      if ((inDegree.get(id) ?? 0) === 0) {
        currentLayer.push(id);
      }
    }

    // If nothing can progress → cycle
    if (currentLayer.length === 0) {
      return { layers, hasCycle: true };
    }

    layers.push(currentLayer);

    // Remove current layer & decrement dependents' in-degrees
    for (const id of currentLayer) {
      remaining.delete(id);
      const node = nodes.get(id)!;
      for (const dependentId of node.dependents) {
        if (remaining.has(dependentId)) {
          inDegree.set(dependentId, (inDegree.get(dependentId) ?? 1) - 1);
        }
      }
    }
  }

  return { layers, hasCycle: false };
}

// ────────────────────────────────────────────────────────────
// DAG Executor
// ────────────────────────────────────────────────────────────

/**
 * Executes a DAG layer by layer with parallel fan-out.
 *
 * Within each layer all eligible steps run concurrently via `Promise.all`.
 * Before a step is dispatched the executor verifies that every dependency
 * completed successfully. If any dependency failed or was skipped the step
 * is immediately marked as skipped and its own dependents will cascade-skip.
 *
 * @param dag   The built DAG (from `buildDAG`)
 * @param steps The original AgentStep array (needed for full step data)
 * @param executor  Callback invoked for each step: `(step) => Promise<AgentStepResult>`
 * @returns A `DAGExecutionResult` with per-step results, stats, and layer timings
 */
export async function executeDAG(
  dag: DAGGraph,
  steps: AgentStep[],
  executor: (step: AgentStep) => Promise<AgentStepResult>
): Promise<DAGExecutionResult> {
  // Fast-lookup from step ID → full AgentStep
  const stepMap = new Map<string, AgentStep>();
  for (const step of steps) {
    stepMap.set(step.id, step);
  }

  const results = new Map<string, AgentStepResult>();
  const layerTimings: number[] = [];
  const failedNodes = new Set<string>();
  const skippedNodes = new Set<string>();

  const dagStartTime = performance.now();
  let cumulativeSequentialMs = 0;
  let observedMaxParallelism = 0;

  // ── Execute layer by layer ──
  for (const layer of dag.layers) {
    const layerStart = performance.now();
    const eligibleSteps: AgentStep[] = [];

    for (const nodeId of layer) {
      const node = dag.nodes.get(nodeId);
      if (!node) continue;

      // Check dependency health — cascade-skip if any dep failed/skipped
      if (!areDependenciesHealthy(node, results, failedNodes, skippedNodes)) {
        skippedNodes.add(nodeId);
        results.set(
          nodeId,
          buildSkippedResult(nodeId, node.stepIndex, "Dependency failed or skipped")
        );
        continue;
      }

      const step = stepMap.get(nodeId);
      if (step) eligibleSteps.push(step);
    }

    // Fan-out: execute all eligible steps in parallel
    if (eligibleSteps.length > 0) {
      observedMaxParallelism = Math.max(
        observedMaxParallelism,
        eligibleSteps.length
      );

      const layerResults = await Promise.all(
        eligibleSteps.map((step) =>
          executor(step).catch((err: unknown) =>
            buildFailedResult(
              step.id,
              step.index,
              err instanceof Error ? err.message : String(err)
            )
          )
        )
      );

      for (const result of layerResults) {
        results.set(result.stepId, result);
        if (result.status === "failed") {
          failedNodes.add(result.stepId);
        }
        cumulativeSequentialMs += result.durationMs;
      }
    }

    layerTimings.push(performance.now() - layerStart);
  }

  const actualDurationMs = performance.now() - dagStartTime;
  const totalEstimatedMs = sumNodeDurations(dag);

  // Speedup: how much faster than pure sequential
  const sequentialBase = cumulativeSequentialMs || totalEstimatedMs;
  const speedupFactor =
    actualDurationMs > 0
      ? Math.round((sequentialBase / actualDurationMs) * 100) / 100
      : 1;

  const stats: DAGExecutionStats = {
    totalNodes: dag.nodes.size,
    totalEdges: dag.edges.length,
    layers: dag.layers.length,
    maxParallelism: observedMaxParallelism,
    actualParallelism: observedMaxParallelism,
    criticalPathLength: dag.maxDepth,
    totalDurationMs: Math.round(actualDurationMs),
    sequentialDurationMs: Math.round(sequentialBase),
    speedupFactor,
    layerTimings: layerTimings.map((t) => Math.round(t)),
  };

  const success = failedNodes.size === 0 && skippedNodes.size === 0;

  return {
    results,
    stats,
    layerTimings: layerTimings.map((t) => Math.round(t)),
    success,
    error: success
      ? null
      : `${failedNodes.size} step(s) failed, ${skippedNodes.size} step(s) skipped`,
  };
}

// ────────────────────────────────────────────────────────────
// DAG Analysis
// ────────────────────────────────────────────────────────────

/**
 * Computes estimated execution statistics for a DAG *before* execution.
 *
 * Layer durations are estimated as the maximum `estimatedDurationMs` of
 * nodes within that layer (since they run in parallel).
 */
export function getDAGStats(dag: DAGGraph): DAGExecutionStats {
  let maxParallelism = 0;
  const estimatedLayerTimings: number[] = [];

  for (const layer of dag.layers) {
    maxParallelism = Math.max(maxParallelism, layer.length);

    // Estimated layer time = max node duration in the layer
    let layerMax = 0;
    for (const nodeId of layer) {
      const node = dag.nodes.get(nodeId);
      if (node) {
        layerMax = Math.max(layerMax, node.estimatedDurationMs);
      }
    }
    estimatedLayerTimings.push(layerMax);
  }

  const sequentialTotalMs = sumNodeDurations(dag);
  const parallelTotalMs = estimatedLayerTimings.reduce((a, b) => a + b, 0);
  const speedupFactor =
    parallelTotalMs > 0
      ? Math.round((sequentialTotalMs / parallelTotalMs) * 100) / 100
      : 1;

  return {
    totalNodes: dag.nodes.size,
    totalEdges: dag.edges.length,
    layers: dag.layers.length,
    maxParallelism,
    actualParallelism: 0, // not known until execution
    criticalPathLength: dag.maxDepth,
    totalDurationMs: parallelTotalMs,
    sequentialDurationMs: sequentialTotalMs,
    speedupFactor,
    layerTimings: estimatedLayerTimings,
  };
}

/**
 * Identifies the critical path — the longest-weighted path from an
 * entry node to an exit node. Weight = `estimatedDurationMs`.
 *
 * Returns an ordered array of step IDs from start to end.
 * Returns `[]` when the graph has a cycle or is empty.
 */
export function getCriticalPath(dag: DAGGraph): string[] {
  if (dag.hasCycle || dag.nodes.size === 0) return [];

  // Forward pass: compute earliest finish time per node
  const earliestFinish = new Map<string, number>();

  for (const layer of dag.layers) {
    for (const nodeId of layer) {
      const node = dag.nodes.get(nodeId)!;

      let maxDepFinish = 0;
      for (const depId of node.dependencies) {
        maxDepFinish = Math.max(maxDepFinish, earliestFinish.get(depId) ?? 0);
      }

      earliestFinish.set(nodeId, maxDepFinish + node.estimatedDurationMs);
    }
  }

  // Pick exit node with the highest earliest-finish (tail of critical path)
  let tailId = "";
  let tailFinish = 0;

  for (const exitId of dag.exitNodes) {
    const finish = earliestFinish.get(exitId) ?? 0;
    if (finish > tailFinish) {
      tailFinish = finish;
      tailId = exitId;
    }
  }

  if (!tailId) return [];

  // Back-trace from tail to head following the predecessor with highest EF
  const path: string[] = [];
  let current = tailId;

  while (current) {
    path.unshift(current);
    const node = dag.nodes.get(current)!;

    // Find predecessor that contributes to critical path
    let critPred = "";
    let critPredFinish = 0;

    for (const depId of node.dependencies) {
      const depFinish = earliestFinish.get(depId) ?? 0;
      if (depFinish > critPredFinish) {
        critPredFinish = depFinish;
        critPred = depId;
      }
    }

    current = critPred;
  }

  return path;
}

/**
 * Validates that every `dependsOn` reference points to an existing step
 * and that the dependency graph is acyclic.
 *
 * @returns `{ valid: true, errors: [] }` when everything checks out
 */
export function validateDependencies(
  steps: AgentStep[]
): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  const stepIds = new Set(steps.map((s) => s.id));

  for (const step of steps) {
    for (const depId of step.dependsOn) {
      if (depId === step.id) {
        errors.push(`Step "${step.id}" has a self-dependency`);
      } else if (!stepIds.has(depId)) {
        errors.push(
          `Step "${step.id}" depends on "${depId}" which does not exist`
        );
      }
    }
  }

  // Leverage buildDAG for cycle detection
  const dag = buildDAG(steps);
  if (dag.hasCycle) {
    errors.push("Dependency graph contains a cycle");
  }

  return { valid: errors.length === 0, errors };
}

// ────────────────────────────────────────────────────────────
// Internal helpers
// ────────────────────────────────────────────────────────────

/** Check that every dependency of a node completed successfully */
function areDependenciesHealthy(
  node: DAGNode,
  results: Map<string, AgentStepResult>,
  failedNodes: Set<string>,
  skippedNodes: Set<string>
): boolean {
  for (const depId of node.dependencies) {
    if (failedNodes.has(depId) || skippedNodes.has(depId)) return false;

    const depResult = results.get(depId);
    if (!depResult || depResult.status !== "completed") return false;
  }
  return true;
}

/** Build a synthetic "skipped" step result */
function buildSkippedResult(
  stepId: string,
  stepIndex: number,
  reason: string
): AgentStepResult {
  const now = Date.now();
  return {
    stepId,
    stepIndex,
    status: "skipped",
    output: "",
    toolCalls: [],
    durationMs: 0,
    reflection: null,
    error: reason,
    tokensUsed: { input: 0, output: 0 },
    startedAt: now,
    completedAt: now,
  };
}

/** Build a synthetic "failed" step result from a caught error */
function buildFailedResult(
  stepId: string,
  stepIndex: number,
  errorMsg: string
): AgentStepResult {
  const now = Date.now();
  return {
    stepId,
    stepIndex,
    status: "failed",
    output: "",
    toolCalls: [],
    durationMs: 0,
    reflection: null,
    error: errorMsg,
    tokensUsed: { input: 0, output: 0 },
    startedAt: now,
    completedAt: now,
  };
}

/** Sum estimated durations of all nodes */
function sumNodeDurations(dag: DAGGraph): number {
  let total = 0;
  for (const node of dag.nodes.values()) {
    total += node.estimatedDurationMs;
  }
  return total;
}
