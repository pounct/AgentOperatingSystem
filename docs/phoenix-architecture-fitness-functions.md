# Phoenix Architecture Fitness Functions
# Structural tests that protect architecture integrity

Goal:

Turn architecture principles into CI-enforced constraints.

Definition:

A fitness function is a test that fails when architectural rules are violated.

These tests do NOT test features.

They test structure.

If a fitness test fails:
Architecture regression happened.

------------------------------------------------------------

# Fitness Function #1 — Layer Dependency Rule

Principle protected:
Layer separation principle.

Rule:

Execution may depend on:
Decision
Capability
Infrastructure

Decision may depend on:
Infrastructure (read only)

Capability may depend on:
Infrastructure

Infrastructure depends on:
Nothing.

Forbidden:

Decision → Capability
Infrastructure → Execution
Capability → Decision

Test implementation idea:

Static import scan.

Example (ts):

Fail if:

src/policies/*
imports from:
src/capabilities/*

CI test:

grep -r "capabilities" src/policies && exit 1

Better:

dependency-cruiser
madge
eslint boundaries plugin

Exit condition:

No forbidden imports.

------------------------------------------------------------

# Fitness Function #2 — Single Mutation Gate

Principle protected:

Single Authority Principle.

Rule:

executionState.update must only be called from:

applyOutcome()

Forbidden:

Any other caller.

Test:

Search:

executionState.update(

Check caller location.

CI idea:

Fail if call not inside:

engine.ts applyOutcome()

Implementation idea:

AST check:

Allowed caller list.

------------------------------------------------------------

# Fitness Function #3 — Policy Purity Test

Principle protected:

Policy Blindness Principle.

Rule:

Policies must not import:

Tools
LLM
Memory
CapabilityKernel

Test:

Allowed imports:

types
interfaces
execution state read interfaces

Forbidden:

src/tools
src/memory
src/llm

CI pattern:

grep import violations.

Exit:

Policies remain pure decision units.

------------------------------------------------------------

# Fitness Function #4 — Capability Isolation Test

Principle protected:

Capability Isolation Principle.

Rule:

Capabilities must not import each other.

Forbidden:

memory importing tools
tools importing memory
llm importing memory

Allowed:

capability interfaces
infrastructure

Test:

Scan:

src/capabilities/*

Fail if cross imports detected.

Exception:

Shared contracts directory.

------------------------------------------------------------

# Fitness Function #5 — Engine Capability Neutrality

Principle protected:

Capability Neutrality Principle.

Rule:

Engine must not import:

Tools
Memory
LLM providers

Allowed:

CapabilityKernel interface only.

Forbidden example:

engine.ts importing:

OpenAIClient
ToolRegistry

Test:

Check engine imports.

Exit:

Engine only sees contracts.

------------------------------------------------------------

# Fitness Function #6 — Phase Mutation Test

Principle protected:

Proposal over Mutation Principle.

Rule:

Phases must not mutate execution state.

Forbidden:

executionState.update inside phases.

Allowed:

PhaseResult proposals.

Test:

Search:

src/phases/

Fail if:

executionState.update

found.

------------------------------------------------------------

# Fitness Function #7 — Outcome Enforcement Test

Principle protected:

Outcome normalization.

Rule:

All lifecycle transitions must originate from ExecutionOutcome.

Forbidden:

executionLifecycle.fail()
executionLifecycle.pause()

outside Engine outcome handler.

Test:

Scan lifecycle calls.

Ensure only Engine calls them.

------------------------------------------------------------

# Fitness Function #8 — Observability Separation

Principle protected:

Observability Without Control.

Rule:

Telemetry must not import:

Policies
Engine

Telemetry is write-only.

Test:

Check telemetry dependencies.

Exit:

Telemetry produces signals only.

------------------------------------------------------------

# Fitness Function #9 — Capability Replaceability

Principle protected:

Replaceability principle.

Rule:

Capabilities must depend on interfaces.

Not concrete implementations.

Test:

Ensure capability providers implement contracts.

Fail if:

Direct provider references appear outside provider layer.

------------------------------------------------------------

# Fitness Function #10 — Architecture Drift Detection

Principle protected:

Structural Integrity Over Speed.

Rule:

Track growth of critical files:

engine.ts
ExecutionPipeline.ts
PolicyManager.ts

Threshold example:

engine.ts > 1200 lines → review required.

Why:

God object detection.

CI rule:

Warn if file grows > X%.

------------------------------------------------------------

# Optional Advanced Fitness Functions

For later maturity:

------------------------------------------------------------

Determinism check (v13):

Same execution input produces same decisions.

------------------------------------------------------------

Replay integrity:

Execution log can rebuild state.

------------------------------------------------------------

Policy determinism:

Policies produce same output for same input.

------------------------------------------------------------

# CI Integration Strategy

Fitness tests must run:

On every PR.

Fail fast.

No override except architecture review.

Order:

lint
unit tests
fitness tests
build

------------------------------------------------------------

# Architecture Review Trigger Rules

PR requires architecture review if:

Touches engine.ts
Touches PolicyManager
Touches CapabilityKernel
Touches ExecutionOutcome

Why:

These define runtime physics.

------------------------------------------------------------

# The Most Important Fitness Rule

This one catches most corruption:

No forbidden layer imports.

Because:

Almost all architectural corruption begins as an import shortcut.

------------------------------------------------------------

# Phoenix Structural Safety Model

Code correctness:
Unit tests.

Behavior correctness:
Integration tests.

Architecture correctness:
Fitness functions.

All three required for industrial runtime.

------------------------------------------------------------

# Final rule

If a fitness function fails:

Do not patch the test.

Fix the architecture.

END OF FILE
