/**
 * Phoenix UI Scheduler — Registry
 *
 * Central section registry with predefined priorities and sizes.
 * Single source of truth for all dashboard sections.
 */

import type { UISchedulerPriority } from "./types";

/** Section definition in the registry */
export interface SectionDefinition {
  /** Unique key matching NavSection */
  key: string;
  /** Display title */
  label: string;
  /** Scheduler priority */
  priority: UISchedulerPriority;
  /** Estimated module size in lines (for budget calculation) */
  estimatedSizeLines: number;
  /** Import path relative to components/dashboard */
  importPath: string;
  /** Whether this section requires SSR */
  ssr: boolean;
}

/**
 * Master section registry.
 * Priority levels:
 *   - critical: Always loaded immediately (Overview)
 *   - high: Loaded on first navigation (key dashboards)
 *   - normal: Standard lazy loading (secondary dashboards)
 *   - low: Prefetched during idle (rarely used tabs)
 */
export const SECTION_REGISTRY: readonly SectionDefinition[] = [
  // ─── Critical (loaded immediately) ──────────────────────────
  {
    key: "overview",
    label: "Overview",
    priority: "critical",
    estimatedSizeLines: 569,
    importPath: "@/components/dashboard/Overview",
    ssr: false,
  },

  // ─── High (loaded on first navigation) ──────────────────────
  {
    key: "failure-intelligence",
    label: "Failure Intelligence",
    priority: "high",
    estimatedSizeLines: 1519,
    importPath: "@/components/dashboard/FailureIntelligence",
    ssr: false,
  },
  {
    key: "platform",
    label: "Platform",
    priority: "high",
    estimatedSizeLines: 1135,
    importPath: "@/components/dashboard/PlatformView",
    ssr: false,
  },
  {
    key: "runtime-observability",
    label: "Runtime Observability",
    priority: "high",
    estimatedSizeLines: 850,
    importPath: "@/components/dashboard/RuntimeObservability",
    ssr: false,
  },
  {
    key: "agent-runtime",
    label: "Agent Runtime",
    priority: "high",
    estimatedSizeLines: 769,
    importPath: "@/components/dashboard/AgentRuntime",
    ssr: false,
  },
  {
    key: "nervous-system",
    label: "Nervous System",
    priority: "high",
    estimatedSizeLines: 1218,
    importPath: "@/components/dashboard/NervousSystem",
    ssr: false,
  },
  {
    key: "resilience",
    label: "Resilience Engine",
    priority: "high",
    estimatedSizeLines: 913,
    importPath: "@/components/dashboard/ResilienceEngine",
    ssr: false,
  },

  // ─── Normal (standard lazy loading) ─────────────────────────
  {
    key: "adaptive",
    label: "Adaptive Runtime",
    priority: "normal",
    estimatedSizeLines: 778,
    importPath: "@/components/dashboard/AdaptiveRuntime",
    ssr: false,
  },
  {
    key: "runtime-os",
    label: "Runtime OS",
    priority: "normal",
    estimatedSizeLines: 674,
    importPath: "@/components/dashboard/RuntimeOS",
    ssr: false,
  },
  {
    key: "execution-layer",
    label: "Execution Layer",
    priority: "normal",
    estimatedSizeLines: 682,
    importPath: "@/components/dashboard/ExecutionLayer",
    ssr: false,
  },
  {
    key: "capability-registry",
    label: "Capability Registry",
    priority: "normal",
    estimatedSizeLines: 634,
    importPath: "@/components/dashboard/CapabilityRegistry",
    ssr: false,
  },
  {
    key: "execution-planner",
    label: "Execution Planner",
    priority: "normal",
    estimatedSizeLines: 597,
    importPath: "@/components/dashboard/ExecutionPlanner",
    ssr: false,
  },
  {
    key: "ai-kernel",
    label: "AI Cloud Kernel",
    priority: "normal",
    estimatedSizeLines: 472,
    importPath: "@/components/dashboard/AICloudKernel",
    ssr: false,
  },
  {
    key: "ui-scheduler",
    label: "UI Scheduler",
    priority: "normal",
    estimatedSizeLines: 300,
    importPath: "@/components/dashboard/UIScheduler",
    ssr: false,
  },
  {
    key: "signal-stream",
    label: "Signal Stream",
    priority: "normal",
    estimatedSizeLines: 380,
    importPath: "@/components/dashboard/SignalStream",
    ssr: false,
  },

  // ─── Low (prefetched during idle) ───────────────────────────
  {
    key: "providers",
    label: "Providers",
    priority: "low",
    estimatedSizeLines: 224,
    importPath: "@/components/dashboard/Providers",
    ssr: false,
  },
  {
    key: "models",
    label: "Models",
    priority: "low",
    estimatedSizeLines: 413,
    importPath: "@/components/dashboard/Models",
    ssr: false,
  },
  {
    key: "usage",
    label: "Usage Analytics",
    priority: "low",
    estimatedSizeLines: 302,
    importPath: "@/components/dashboard/Usage",
    ssr: false,
  },
  {
    key: "budget",
    label: "Budget Management",
    priority: "low",
    estimatedSizeLines: 277,
    importPath: "@/components/dashboard/Budget",
    ssr: false,
  },
  {
    key: "reliability",
    label: "Reliability Budget",
    priority: "low",
    estimatedSizeLines: 163,
    importPath: "@/components/dashboard/ReliabilityBudget",
    ssr: false,
  },
  {
    key: "playground",
    label: "API Playground",
    priority: "low",
    estimatedSizeLines: 448,
    importPath: "@/components/dashboard/ApiPlayground",
    ssr: false,
  },
  {
    key: "trace-replay",
    label: "Trace Replay",
    priority: "low",
    estimatedSizeLines: 495,
    importPath: "@/components/dashboard/TraceReplay",
    ssr: false,
  },
];

/** Lookup a section definition by key */
export function getSectionDef(
  key: string
): SectionDefinition | undefined {
  return SECTION_REGISTRY.find((s) => s.key === key);
}

/** Get total estimated size of all registered sections */
export function getTotalEstimatedSize(): number {
  return SECTION_REGISTRY.reduce((sum, s) => sum + s.estimatedSizeLines, 0);
}

/** Get sections grouped by priority */
export function getSectionsByPriority(): Record<UISchedulerPriority, SectionDefinition[]> {
  const grouped: Record<UISchedulerPriority, SectionDefinition[]> = {
    critical: [],
    high: [],
    normal: [],
    low: [],
  };
  for (const s of SECTION_REGISTRY) {
    grouped[s.priority].push(s);
  }
  return grouped;
}
