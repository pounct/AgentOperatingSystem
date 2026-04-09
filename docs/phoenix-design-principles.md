# Phoenix Design Principles
# The 12 Laws that must remain true even if all code changes

These are not implementation rules.

They are structural laws derived from runtime architecture failures observed across agent systems, distributed runtimes and orchestration platforms.

If these principles remain true,
Phoenix remains stable regardless of evolution.

If they are violated,
architecture decay begins.

------------------------------------------------------------

# PRINCIPLE 1 — Single Authority Principle

A system must have exactly one authority for state mutation.

In Phoenix:

ExecutionOutcome → applyOutcome() → state change

Never:

Multiple mutation paths.

Why:

Multiple authorities create logical race conditions.

Test:

Can execution state change without ExecutionOutcome?

If yes → violation.

------------------------------------------------------------

# PRINCIPLE 2 — Decision Separation Principle

The system that decides must not be the system that executes.

In Phoenix:

Policies decide.
Execution runs.

Never:

Execution deciding policy.

Why:

Mixing these creates hidden coupling.

Test:

Can execution continue if all policies removed?

Must be YES.

------------------------------------------------------------

# PRINCIPLE 3 — Capability Neutrality Principle

Execution must not know what capabilities exist.

Execution coordinates work.

Capabilities provide power.

Why:

Otherwise every new capability changes execution.

Test:

Add capability without modifying engine.

Must be YES.

------------------------------------------------------------

# PRINCIPLE 4 — Policy Blindness Principle

Policies must never know implementation details.

Policies see:

cost
time
resources
outcomes

Policies never see:

tool names
providers
classes

Why:

Policies must survive capability evolution.

Test:

Replace tool provider without policy change.

Must be YES.

------------------------------------------------------------

# PRINCIPLE 5 — Infrastructure Meaninglessness Principle

Infrastructure provides data, never meaning.

Meaning lives in:

Execution
Policies
Capabilities

Never in:

State store
Telemetry
Events

Why:

Meaning in infrastructure creates invisible coupling.

Test:

Can infrastructure be replaced without behavior change?

Must be YES.

------------------------------------------------------------

# PRINCIPLE 6 — Proposal Over Mutation Principle

Components propose changes.

Only the runtime applies them.

Pattern:

Phase → propose
Policy → constrain
Engine → decide
Runtime → apply

Why:

Prevents mutation chaos.

Test:

Do phases mutate state directly?

Must be NO.

------------------------------------------------------------

# PRINCIPLE 7 — Boring Execution Principle

Execution must remain simple while everything else grows.

Execution complexity is architectural debt.

Power must accumulate in:

Capabilities
Policies

Not execution.

Why:

Execution complexity grows exponentially.

Test:

Does execution logic grow faster than capabilities?

If yes → danger.

------------------------------------------------------------

# PRINCIPLE 8 — Replaceability Principle

Every capability must be replaceable.

Memory.
LLM.
Tools.
Providers.

Why:

Vendor lock creates architecture lock.

Test:

Swap provider without touching:

Engine
Policies
Phases

Must be YES.

------------------------------------------------------------

# PRINCIPLE 9 — Capability Isolation Principle

Capabilities must not depend on each other directly.

All interaction goes through:

Kernel
Execution
Contracts

Never:

Memory → Tool
Tool → Memory

Why:

Cross dependencies create exponential complexity.

Test:

Remove one capability without modifying others.

Must be YES.

------------------------------------------------------------

# PRINCIPLE 10 — Observability Without Control Principle

Observability informs decisions.

It never makes decisions.

Telemetry feeds policies.

Never:

Telemetry triggering execution changes.

Why:

Otherwise metrics become hidden governance.

Test:

Remove telemetry.

Does execution logic change?

Must be NO.

------------------------------------------------------------

# PRINCIPLE 11 — Evolution Order Principle

Architecture must evolve before features.

Correct:

Structure → Feature becomes easy

Wrong:

Feature → Structure patched later

Why:

Patching creates permanent complexity.

Test:

Is this feature hard because structure missing?

If yes:

Structure first.

------------------------------------------------------------

# PRINCIPLE 12 — Structural Integrity Over Speed

Architecture integrity always wins over feature speed.

Because:

Features cost months.

Architecture mistakes cost years.

This is the Prime Directive.

Test:

Does this change increase coupling?

If yes:

Reject or redesign.

------------------------------------------------------------

# The Phoenix Prime Directive

If only one rule survives, it must be this:

Nothing is allowed to increase coupling between:

Execution
Decision
Capabilities
Infrastructure

Layer separation is survival.

------------------------------------------------------------

# The Long-Term Runtime Law

All runtimes fail the same way:

They become easier to modify locally
and harder to modify globally.

Phoenix must remain:

Hard locally.
Easy globally.

Meaning:

Changes require discipline,
but evolution remains possible.

------------------------------------------------------------

# The Phoenix Architect Question

Before merging any change ask:

Does this increase power?
Or does it increase coupling?

Only power scales.

Coupling compounds.

------------------------------------------------------------

# Final Law

If Phoenix ever becomes hard to reason about,
it means someone optimized convenience
over structure.

Structure must always win.

END OF FILE
