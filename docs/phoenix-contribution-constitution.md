# Phoenix Contribution Constitution
# Structural rules for evolving Phoenix without degrading it

Purpose:

Define how Phoenix is allowed to change.

Architecture rules protect the system.
Constitution rules protect the architecture.

Without this document:

Phoenix evolves by contributor opinion.

With it:

Phoenix evolves by structural law.

------------------------------------------------------------

# Article 1 — Architecture is law

Features do not override architecture.

If a feature requires breaking a principle:

Feature is wrong stage.
Not wrong architecture.

Correct response:

"Belongs to vXX evolution stage."

Never:

"Let's just make an exception."

Exceptions destroy runtimes slowly.

------------------------------------------------------------

# Article 2 — Structure before capability

Order of priority:

1 Architecture integrity
2 Determinism
3 Safety
4 Observability
5 Features

Features always last.

Why:

Features attract users.
Structure keeps them.

------------------------------------------------------------

# Article 3 — No architectural shortcuts

Forbidden phrases:

"Quick fix"
"Temporary exception"
"We fix later"

Technical debt allowed only if:

Documented.
Bounded.
Has removal trigger.

Otherwise:

Debt becomes architecture.

------------------------------------------------------------

# Article 4 — ADR required for structural change

Mandatory ADR if change affects:

Execution lifecycle
Engine structure
Policy model
Capability model
Layer boundaries
Mutation flow

No ADR:

No merge.

------------------------------------------------------------

# Article 5 — Principle violations require justification

If change violates principle:

Must include:

Why violation needed.
Why alternatives failed.
Sunset condition.

Otherwise:

Rejected.

Principles exist to prevent local optimizations
that damage global structure.

------------------------------------------------------------

# Article 6 — Fitness Functions are mandatory defense

New structural rule requires:

Fitness function if testable.

Rule:

If violation can be tested,
it must be tested.

Otherwise:

Principle becomes suggestion.

------------------------------------------------------------

# Article 7 — Capability isolation is sacred

Capabilities must never:

Mutate engine state.
Depend on other capabilities.
Know policy logic.

Why:

Capability coupling is the #1 runtime killer.

If violated:

System becomes framework instead of runtime.

------------------------------------------------------------

# Article 8 — Engine neutrality

Engine must not know:

LLM vendors.
Tool semantics.
Domain logic.

Engine only knows:

Lifecycle.
Outcomes.
Execution flow.

Why:

Neutral engines survive technology shifts.

------------------------------------------------------------

# Article 9 — Determinism over cleverness

Forbidden:

Hidden async mutation.
Implicit state transitions.
Non-reproducible flows.

Required:

Explicit transitions.
Auditable flow.
Replayable execution (future v13).

Predictable > Smart.

------------------------------------------------------------

# Article 10 — Version stage discipline

Phoenix evolves by structural stages.

Not by:

Feature pressure.
User request urgency.
Trend adoption.

Rule:

If dependency stage incomplete:

Next stage blocked.

Example:

Multi-agent before determinism = chaos.

Sequence matters.

------------------------------------------------------------

# Article 11 — Breaking changes require migration path

If architecture change breaks usage:

Must include:

Migration path.
Deprecation phase.
Compatibility window.

No migration:

No merge.

Runtime stability depends on trust.

------------------------------------------------------------

# Article 12 — Complexity must move inward

Bad evolution:

User complexity increases.

Good evolution:

Internal complexity increases.
External simplicity increases.

Rule:

Phoenix absorbs complexity.

Never exports it.

------------------------------------------------------------

# Article 13 — Observability is not optional

If new mechanism added:

Must answer:

How do we debug it?

If answer unclear:

Feature premature.

Undebuggable systems become abandoned systems.

------------------------------------------------------------

# Article 14 — Every layer has a boundary

If code crosses layers improperly:

Reject.

Layers exist to:

Limit damage radius.
Preserve reasoning ability.
Enable evolution.

No boundaries:

No architecture.

------------------------------------------------------------

# Article 15 — Refactor over patch

If change increases:

Conditionals
Coupling
Special cases

Must ask:

Is this a missing abstraction?

Phoenix grows by abstraction,
not accumulation.

------------------------------------------------------------

# Article 16 — Long-term stability beats short-term velocity

Phoenix goal:

10 years stability.

Not:

Fast iteration.

Tradeoff:

Slower merges.
Stronger system.

------------------------------------------------------------

# Article 17 — Contributor responsibility

Contributor must ask:

Does this increase entropy?

Entropy examples:

Hidden coupling
Implicit rules
Layer leaks
State mutation spread

Goal:

Leave system clearer than found.

------------------------------------------------------------

# Article 18 — Rejection is structural, not personal

PR rejection reasons:

Wrong layer.
Wrong stage.
Missing ADR.
Missing invariant.

Never:

Contributor competence.

Architecture review is structural review.

------------------------------------------------------------

# Article 19 — The Phoenix Prime Directive

If change makes system:

Harder to reason about

It is wrong.

Even if feature is useful.

Reason:

Complexity kills runtimes slowly.

------------------------------------------------------------

# Article 20 — The Survivability Rule

Phoenix must be understandable by:

Someone who did not build it.

If architecture requires original authors:

System is fragile.

Goal:

Self-explanatory structure.

------------------------------------------------------------

# Article 21 — Every behavior requires an expected path

If new execution behavior is introduced:

Must add corresponding entry to EXPECTED_PATHS.

Formal:

∀ new_behavior:
  EXPECTED_PATHS.must_contain(path_signature(new_behavior))

