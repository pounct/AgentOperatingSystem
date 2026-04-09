# Phoenix Failure Model
# Controlled ways the system is allowed to fail

Purpose:

Define how Phoenix fails.

All systems fail.
Only good systems fail predictably.

------------------------------------------------------------

# Failure Philosophy

Phoenix must:

Fail fast when unsafe
Pause when uncertain
Retry when recoverable
Continue when safe

Never:

Fail silently
Corrupt state
Enter undefined behavior

------------------------------------------------------------

# Failure Types

## F1 — Policy Failure (Pre-execution)

Cause:

Budget exceeded
Timeout exceeded
Retry limit reached

Behavior:

ExecutionOutcome:
  action = fail | pause
  authority = policy

Result:

Execution stopped BEFORE mutation.

Safe.

------------------------------------------------------------

## F2 — Phase Failure (Execution-time)

Cause:

Tool error
Brain error
Unexpected exception

Behavior:

Phase produces failure signal
Engine converts → ExecutionOutcome

Result:

Execution stops AFTER partial work.

Must be consistent.

------------------------------------------------------------

## F3 — Infrastructure Failure

Cause:

Network error
Provider unavailable
Timeout

Behavior:

Retry if policy allows
Else fail

Result:

No state corruption.

------------------------------------------------------------

## F4 — Control Plane Failure

Cause:

Invalid operator action
Illegal transition

Behavior:

Reject action
Return failure outcome

System continues unaffected.

------------------------------------------------------------

## F5 — Scheduler Failure

Cause:

Missed timer
Duplicate scheduling

Behavior:

At worst:
Delayed execution

Never:

Duplicate mutation

------------------------------------------------------------

# Allowed Failure States

Phoenix may be:

FAILED     → terminal
PAUSED     → recoverable
RUNNING    → active
COMPLETED  → terminal

Phoenix must NEVER be:

UNKNOWN
HALF-FAILED
PARTIALLY-MUTATED

------------------------------------------------------------

# Failure Safety Rules

## Rule 1 — No partial mutation without record

If mutation happens:

It must be recorded.

Otherwise:

Rollback or fail.

------------------------------------------------------------

## Rule 2 — Failures are observable

Every failure must include:

reason
authority
timestamp

------------------------------------------------------------

## Rule 3 — Failure does not spread

One execution failure must not affect others.

Isolation required.

------------------------------------------------------------

## Rule 4 — Retry is explicit

Retries must:

Be visible
Be bounded
Be governed by policy

No implicit retry loops.

------------------------------------------------------------

## Rule 5 — Pause is safe state

Paused execution must be:

Stable
Inspectable
Resumable

------------------------------------------------------------

# Forbidden Failure Modes

These must NEVER happen:

## X1 — Silent failure

System stops without record.

## X2 — State corruption

Execution enters invalid state.

## X3 — Split-brain decisions

Multiple components disagree on state.

## X4 — Infinite retry

No termination condition.

## X5 — Hidden mutation

State changes without audit.

------------------------------------------------------------

# Failure Flow (canonical)

Policy failure:

Policy → deny → Outcome → applyOutcome → FAIL

Phase failure:

Phase → error → Outcome → applyOutcome → FAIL

Operator pause:

Controller → Outcome → applyOutcome → PAUSE

Retry:

Policy/Phase → retry → Outcome → applyOutcome → RETRY

------------------------------------------------------------

# Recovery Model

From PAUSED:

→ resume → continue

From FAILED:

→ retry (new execution or reset)

From COMPLETED:

→ immutable

------------------------------------------------------------

# System Guarantees

Phoenix guarantees:

No silent failure
No hidden mutation
No cross-execution contamination
No undefined states

Phoenix does NOT guarantee:

Success
Zero failure
External reliability (providers)

------------------------------------------------------------

# Final Rule

Failure is acceptable.

Uncontrolled failure is not.

END
