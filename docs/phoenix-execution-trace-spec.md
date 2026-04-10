# Phoenix Execution Trace Specification
# Deterministic replay, audit, and simulation model

Purpose:

Define how an execution can be:

- Recorded
- Replayed
- Audited
- Simulated

Trace = ground truth of what happened.

------------------------------------------------------------

# Core Principle

An execution must be reconstructible from its trace.

Formal:

execution ≡ replay(trace)

If replay != original:

System is non-deterministic.

------------------------------------------------------------

# Trace Model

A trace is an ordered sequence of events:

Trace = [Event₁, Event₂, ..., Eventₙ]

Each event is:

Immutable
Timestamped
Ordered
Self-describing

------------------------------------------------------------

# Event Structure

Each event MUST contain:

- timestamp (monotonic)
- executionId
- eventType
- payload
- metadata

Example:

{
  timestamp: 1710000000000,
  executionId: "exec_123",
  eventType: "execution.outcome",
  payload: {
    action: "fail",
    authority: "policy",
    reason: "budget exceeded"
  },
  metadata: {
    phase: "planning",
    stepId: "step_5"
  }
}

------------------------------------------------------------

# Event Categories

## E1 — Lifecycle Events

execution.started
execution.paused
execution.resumed
execution.failed
execution.completed

Source:

Engine only

------------------------------------------------------------

## E2 — Decision Events

execution.outcome

Contains:

action
authority
reason

Source:

applyOutcome()

------------------------------------------------------------

## E3 — Phase Events

phase.started
phase.completed
phase.failed

Source:

Pipeline

------------------------------------------------------------

## E4 — Step Events

step.created
step.started
step.completed
step.failed

Source:

StepManager

------------------------------------------------------------

## E5 — Tool Events (v11+)

tool.requested
tool.completed
tool.failed

------------------------------------------------------------

## E6 — Policy Events

policy.evaluated
policy.denied

------------------------------------------------------------

# Ordering Rules

Events must be:

Strictly ordered per execution

Rule:

timestampₙ < timestampₙ₊₁

If equal:

Use sequence number

------------------------------------------------------------

# Determinism Rules

Replay must:

NOT call external systems
NOT re-evaluate policies
NOT re-run tools

Replay uses:

Recorded outputs only

------------------------------------------------------------

# Replay Model

Replay engine:

for event in trace:
  apply(event)

Result:

Reconstructed execution state

------------------------------------------------------------

# Snapshot Optimization (optional)

To avoid full replay:

Store snapshots:

state@t₀
state@tₙ

Replay:

Start from snapshot
Apply remaining events

------------------------------------------------------------

# Audit Guarantees

From trace, must answer:

- What happened?
- In what order?
- Who decided?
- Why?

------------------------------------------------------------

# Integrity Rules

## Rule 1 — Immutability

Events cannot be modified.

## Rule 2 — Append-only

Trace can only grow.

## Rule 3 — No gaps

Sequence must be continuous.

------------------------------------------------------------

# Forbidden Trace States

## X1 — Missing outcome

Any lifecycle change without outcome event.

## X2 — Unordered events

Events out of order.

## X3 — Hidden mutation

State change without event.

------------------------------------------------------------

# Trace vs Observability

Observability:

Logs for humans

Trace:

Source of truth

Logs can lie.
Trace cannot.

------------------------------------------------------------

# Storage Model

Trace must be:

Durable
Queryable
Partitioned by executionId

------------------------------------------------------------

# Failure Interaction

On failure:

Trace must include:

Final outcome
Failure reason
Authority

------------------------------------------------------------

# Future Extensions

v11:

Tool tracing

v12:

Memory tracing

v13:

Deterministic replay engine

v14:

Simulation mode (what-if execution)

------------------------------------------------------------

# Final Rule

If it is not in the trace:

It did not happen.

END