Why:

Coverage Index measures observed / expected.
Missing expected path = invisible gap.
Invisible gap = false confidence.

Without this rule:

- Feature passes CI
- Feature has untested execution path
- Nobody knows

Enforced by:

CoverageIndex (detects gaps)
CI Plugin (reports coverage)
I18 (coverage completeness invariant)

Consequence of violation:

Coverage ratio appears acceptable while critical paths are untested.
System becomes "correct by definition, not by reality."

Enforced by:

CoverageIndex (detects gaps)
CI Plugin (reports coverage)
I18 (coverage completeness invariant)

------------------------------------------------------------

# Article 22 — Every dead zone requires a fixture or a declaration

If CoverageGraphEngine detects a dead zone:

Either:

1. Generate a fixture that covers it (DeadZoneFixtureGenerator)
2. Declare it as conceptual with a reason

Formal:

∀ dead_zone ∈ graph_coverage:
  dead_zone ∈ exercised_transitions ∪ fixture_generated ∪ declared_conceptual

Why:

Dead zones are where systems break in production.
Undocumented dead zones = invisible structural risk.
The system must know what it hasn't tested.

Discipline:

Each fixture must trace back to its target dead zone.
Fixtures are not "extra tests" — they are answers to graph gaps.
Without this link: fixture is decoration, not evidence.

Enforced by:

DeadZoneFixtureGenerator (automated generation)
I19 (graph completeness invariant)
CI trace:generate command (detects and reports dead zones)

Consequence of violation:

Dead zones accumulate silently.
Production failures emerge from unexplored transitions.
Debugging becomes archaeology instead of engineering.

------------------------------------------------------------

# Article 23 — The Minimal Suite Discipline

The fixture suite must contain no redundant fixtures.

A fixture is redundant if removing it does not reduce coverage
on any dimension: transitions, states, or path signatures.

Formal:

∀ fixture ∈ suite:
  fixture ∈ essential ∨
  coverage(suite \ {fixture}) = coverage(suite)

Where essential means the fixture contributes at least one
unique coverage item not provided by any other fixture.

Why:

Redundant fixtures create:
- False confidence (suite looks larger than it is)
- Slower CI (processing unnecessary traces)
- Maintenance burden (updating fixtures that add nothing)
- Noise in coverage reports (inflated trace counts)

The fixture suite is not a collection.
It is a minimal spanning set over the coverage space.

Adding a fixture without adding coverage is entropy.
Removing a fixture without losing coverage is hygiene.

Enforced by:

TraceMinimizer (detects redundancy)
CI trace:minimize command (reports essential/redundant)
I20 (minimal suite invariant)

Consequence of violation:

Suite grows unboundedly with each new dead zone fix.
CI time increases linearly with fixture count.
Coverage numbers become misleading (high count, low information).
Contributors hesitate to remove "test files" even when redundant.

------------------------------------------------------------

# Article 24 — The Model Alignment Rule

The model must reflect reality. Not the other way around.

If a valid trace contains behavior not in the model:

Either:

1. The model is incomplete → update it
2. The behavior is a bug → fix the system

Never:

3. Ignore the observation
4. Silence the detector

Formal:

∀ observed_trace:
  path_signature ∈ expected_paths
  ∧ transitions ⊆ expected_transitions
  ∧ states ⊆ expected_states

Otherwise:

  MODEL_DRIFT_DETECTED
  → investigation required
  → model update OR system fix
  → never ignore

Why:

Coverage (I18) asks "is the model tested?"
Drift (I21) asks "is the model real?"

A system with 100% coverage but model drift is:
"Perfectly testing an incomplete model."

This is the most dangerous state because:
- High coverage creates false confidence
- The model becomes a self-referential echo chamber
- Tests pass but don't represent reality

The detector prevents this by checking the REVERSE direction:
not "what don't we test?" but "what don't we know we do?"

Severity:

- Unmodeled state → CRITICAL (new dimension of behavior)
- Unmodeled transition → HIGH (unmodeled state change)
- Unmodeled path → HIGH (unmodeled execution scenario)

Enforced by:

ModelDriftDetector (drift detection in CI)
I21 (model alignment invariant)

Discipline:

When drift is detected:

1. Determine if the behavior is legitimate
2. If legitimate: update EXPECTED_PATHS / EXPECTED_TRANSITIONS / EXPECTED_STATES
3. If illegitimate: investigate and fix the source of the unexpected behavior
4. If unsure: block merge until resolved

Consequence of violation:

The model slowly diverges from reality.
Coverage numbers become meaningless.
CI passes while the system behaves in ways nobody predicted.
Production incidents emerge from "unmodeled behavior."

------------------------------------------------------------

# Contribution Checklist

Before PR:

Does this violate a principle?
Does this require ADR?
Does this break a layer?
Is this correct evolution stage?
Is this deterministic?
Can this be tested?

If unsure:

Discussion first.

------------------------------------------------------------

# Review Checklist

Reviewer must verify:

Layer integrity.
Mutation discipline.
Capability isolation.
Principle alignment.
Fitness coverage.

Not:

Code style preference.

------------------------------------------------------------

# Amendment Rule

Constitution may change only if:

ADR created.
Principle impact evaluated.
Fitness updated.

Changing rules must be harder
than changing code.

------------------------------------------------------------

# Final Law

Phoenix must never depend on:

A person.
A company.
A model vendor.
A trend.

Only:

Structure.

Because:

Structure survives everything else.

END
