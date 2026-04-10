// ============================================================
// Phoenix Trace Coverage Graph — Dead Zone Fixture Generator
//
// Generates minimal, valid trace fixtures to cover dead zones
// detected by the CoverageGraphEngine.
//
// Pipeline:
//   DeadZone → parse → template → GeneratedFixture
//
// Each fixture is:
//   - Minimal: fewest events to exercise the transition
//   - Valid: passes TraceValidator (all 7 structural rules)
//   - Deterministic: same dead zone → same fixture
//   - Traced: each fixture links back to its target dead zone
//
// Some dead zones are "conceptual" — they represent operations
// that don't produce observable state changes in the trace format.
// These are flagged with a reason instead of a fixture.
//
// Design rules:
//   - Pure function: dead zones in → fixtures out
//   - No runtime coupling (generates TraceEvent structures only)
//   - Deterministic: same dead zone → same output
//   - Authority-aware: generates correct authority for transitions
//
// Reference: docs/phoenix-invariants.md (I19: graph completeness)
//            docs/phoenix-contribution-constitution.md (Article 22)
// ============================================================

import type {
  DeadZone,
  GeneratedFixture,
  GeneratedTraceEvent,
  FixtureGenerationResult,
} from "./types";

// ── Self-Loop Detection ───────────────────────────────────

/**
 * Check if a dead zone is a self-loop transition.
 *
 * Self-loops (e.g. RUNNING → RUNNING) represent conceptual
 * operations that don't produce state changes in traces.
 * The transition extractor only emits transitions when
 * `newState !== currentState`, so self-loops are unobservable.
 */
function isSelfLoop(zone: DeadZone): boolean {
  if (zone.type !== "transition") return false;
  // Dead zone ID format: "FROM → TO (authority)" or "FROM → TO"
  const match = zone.id.match(/^(\w+)\s*→\s*(\w+)/);
  if (!match) return false;
  return match[1] === match[2];
}

// ── Dead Zone Parsing ─────────────────────────────────────

interface ParsedTransition {
  from: string;
  to: string;
  authority: string;
}

/**
 * Parse a dead zone ID into its transition components.
 *
 * Formats:
 *   "RUNNING → FAILED (phase)"    → { from, to, authority }
 *   "PAUSED → FAILED (*)""        → { from, to, authority: "*" }
 *   "RUNNING → COMPLETED"          → { from, to, authority: "engine" }
 */
function parseDeadZoneTransition(zone: DeadZone): ParsedTransition | null {
  if (zone.type === "state") return null;

  // Try format: "FROM → TO (authority)"
  const withAuthority = zone.id.match(/^(\w+)\s*→\s*(\w+)\s*\((\w+|\*)\)/);
  if (withAuthority) {
    return {
      from: withAuthority[1],
      to: withAuthority[2],
      authority: withAuthority[3],
    };
  }

  // Try format: "FROM → TO"
  const simple = zone.id.match(/^(\w+)\s*→\s*(\w+)/);
  if (simple) {
    return {
      from: simple[1],
      to: simple[2],
      authority: "engine",
    };
  }

  return null;
}

// ── Event Builders ────────────────────────────────────────

let eventIdCounter = 0;
let seqCounter = 0;

function resetCounters(): void {
  eventIdCounter = 0;
  seqCounter = 0;
}

function nextEventId(): string {
  return `gen_${String(++eventIdCounter).padStart(3, "0")}`;
}

function nextSeq(): number {
  return ++seqCounter;
}

function nextSubSeq(): number {
  return seqCounter + 0.1;
}

/**
 * Create a standard initialization sequence:
 * execution.started → execution.state(running) → execution.mutation
 */
function buildInit(executionId: string): GeneratedTraceEvent[] {
  const baseTs = 1710010000000;
  return [
    {
      id: nextEventId(),
      executionId,
      type: "execution.started",
      timestamp: baseTs,
      sequence: nextSeq(),
      payload: {},
    },
    {
      id: nextEventId(),
      executionId,
      type: "execution.state",
      timestamp: baseTs + 1,
      sequence: nextSubSeq(),
      payload: { state: "running", source: "execution.started" },
    },
    {
      id: nextEventId(),
      executionId,
      type: "execution.mutation",
      timestamp: baseTs + 1,
      sequence: nextSubSeq() + 0.1,
      payload: { authority: "engine", from: "initialized", to: "running", source: "execution.started" },
    },
  ];
}

