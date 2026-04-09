# Phoenix Architecture Decision Records (ADR)
# Decision memory for long-term architectural stability

Purpose:

Capture WHY architectural decisions were made.

Architecture without ADRs becomes folklore.
Architecture with ADRs becomes engineering.

Rule:

Every structural decision must have an ADR.

------------------------------------------------------------

# ADR Format

Each ADR must answer:

What decision was made?
Why it was needed?
What alternatives existed?
What tradeoffs were accepted?
When it can be reconsidered?

------------------------------------------------------------

# ADR Template

File naming:

ADR-XXX-short-name.md

Example:

ADR-001-single-mutation-gate.md

Template:

------------------------------------------------------------

Title:

ADR-XXX — Decision Name

Status:

Proposed | Accepted | Superseded | Deprecated

Context:

What problem existed?

Decision:

What was decided?

Consequences:

Positive:
Negative:
Tradeoffs:

Alternatives considered:

Option A:
Why rejected.

Option B:
Why rejected.

Trigger for reconsideration:

What must change for this to be revisited?

References:

Related principles.
Related fitness functions.
Related files.

------------------------------------------------------------

# Phoenix ADR Index

Core structural decisions:

ADR-001
Single mutation gate (ExecutionOutcome)

ADR-002
Decision / Execution separation

ADR-003
Layer architecture model

ADR-004
Policy purity rule

ADR-005
Capability isolation

ADR-006
Capability Kernel introduction (v11)

ADR-007
Deterministic execution requirement (v13)

ADR-008
Multi-agent execution model (v14)

ADR-009
Resource governance evolution (v15)

ADR-010
Distributed readiness (v16)

ADR-011
Capability sandboxing (v17)

ADR-012
Execution composition (v18)

ADR-013
Observability model (v19)

ADR-014
Industrial runtime boundary (v20)

------------------------------------------------------------

# Initial ADR Set (must exist)

Minimum ADRs Phoenix should have now:

ADR-001
Why applyOutcome is sole mutation gate.

ADR-002
Why policies cannot mutate state.

ADR-003
Why layers must remain separated.

ADR-004
Why engine must remain capability-neutral.

ADR-005
Why capabilities must remain isolated.

These explain 90% of architecture decisions.

------------------------------------------------------------

# Example ADR

ADR-001 — Single Mutation Gate

Status:

Accepted

Context:

Multiple components could change execution state.
This creates logical race conditions and inconsistent lifecycle transitions.

Decision:

All state mutations must occur through ExecutionOutcome applied by applyOutcome().

No other component may mutate execution state.

Consequences:

Positive:

Deterministic lifecycle.
Clear audit trail.
No mutation ambiguity.

Negative:

Slightly more boilerplate.
Requires outcome creation.

Tradeoff:

Complexity moved from mutation points to decision normalization.

Alternatives considered:

Direct mutation from phases.

Rejected:

Creates hidden state transitions.

Policy direct mutation.

Rejected:

Breaks separation of concerns.

Trigger for reconsideration:

If Phoenix moves to event sourcing model.

References:

Design Principle #1
Fitness Function #2
engine.ts applyOutcome()

------------------------------------------------------------

# ADR Lifecycle Rules

ADR never deleted.

If obsolete:

Mark:

Superseded by ADR-XXX

Why:

Decision history matters.

------------------------------------------------------------

# When ADR is required

ADR required if change affects:

Engine structure
Policy model
Execution lifecycle
Capability model
Layer boundaries

Not required for:

Bug fixes.
Internal refactors.
Non-structural improvements.

------------------------------------------------------------

# ADR Review Rule

Architecture PR checklist:

Does this change architecture?

If YES:

ADR required before merge.

------------------------------------------------------------

# ADR Quality Rule

Bad ADR:

"We chose X because it felt right."

Good ADR:

"We chose X because Y constraint required Z tradeoff."

------------------------------------------------------------

# ADR Time Horizon Rule

Good ADR remains valid:

2–5 years.

If shorter:

Decision probably tactical.

------------------------------------------------------------

# The Most Important ADR Question

Every ADR must answer:

What future problem does this prevent?

Not:

What current problem it solves.

------------------------------------------------------------

# ADR and Fitness Function Connection

Ideal pattern:

Decision →
Principle →
Fitness function →
ADR

Meaning:

ADR explains WHY rule exists.
Fitness enforces rule exists.

------------------------------------------------------------

# Phoenix Knowledge Preservation Model

Phoenix knowledge layers:

Code:
What exists.

Docs:
How it works.

Principles:
What must remain true.

Fitness:
What cannot break.

ADR:
Why it is this way.

Remove ADR:

Future devs repeat past mistakes.

------------------------------------------------------------

# The Phoenix Memory Rule

Phoenix must remember decisions,
not just code.

Because:

Code shows result.

ADR shows reasoning.

Reasoning prevents regression.

------------------------------------------------------------

# Final Rule

If someone asks:

"Why is Phoenix built this way?"

The answer must exist in ADR.

Not in someone's memory.

END OF FILE
