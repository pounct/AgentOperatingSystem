# Phoenix Architecture — Corruption Warning Guide
# (The 10 mistakes that destroy agent runtimes)

This document lists the architectural traps that typically appear between v11 and v15 when a runtime starts adding real capabilities.

Goal:
Help future contributors recognize corruption patterns early.

Format:
- When it appears
- Symptom
- Why it happens
- What invariant it breaks
- Correct pattern

------------------------------------------------------------

# CORRUPTION #1 — Capability Leakage into Execution
Version risk: v11 (Capability Kernel introduction)

Symptom:
Engine starts calling tools directly.

Example BAD:
  engine.ts:
    toolRegistry.execute("search")

Why it happens:
  Convenience shortcut during feature pressure.

Invariant broken:
  Execution must orchestrate, not execute capabilities.

Correct pattern:

  Engine
    -> Phase
      -> Capability Kernel
        -> Tool

  Never:
    Engine -> Tool

------------------------------------------------------------

# CORRUPTION #2 — Policies that know capabilities
Version risk: v11-v12

Symptom:
  BudgetPolicy checking tool types.

Example BAD:
  if(tool.type === "expensive-llm")

Why it happens:
  Trying to enforce cost control too late.

Invariant broken:
  Decisions must not depend on capabilities.

Correct pattern:

  Policy sees:
    cost, tokens, duration

  Policy never sees:
    tool names, tool classes, providers

------------------------------------------------------------

# CORRUPTION #3 — Phase business logic explosion
Version risk: v11

Symptom:
  Phases exceeding ~300 lines.

Why it happens:
  Feature stacking inside phases.

Invariant broken:
  Phases coordinate steps.
  They do not contain domain logic.

Correct pattern:

  Phase
    -> calls capability
    -> interprets result
    -> returns PhaseResult

  If logic grows:
    Extract service.

------------------------------------------------------------

# CORRUPTION #4 — God Capability Kernel
Version risk: v12

Symptom:
  CapabilityKernel becomes:

    memory
    tools
    context
    planner
    reasoner
    safety
    prompting
    retrieval
    evaluation

  All inside one class.

Why it happens:
  Centralization temptation.

Invariant broken:
  Capabilities must remain modular.

Correct pattern:

  CapabilityKernel = router
  Not container.

  Like:
    capabilityKernel.get("memory")

  Not:
    capabilityKernel.memory.search()

------------------------------------------------------------

# CORRUPTION #5 — Direct state mutation comeback
Version risk: v11+

Symptom:
  Someone adds:

    executionState.update(id,{status:"paused"})

  outside Engine.

Why it happens:
  Speed hacks.

Invariant broken:
  applyOutcome = sole mutation gate.

Correct pattern:

  Always:
    ExecutionOutcome
      -> applyOutcome()

  Never mutate state directly.

------------------------------------------------------------

# CORRUPTION #6 — Capability to policy dependency
Version risk: v12

Symptom:
  Tool checks budget before executing.

Example BAD:
  tool.execute():
    if(budgetRemaining < cost)

Why it happens:
  Trying to be "safe".

Invariant broken:
  Capabilities provide power.
  Policies provide permission.

Correct pattern:

  Tool executes.
  Policy may later stop execution.

  Separation must remain strict.

------------------------------------------------------------

# CORRUPTION #7 — Execution knowing tool semantics
Version risk: v12-v13

Symptom:
  Engine special-cases tool failures.

Example BAD:
  if(toolError instanceof LLMTimeout)

Why it happens:
  Handling edge cases quickly.

Invariant broken:
  Execution must be capability-agnostic.

Correct pattern:

  Tool failure ->
    Phase interprets ->
    Outcome proposed ->
    Engine applies.

------------------------------------------------------------

# CORRUPTION #8 — Telemetry becomes decision logic
Version risk: v13

Symptom:
  Metrics used directly for decisions.

Example BAD:
  if(telemetry.avgLatency > X)
    pause execution

Why it happens:
  Observability creep.

Invariant broken:
  Telemetry informs.
  Policies decide.

Correct pattern:

  Telemetry feeds PolicyContext.
  Policy decides.

------------------------------------------------------------

# CORRUPTION #9 — Cross capability coupling
Version risk: v13-v14

Symptom:
  Memory calling Tools.
  Tools calling Memory.

Why it happens:
  Feature convenience.

Invariant broken:
  Capabilities must not depend on each other.

Correct pattern:

  Capability
    -> Kernel
    -> Capability

  Never direct coupling.

------------------------------------------------------------

# CORRUPTION #10 — Silent second mutation path
Version risk: v14-v15

Most dangerous.

Symptom:
  Someone adds:

    executionLifecycle.fail()

  outside applyOutcome.

Why it happens:
  New lifecycle feature.

Invariant broken:
  Single source of truth for state mutation.

Correct pattern:

  ALL lifecycle transitions originate from:
    ExecutionOutcome.

  No exception.

------------------------------------------------------------

# The 5 Phoenix Survival Rules

If these remain true, Phoenix survives long term:

1.  Execution never knows capabilities.
2.  Policies never know tools.
3.  Capabilities never decide execution.
4.  Infrastructure never contains meaning.
5.  State mutations only happen through outcomes.

------------------------------------------------------------

# Early Corruption Detection Signals

If you see these words in PRs:

  "quick shortcut"
  "temporary"
  "just this once"
  "engine needs to know"
  "policy needs tool info"

Architecture review required.

------------------------------------------------------------

# The Runtime Death Pattern

All failed agent runtimes follow this path:

  Clean separation (v1-v8)
  Feature pressure (v9-v11)
  Convenience shortcuts (v11-v12)
  Hidden coupling (v12-v13)
  God runtime (v14)
  Rewrite (v15)

This document exists to stop this sequence at v11.

------------------------------------------------------------

# The Phoenix Prime Directive

The rule that overrides everything:

  Architecture integrity is more important than feature speed.

Because:

  Features add months.
  Architecture mistakes add years.

------------------------------------------------------------

# Final mental check

Before merging any PR ask:

  Does this add power?
  Or does it add coupling?

Only the first scales.