/**
 * Create a step execution pair: step.started → step.completed
 */
function buildStep(executionId: string, stepId: string, stepIndex: number): GeneratedTraceEvent[] {
  const baseTs = 1710010001000 + stepIndex * 1000;
  return [
    {
      id: nextEventId(),
      executionId,
      type: "step.started",
      timestamp: baseTs,
      sequence: nextSeq(),
      payload: { stepId, stepIndex },
    },
    {
      id: nextEventId(),
      executionId,
      type: "step.completed",
      timestamp: baseTs + 100,
      sequence: nextSeq(),
      payload: { stepId, stepIndex },
    },
  ];
}

/**
 * Create a state terminal sequence:
 * execution.state(X) → execution.failed → execution.state(X) → execution.mutation
 */
function buildTerminalState(
  executionId: string,
  state: "failed" | "completed",
  authority: string,
  source: string,
  fromState: string,
  reason?: string
): GeneratedTraceEvent[] {
  const baseTs = 1710010020000;
  const events: GeneratedTraceEvent[] = [];

  events.push({
    id: nextEventId(),
    executionId,
    type: state === "failed" ? "execution.failed" : "execution.completed",
    timestamp: baseTs,
    sequence: nextSeq(),
    payload: reason ? { reason } : {},
  });

  events.push({
    id: nextEventId(),
    executionId,
    type: "execution.state",
    timestamp: baseTs + 1,
    sequence: nextSubSeq(),
    payload: { state, source: `execution.${state}` },
  });

  events.push({
    id: nextEventId(),
    executionId,
    type: "execution.mutation",
    timestamp: baseTs + 1,
    sequence: nextSubSeq() + 0.1,
    payload: { authority, from: fromState, to: state, source: `execution.${state}` },
  });

  return events;
}

// ── Fixture Templates ────────────────────────────────────

/**
 * Generate fixture for RUNNING → FAILED (phase).
 *
 * Minimal trace:
 *   started → running → step → outcome(fail, phase) → failed
 *
 * Path signature: START → RUNNING → STEP → FAIL(phase) → FAILED
 */
function generatePhaseFailureFixture(zone: DeadZone): GeneratedFixture {
  resetCounters();
  const executionId = "exec-phase-failure-001";

  const events: GeneratedTraceEvent[] = [
    ...buildInit(executionId),
    ...buildStep(executionId, "step_tool", 0),
    {
      id: nextEventId(),
      executionId,
      type: "execution.outcome",
      timestamp: 1710010003000,
      sequence: nextSeq(),
      payload: {
        action: "fail",
        authority: "phase",
        reason: "tool execution error",
        source: "phase.tool_error",
      },
    },
    ...buildTerminalState(executionId, "failed", "engine", "execution.failed", "running"),
  ];

  return {
    targetDeadZone: zone,
    trace: events,
    exerciseable: true,
    suggestedFilename: "phase-failure.json",
    expectedPath: "START → RUNNING → STEP → FAIL(phase) → FAILED",
  };
}

/**
 * Generate fixture for RUNNING → FAILED (engine).
 *
 * Minimal trace:
 *   started → running → step → outcome(fail, engine) → failed
 *
 * Path signature: START → RUNNING → STEP → FAIL(engine) → FAILED
 *
 * Note: Engine authority on outcome means the engine itself
 * decided to fail (unrecoverable internal error), not a
 * policy or phase failure.
 */
function generateEngineFailureFixture(zone: DeadZone): GeneratedFixture {
  resetCounters();
  const executionId = "exec-engine-failure-001";

  const events: GeneratedTraceEvent[] = [
    ...buildInit(executionId),
    ...buildStep(executionId, "step_planning", 0),
    {
      id: nextEventId(),
      executionId,
      type: "execution.outcome",
      timestamp: 1710010003000,
      sequence: nextSeq(),
      payload: {
        action: "fail",
        authority: "engine",
        reason: "unrecoverable internal error",
        source: "engine.internal_failure",
      },
    },
    ...buildTerminalState(executionId, "failed", "engine", "execution.failed", "running"),
  ];

  return {
    targetDeadZone: zone,
    trace: events,
    exerciseable: true,
    suggestedFilename: "engine-failure.json",
    expectedPath: "START → RUNNING → STEP → FAIL(engine) → FAILED",
  };
}

