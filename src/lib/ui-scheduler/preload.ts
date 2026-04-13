/**
 * Phoenix UI Scheduler — Section Preload Map
 *
 * Explicit dynamic import functions for each section.
 * Turbopack/webpack require static import() paths for code splitting.
 * This file provides the mapping from section key → import function.
 */

/** Preload function type */
type PreloadFn = () => Promise<unknown>;

/**
 * Section preload map.
 * Each key maps to an explicit dynamic import function with a STATIC path.
 * Turbopack uses these static paths to create separate chunks.
 */
export const sectionPreloadMap: Record<string, PreloadFn> = {
  overview: () => import("@/components/dashboard/Overview"),
  providers: () => import("@/components/dashboard/Providers"),
  models: () => import("@/components/dashboard/Models"),
  usage: () => import("@/components/dashboard/Usage"),
  budget: () => import("@/components/dashboard/Budget"),
  reliability: () => import("@/components/dashboard/ReliabilityBudget"),
  adaptive: () => import("@/components/dashboard/AdaptiveRuntime"),
  "nervous-system": () => import("@/components/dashboard/NervousSystem"),
  "capability-registry": () =>
    import("@/components/dashboard/CapabilityRegistry"),
  "execution-planner": () => import("@/components/dashboard/ExecutionPlanner"),
  "execution-layer": () => import("@/components/dashboard/ExecutionLayer"),
  "runtime-os": () => import("@/components/dashboard/RuntimeOS"),
  "ai-kernel": () => import("@/components/dashboard/AICloudKernel"),
  playground: () => import("@/components/dashboard/ApiPlayground"),
  resilience: () => import("@/components/dashboard/ResilienceEngine"),
  "agent-runtime": () => import("@/components/dashboard/AgentRuntime"),
  platform: () => import("@/components/dashboard/PlatformView"),
  "runtime-observability": () =>
    import("@/components/dashboard/RuntimeObservability"),
  "failure-intelligence": () =>
    import("@/components/dashboard/FailureIntelligence"),
  "ui-scheduler": () => import("@/components/dashboard/UIScheduler"),
};

/** Get preload function for a section */
export function getSectionPreload(
  key: string
): PreloadFn | undefined {
  return sectionPreloadMap[key];
}
