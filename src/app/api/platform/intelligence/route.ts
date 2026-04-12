import { NextRequest, NextResponse } from "next/server";
import { runtimeLog } from "@/lib/runtime-supervisor";
import {
  initFailureIntelligence,
  getFailureIntelligence,
} from "@/lib/execution/failureIntelligence";
import type {
  FailureCategory,
} from "@/lib/execution/failureClassifier";
import type {
  IntelligenceStats,
  FailureRecord,
  StrategyEffectiveness,
  DecisionTrace,
  FailurePattern,
  StructuralIssue,
  TopologyChange,
  AdaptiveEvaluationResult,
  EpistemicState,
  EpistemicRegulationState,
  StressTestResult,
  StressTestType,
} from "@/lib/execution/failureIntelligence";

// ── Types ────────────────────────────────────────────────────

type IntelligenceSection =
  | "stats"
  | "failures"
  | "strategies"
  | "decisions"
  | "patterns"
  | "structural"
  | "topology"
  | "evaluate"
  | "epistemic"
  | "regulation"
  | "all";

interface QueryFilter {
  component?: string;
  since?: number;
  limit: number;
}

type PostAction =
  | "evaluate"
  | "record_failure"
  | "resolve_failure"
  | "record_strategy"
  | "regulate_epistemic"
  | "stress_test";

interface PostBody {
  action: PostAction;
  // record_failure
  component?: string;
  failureType?: FailureCategory;
  severity?: "low" | "medium" | "high" | "critical";
  rootCause?: string;
  context?: Record<string, unknown>;
  recoveryStrategy?: string;
  // resolve_failure
  recordId?: string;
  outcome?: "success" | "failure";
  latencyMs?: number;
  // record_strategy
  strategy?: string;
  success?: boolean;
  // regulate_epistemic
  regulationEnabled?: boolean;
  modelId?: string;
  weight?: number;
  reason?: string;
  // stress_test
  testType?: "correlation_stress" | "false_consensus" | "extreme_divergence";
}

// ── Helpers ──────────────────────────────────────────────────

/** Lazily initialize and return the intelligence engine singleton. */
function ensureEngine() {
  let engine = getFailureIntelligence();
  if (!engine) {
    engine = initFailureIntelligence();
    runtimeLog("info", "Failure Intelligence Engine lazily initialized via API", {
      component: "IntelligenceAPI",
    });
  }
  return engine;
}

/** Parse common query parameters into a filter object. */
function parseFilter(searchParams: URLSearchParams): QueryFilter {
  const component = searchParams.get("component") ?? undefined;
  const sinceRaw = searchParams.get("since");
  const since = sinceRaw ? Number(sinceRaw) : undefined;
  const limitRaw = searchParams.get("limit");
  const limit = limitRaw ? Math.min(Number(limitRaw), 200) : 50;
  return { component, since, limit };
}

/** Get section data from the engine based on section name and filter. */
function getSectionData(
  section: IntelligenceSection,
  filter: QueryFilter
):
  | IntelligenceStats
  | FailureRecord[]
  | StrategyEffectiveness[]
  | DecisionTrace[]
  | FailurePattern[]
  | StructuralIssue[]
  | TopologyChange[]
  | AdaptiveEvaluationResult
  | EpistemicState
  | Record<string, unknown> {
  const engine = ensureEngine();

  switch (section) {
    case "stats":
      return engine.getStats();
    case "failures":
      return engine.getFailureRecords(filter);
    case "strategies":
      return engine.getAllStrategies();
    case "decisions":
      return engine.getDecisions(filter);
    case "patterns":
      return engine.getActivePatterns();
    case "structural":
      return engine.detectStructuralIssues();
    case "topology":
      return engine.proposeTopologyChanges();
    case "evaluate":
      return engine.evaluate();
    case "epistemic": {
      try {
        const state = engine.getEpistemicState();
        runtimeLog("info", `Epistemic state generated: ${JSON.stringify(state).length} bytes`, {
          component: "IntelligenceAPI",
        });
        return state;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        runtimeLog("error", `getEpistemicState crashed: ${msg}`, {
          component: "IntelligenceAPI",
        });
        throw err;
      }
    }
    case "regulation": {
      return engine.getRegulationState();
    }
    case "all": {
      return {
        stats: engine.getStats(),
        failures: engine.getFailureRecords(filter),
        strategies: engine.getAllStrategies(),
        decisions: engine.getDecisions(filter),
        patterns: engine.getActivePatterns(),
        structural: engine.detectStructuralIssues(),
        topology: engine.proposeTopologyChanges(),
        epistemic: engine.getEpistemicState(),
        regulation: engine.getRegulationState(),
      };
    }
  }
}