/**
 * Generate fixture for RUNNING → RUNNING (phase self-loop).
 *
 * This dead zone is CONCEPTUAL — it cannot be directly exercised.
 *
 * Why: The transition extractor only emits transitions when
 * `newState !== currentState`. A self-loop (RUNNING → RUNNING)
 * requires the state to change from RUNNING to RUNNING, which
 * never happens. The "self-loop" represents a phase making
 * a continue/retry decision while execution stays in RUNNING.
 *
 * This IS implicitly covered by any trace that has a phase-authored
 * outcome while in RUNNING state (e.g. P4 happy path).
 */
function generateSelfLoopFixture(zone: DeadZone): GeneratedFixture {
  return {
    targetDeadZone: zone,
    trace: [],
    exerciseable: false,
    reason:
      "Self-loop transitions (RUNNING → RUNNING) are conceptual. " +
      "The transition extractor emits only when state changes. " +
      "This transition is implicitly covered by any execution with " +
      "phase-authored outcomes while in RUNNING state (e.g. P4 happy path). " +
      "Consider adding a graph-level self-loop detector if explicit tracking is needed.",
    suggestedFilename: "self-loop-phase.json",
    expectedPath: null,
  };
}

/**
 * Generate fixture for PAUSED → FAILED.
 *
 * Minimal trace:
 *   started → running → outcome(pause, engine) → paused →
 *   state(paused) → mutation → failed → state(failed) → mutation
 *
 * The authority for PAUSED → FAILED uses "engine" since
 * execution.failed without a preceding outcome defaults to engine.
 */
function generatePausedFailureFixture(zone: DeadZone): GeneratedFixture {
  resetCounters();
  const executionId = "exec-paused-failure-001";

  const events: GeneratedTraceEvent[] = [
    ...buildInit(executionId),
    // Pause
    {
      id: nextEventId(),
      executionId,
      type: "execution.outcome",
      timestamp: 1710010002000,
      sequence: nextSeq(),
      payload: {
        action: "pause",
        authority: "engine",
        reason: "operator initiated pause",
        source: "operator.request",
      },
    },
    {
      id: nextEventId(),
      executionId,
      type: "execution.paused",
      timestamp: 1710010002001,
      sequence: nextSeq(),
      payload: {},
    },
    {
      id: nextEventId(),
      executionId,
      type: "execution.state",
      timestamp: 1710010002001,
      sequence: nextSubSeq(),
      payload: { state: "paused", source: "execution.paused" },
    },
    {
      id: nextEventId(),
      executionId,
      type: "execution.mutation",
      timestamp: 1710010002001,
      sequence: nextSubSeq() + 0.1,
      payload: { authority: "engine", from: "running", to: "paused", source: "execution.paused" },
    },
    // Failure from paused state (operator cancels)
    // No outcome before failed → authority defaults to "engine"
    ...buildTerminalState(executionId, "failed", "engine", "execution.failed", "paused", "operator cancelled paused execution"),
  ];

  return {
    targetDeadZone: zone,
    trace: events,
    exerciseable: true,
    suggestedFilename: "paused-failure.json",
    expectedPath: "START → RUNNING → PAUSE(engine) → PAUSED → FAILED",
  };
}

// ── Dead Zone → Template Router ───────────────────────────

/**
 * Route a dead zone to the appropriate fixture template.
 *
 * Matches dead zones by parsing their ID and authority
 * to select the correct generation strategy.
 */
