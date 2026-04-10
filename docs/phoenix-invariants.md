# Phoenix Invariant Catalog
# Non-negotiable truths of the system

Purpose:

Define conditions that must ALWAYS be true.

If an invariant is broken:

System is in invalid state.

Invariants are not guidelines.
They are binary conditions.

------------------------------------------------------------

# I1 — Single Execution Authority

Only the Engine may apply lifecycle transitions.

Formal:

No component except engine may call:
- failExecution()
- pauseExecution()
- completeExecution()
- resumeExecution()

Implication:

All decisions must pass through applyOutcome().

Violation symptom:

Multiple components mutating execution state.

------------------------------------------------------------

# I2 — applyOutcome is the sole mutation gate

All lifecycle changes MUST go through applyOutcome().

Formal:

∀ state_transition:
  must_be_triggered_by(applyOutcome)

Violation symptom:

Hidden mutations bypassing audit trail.

------------------------------------------------------------

# I3 — Policies are read-only

Policies must never mutate execution state.

Formal:

policies/*
  must_not_call:
    executionLifecycle.*
    stepManager.*
    store.update()

Allowed:

executionState.get()

Violation symptom:

Policy side-effects.

------------------------------------------------------------

# I4 — Phases do not enforce decisions (v10.x)

Phases may propose but not enforce global outcomes.

Formal:

Phase → PhaseResult
Engine → ExecutionOutcome → applyOutcome

Violation symptom:

Phases triggering lifecycle transitions directly.

------------------------------------------------------------

# I5 — Engine is provider-agnostic

Engine must not depend on:

- LLM providers
- Tool implementations
- Domain logic

Formal:

engine/*
  must_not_import:
    providers/*
    tools/*
    capabilities/*

Violation symptom:

Engine tied to vendor or capability.

------------------------------------------------------------

# I6 — Capability isolation

Capabilities must not depend on each other.

Formal:

capabilities/A must_not_import capabilities/B

Interaction via kernel only (v11+).

Violation symptom:

Cross-capability coupling.

------------------------------------------------------------

# I7 — Decision normalization

All decisions must become ExecutionOutcome.

Formal:

∀ decision_source:
  must_be_adapted_to ExecutionOutcome

Violation symptom:

Multiple decision formats in engine.

------------------------------------------------------------

# I8 — Deterministic execution flow

Given same inputs, execution path must be reproducible.

Formal:

f(input, state) → deterministic outcome

Violation symptom:

Non-reproducible behavior.

------------------------------------------------------------

# I9 — Observability completeness

Every decision must be journaled.

Formal:

∀ outcome:
  journal(entry)

Violation symptom:

Silent failures.

------------------------------------------------------------

# I10 — Layer boundaries enforced

No upward or cross-layer imports.

Formal:

control → engine allowed
engine → control forbidden

policies → capabilities forbidden
capabilities → policies forbidden

Violation symptom:

Layer leakage.

------------------------------------------------------------

# I11 — Control plane never mutates directly

Controller produces outcomes.
Engine applies them.

Formal:

controller/*
  must_not_call lifecycle methods directly

Violation symptom:

Bypassing engine authority.

------------------------------------------------------------

# I12 — Scheduler does not execute logic

Scheduler decides WHEN, never WHAT.

Formal:

scheduler/*
  must_not_call:
    pipeline.run()
    brain.*

Violation symptom:

Scheduler becoming orchestrator.

------------------------------------------------------------

# I13 — No implicit state transitions

All transitions must be explicit and observable.

Violation symptom:

State changes without journal.

------------------------------------------------------------

# I14 — First-deny-wins policy evaluation

PolicyManager stops at first deny.

Formal:

∀ policies:
  first(deny) → stop

Violation symptom:

Conflicting policy outcomes.

------------------------------------------------------------

# I15 — System must remain inspectable

At any time, must be able to answer:

- Why did this execution stop?
- Who decided?
- What rule triggered?

Violation symptom:

Unexplainable behavior.

------------------------------------------------------------

# I16 — Trace validity invariant

Every execution must produce a valid trace.

An invalid trace invalidates the execution.

Formal:

execution_valid ⇔ trace_valid(trace(execution))

Where trace_valid is enforced by TraceValidator.

Implication:

- Bug invisible → impossible
- Silent corruption → impossible
- Unexplained state → impossible

Violation symptom:

TraceValidator reports errors.

Enforced by:

TraceValidator (structural proof engine)
Trace Spec (docs/phoenix-execution-trace-spec.md)

------------------------------------------------------------

# I17 — Trace determinism invariant

For a given journal J, trace extraction is deterministic and idempotent.

Formal:

∀ J: trace(J) = trace(J)

Implication:

Same journal always produces same trace.
Replay always produces same result.
Snapshot testing is meaningful.

Without this invariant:

Replay is non-deterministic.
Debugging depends on luck.

Enforced by:

TraceExtractor (deterministic mapping)
ReplayEngine (pure function, no side effects)

------------------------------------------------------------

# I18 — Coverage completeness invariant

Every observable execution path is either covered by a valid trace, or explicitly declared as a gap.

The execution model must never contain undocumented behaviors.

Formal:

∀ path ∈ execution_model:
  path ∈ covered_paths ∪ declared_gaps

Implication:

- Undiscovered path → impossible (model is exhaustive)
- Forgotten path → detected as gap
- "We think it works" → replaced by "we measured it"

Critical property:

Coverage is computed ONLY on valid traces.
Therefore: Coverage ⊂ Valid Execution.
An invalid trace never inflates coverage.

Violation symptom:

New behavior added without corresponding expected path.
CI passes but model has untested execution paths.

Enforced by:

CoverageIndex (completeness measurement)
EXPECTED_PATHS (manual curation — v1)
Constitution Article 21 (new behavior → new expected path)

Danger:

EXPECTED_PATHS is manual. If a path is forgotten, the system is
"correct by definition, not by reality." The discipline rule
(Constitution Article 21) mitigates this risk.

------------------------------------------------------------

# I19 — Graph completeness invariant

Every state and transition in the execution state machine
is either observed in a valid trace, or explicitly declared
as a dead zone.

Formal:

∀ state ∈ state_machine:
  state ∈ visited_states ∪ declared_dead

∀ transition ∈ transition_set:
  transition ∈ exercised_transitions ∪ declared_dead

Implication:

- Dead state → detected (state never reached)
- Dead transition → detected (edge never exercised)
- Silent branch → impossible (graph is exhaustive)

Critical difference from I18:

I18 measures complete execution scenarios (paths).
I19 measures atomic transitions (edges).
A path may be covered while its constituent transitions
reveal dead zones that path coverage misses.

Example:

Path "START → RUNNING → FAILED" may cover RUNNING → FAILED
but never distinguish policy vs phase vs engine authority.
Graph coverage catches this granularity.

Enforced by:

CoverageGraphEngine (state + transition analysis)
EXPECTED_TRANSITIONS (manual curation — v1)
EXPECTED_STATES (state machine definition)

Danger:

Same as I18: manual curation can miss transitions.
Mitigated by Constitution Article 21 and the fact that
graph coverage decomposes paths into smaller, more testable units.

------------------------------------------------------------

# I20 — Minimal suite invariant

The fixture suite must be a minimal spanning set over the coverage space.

Every fixture must contribute at least one unique coverage item
that no other fixture provides.

Formal:

∀ fixture ∈ suite:
  ∃ item ∈ {transitions, paths, states}:
    item ∈ coverage(fixture) ∧
    item ∉ ⋃ coverage(suite \ {fixture})

Implication:

- No fixture exists without purpose
- Suite size equals essential coverage items (not more)
- Adding a fixture that duplicates existing coverage is entropy
- Removing a fixture that has unique coverage is degradation

Critical property:

The minimal suite preserves EXACTLY the same coverage as the full suite.
Redundancy removal never reduces coverage.

Without this invariant:

Suite grows unboundedly with each dead zone fix.
CI time increases. Coverage numbers become misleading.
"100 traces" sounds better than "5 essential, 95 redundant."

Enforced by:

TraceMinimizer (redundancy detection)
Constitution Article 23 (minimal suite discipline)

------------------------------------------------------------

# I21 — Model alignment invariant

Every observed behavior must be predicted by the model.

If a valid trace contains a path, transition, or state
not in the expected set, the model is INCOMPLETE.

Formal:

∀ observed_trace:
  path_signature ∈ expected_paths
  ∧ transitions ⊆ expected_transitions
  ∧ states ⊆ expected_states

Direction:

I18 (coverage) asks: expected → observed (is the model tested?)
I21 (alignment) asks: observed → expected (is the model complete?)

These are ORTHOGONAL. A system can have:
- High coverage, high drift: testing an incomplete model
- Low coverage, low drift: model is accurate but untested
- High coverage, low drift: ideal state
- Low coverage, high drift: worst state

Critical insight:

Coverage measures CONFIDENCE in the model.
Drift measures ACCURACY of the model.

A system with 100% coverage but model drift is:
"Perfectly testing an incomplete model."

This is the most dangerous state because the false confidence
from high coverage masks the fact that the model doesn't
represent reality.

Implication:

- New behavior not in model → detected immediately
- Model becomes the reference → validated against reality
- "We think it works" → replaced by "we measured both directions"

Severity:

- State drift: CRITICAL (new dimension of behavior)
- Transition drift: HIGH (unmodeled state change)
- Path drift: HIGH (unmodeled execution scenario)

Enforced by:

ModelDriftDetector (drift detection)
Constitution Article 24 (model alignment discipline)

------------------------------------------------------------

# Invariant Enforcement

Each invariant must map to:

- Fitness function (if testable)
- ADR (origin)
- Principle (justification)

If invariant cannot be tested:

Must be documented with reason.

------------------------------------------------------------

# Final Rule

If invariant is broken:

System correctness is undefined.

Fix invariant.
Not symptom.

END