// ── GET handler ──────────────────────────────────────────────

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = request.nextUrl;
    const section = (searchParams.get("section") ?? "stats") as IntelligenceSection;

    const validSections = new Set<string>([
      "stats", "failures", "strategies", "decisions",
      "patterns", "structural", "topology", "evaluate", "epistemic", "regulation", "all",
    ]);

    if (!validSections.has(section)) {
      return NextResponse.json(
        { success: false, error: `Invalid section "${section}". Must be one of: ${Array.from(validSections).join(", ")}` },
        { status: 400 }
      );
    }

    const filter = parseFilter(searchParams);
    const data = getSectionData(section, filter);

    return NextResponse.json({ success: true, data });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    runtimeLog("error", `GET /api/platform/intelligence failed: ${message}`, {
      component: "IntelligenceAPI",
    });
    return NextResponse.json(
      { success: false, error: message },
      { status: 500 }
    );
  }
}

// ── POST handler ─────────────────────────────────────────────

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as PostBody;
    const { action } = body;

    if (!action || !["evaluate", "record_failure", "resolve_failure", "record_strategy", "regulate_epistemic", "stress_test"].includes(action)) {
      return NextResponse.json(
        { success: false, error: `Invalid action "${action ?? ""}". Must be one of: evaluate, record_failure, resolve_failure, record_strategy, regulate_epistemic, stress_test` },
        { status: 400 }
      );
    }

    const engine = ensureEngine();

    switch (action as PostAction) {
      case "evaluate": {
        const result = engine.evaluate();
        return NextResponse.json({ success: true, data: result });
      }

      case "record_failure": {
        const { component, failureType, severity, rootCause, context, recoveryStrategy } = body;

        if (!component || !failureType || !severity || !rootCause || !recoveryStrategy) {
          return NextResponse.json(
            { success: false, error: "Missing required fields: component, failureType, severity, rootCause, recoveryStrategy" },
            { status: 400 }
          );
        }

        const recordId = engine.recordFailure({
          timestamp: Date.now(),
          component,
          failureType,
          severity: severity as "low" | "medium" | "high" | "critical",
          rootCause,
          context: context ?? {},
          recoveryStrategy,
          outcome: "pending",
          latencyMs: 0,
          metadata: {},
        });

        return NextResponse.json({ success: true, data: { recordId } });
      }

      case "resolve_failure": {
        const { recordId, outcome, latencyMs } = body;

        if (!recordId || !outcome) {
          return NextResponse.json(
            { success: false, error: "Missing required fields: recordId, outcome" },
            { status: 400 }
          );
        }

        engine.resolveFailure(recordId, outcome as "success" | "failure", latencyMs);

        return NextResponse.json({ success: true, data: { recordId, outcome } });
      }

      case "record_strategy": {
        const { strategy, component, success, latencyMs } = body;

        if (!strategy || !component || typeof success !== "boolean" || typeof latencyMs !== "number") {
          return NextResponse.json(
            { success: false, error: "Missing required fields: strategy, component, success (boolean), latencyMs (number)" },
            { status: 400 }
          );
        }

        engine.recordStrategyUse(strategy, component, success, latencyMs);

        return NextResponse.json({ success: true, data: { strategy, component, success, latencyMs } });
      }

      case "regulate_epistemic": {
        const { regulationEnabled, modelId, weight, reason } = body;

        // Toggle auto-regulation
        if (typeof regulationEnabled === "boolean") {
          engine.setRegulationEnabled(regulationEnabled);
          return NextResponse.json({ success: true, data: { regulationEnabled } });
        }

        // Manual weight adjustment
        if (modelId && typeof weight === "number") {
          const action = engine.setModelWeight(modelId, weight, reason);
          return NextResponse.json({ success: true, data: { action } });
        }

        // Reset all weights
        if (modelId === "*" && !weight) {
          const action = engine.resetAllWeights(reason);
          return NextResponse.json({ success: true, data: { action } });
        }

        // Enable a disabled model
        if (modelId && weight === undefined) {
          const action = engine.enableEpistemicModel(modelId, reason);
          return NextResponse.json({ success: true, data: { action } });
        }

        return NextResponse.json(
          { success: false, error: "Missing required parameters for regulate_epistemic. Provide: {regulationEnabled: boolean} or {modelId, weight?, reason?}" },
          { status: 400 }
        );
      }

      case "stress_test": {
        const { testType } = body;
        if (!testType || !["correlation_stress", "false_consensus", "extreme_divergence"].includes(testType)) {
          return NextResponse.json(
            { success: false, error: "Missing or invalid testType. Must be one of: correlation_stress, false_consensus, extreme_divergence" },
            { status: 400 }
          );
        }

        const result = engine.runStressTest(testType as "correlation_stress" | "false_consensus" | "extreme_divergence");
        return NextResponse.json({ success: true, data: result });
      }
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    runtimeLog("error", `POST /api/platform/intelligence failed: ${message}`, {
      component: "IntelligenceAPI",
    });
    return NextResponse.json(
      { success: false, error: message },
      { status: 500 }
    );
  }
}