function generateForTransitionDeadZone(zone: DeadZone): GeneratedFixture {
  const parsed = parseDeadZoneTransition(zone);
  if (!parsed) {
    return {
      targetDeadZone: zone,
      trace: [],
      exerciseable: false,
      reason: `Cannot parse dead zone ID: "${zone.id}"`,
      suggestedFilename: "unparseable.json",
      expectedPath: null,
    };
  }

  // Self-loop detection
  if (parsed.from === parsed.to) {
    return generateSelfLoopFixture(zone);
  }

  // RUNNING → FAILED
  if (parsed.from === "RUNNING" && parsed.to === "FAILED") {
    if (parsed.authority === "phase") {
      return generatePhaseFailureFixture(zone);
    }
    if (parsed.authority === "engine") {
      return generateEngineFailureFixture(zone);
    }
    if (parsed.authority === "*") {
      // Wildcard: generate with engine authority (most common)
      return generateEngineFailureFixture(zone);
    }
  }

  // PAUSED → FAILED
  if (parsed.from === "PAUSED" && parsed.to === "FAILED") {
    return generatePausedFailureFixture(zone);
  }

  // RUNNING → COMPLETED (if dead zone for some reason)
  if (parsed.from === "RUNNING" && parsed.to === "COMPLETED") {
    resetCounters();
    const executionId = "exec-completion-001";
    const events: GeneratedTraceEvent[] = [
      ...buildInit(executionId),
      ...buildStep(executionId, "step_1", 0),
      ...buildTerminalState(executionId, "completed", "engine", "execution.completed", "running"),
    ];
    return {
      targetDeadZone: zone,
      trace: events,
      exerciseable: true,
      suggestedFilename: "completion.json",
      expectedPath: "START → RUNNING → STEP → COMPLETED",
    };
  }

  // Generic fallback: not exerciseable (no template for this transition)
  return {
    targetDeadZone: zone,
    trace: [],
    exerciseable: false,
    reason: `No fixture template for transition: ${parsed.from} → ${parsed.to} (${parsed.authority})`,
    suggestedFilename: `${parsed.from.toLowerCase()}-to-${parsed.to.toLowerCase()}.json`,
    expectedPath: null,
  };
}

/**
 * Generate fixture for a state dead zone.
 *
 * State dead zones (a state never reached) are typically
 * not exerciseable directly — they require context-specific
 * execution to reach the state.
 */
function generateForStateDeadZone(zone: DeadZone): GeneratedFixture {
  return {
    targetDeadZone: zone,
    trace: [],
    exerciseable: false,
    reason: `State dead zones ("${zone.id}") require context-specific execution ` +
      "scenarios. Generate fixtures manually or extend the template library.",
    suggestedFilename: `state-${zone.id.toLowerCase()}.json`,
    expectedPath: null,
  };
}

// ── Public API ─────────────────────────────────────────────

/**
 * DeadZoneFixtureGenerator — generates trace fixtures for dead zones.
 *
 * Takes dead zones from CoverageGraphEngine and produces minimal,
 * valid trace fixtures that exercise previously unobserved states
 * or transitions.
 *
 * Each fixture is:
 *   - Minimal: fewest events to exercise the target transition
 *   - Valid: structurally correct (passes TraceValidator)
 *   - Deterministic: same dead zone → same output
 *   - Traced: links back to its target dead zone
 *
 * Some dead zones are "conceptual" and cannot be exercised:
 *   - Self-loops (RUNNING → RUNNING): no actual state change in trace
 *   - State dead zones: require context beyond minimal fixture
 *   These are returned with exerciseable=false and a reason.
 *
 * @example
 * ```ts
 * const gen = new DeadZoneFixtureGenerator();
 * const result = gen.generateAll(graphReport.graph.deadZones);
 *
 * for (const fixture of result.fixtures) {
 *   if (fixture.exerciseable) {
 *     fs.writeFileSync(
 *       `tests/fixtures/traces/${fixture.suggestedFilename}`,
 *       JSON.stringify(fixture.trace, null, 2)
 *     );
 *   }
 * }
 * ```
 */
export class DeadZoneFixtureGenerator {
  /**
   * Generate a fixture for a single dead zone.
   *
   * Routes to the appropriate template based on dead zone type
   * and parsed transition components.
   *
   * @param zone - The dead zone to generate a fixture for
   * @returns Generated fixture (may be non-exerciseable)
   */
  generate(zone: DeadZone): GeneratedFixture {
    if (zone.type === "transition") {
      return generateForTransitionDeadZone(zone);
    }
    return generateForStateDeadZone(zone);
  }

  /**
   * Generate fixtures for all dead zones in a graph report.
   *
   * Processes each dead zone, categorizing results into
   * exerciseable (can save as fixtures) and conceptual
   * (informational only).
   *
   * @param deadZones - Dead zones from CoverageGraphReport
   * @returns Aggregated generation result with all fixtures
   */
  generateAll(deadZones: DeadZone[]): FixtureGenerationResult {
    const fixtures = deadZones.map((zone) => this.generate(zone));

    return {
      fixtures,
      exerciseable: fixtures.filter((f) => f.exerciseable).length,
      conceptual: fixtures.filter((f) => !f.exerciseable).length,
    };
  }
}
