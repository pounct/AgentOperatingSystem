# Phoenix v10.6 — Decision Model (Auto-Governance vs Operator)

```

```
AUTO-GOVERNANCE (Policies)              | OPERATOR (Controller)
----------------------------------------|----------------------------------------
brainTick()                             | controller.pause(id)
engine.ts:750                           | ExecutionController.ts:95
                                        |
PolicyManager.evaluateAll()             | Build ExecutionOutcome
PolicyManager.ts:115                    | { action:"pause",
                                        |   authority:"operator",
Policy.evaluate(ctx)                    |   reason }
BudgetPolicy.ts:34                      |
- READ executionState                   | journalDecision()
- Decide allow/deny                     | ExecutionController.ts:115
- NO MUTATION                           |
                                        |
PolicyDecision                          | ExecutionOutcome
{ allow:false,                          | { action:"pause",
  reason,                               |   authority:"operator",
  action:"fail" }                       |   reason }
                                        |
policyToOutcome()                       |
PolicyOutcomeAdapter.ts:39              |
Normalize decision                      |
-> ExecutionOutcome                      |
                                        |
ExecutionOutcome                        | ExecutionOutcome
{ action:"fail",                        | { action:"pause",
  authority:"policy",                   |   authority:"operator",
  reason }                              |   reason }
                |                       |
                +-----------+-----------+
                            v
                 applyOutcome()
                 engine.ts:868

                 SINGLE MUTATION GATE

                 - journal()
                 - failExecution()
                 - pauseExecution()
                 - retryExecution()

                            |
                            v

                 Execution State Mutated
```

---

## Decision Architecture Rule

```
Phases      -> PROPOSE
Policies    -> CONSTRAIN
Operator    -> COMMAND
Engine      -> DECIDE
applyOutcome-> APPLY (single gate)
```

---

## Invariants (DO NOT BREAK)

```
1. Policies NEVER mutate execution state
2. Controller NEVER mutate execution state
3. Engine is the ONLY mutation authority
4. All decisions become ExecutionOutcome
5. All outcomes pass through applyOutcome()
```

---

## Authority Model

```
authority: "policy"    -> auto governance
authority: "operator"  -> human intervention
authority: "system"    -> engine lifecycle
authority: "phase"     -> execution flow control
```

---

## The Real Phoenix Pattern

Ce que Phoenix garantit maintenant :

```
Different authorities
Same decision model
Same outcome type
Same mutation gate
```

C'est ca qui empeche les **logical race conditions**.

---

## 10-second mental model

Si tu dois comprendre Phoenix tres vite :

```
Nothing can change execution state
unless it becomes an ExecutionOutcome
applied by applyOutcome().
```

Tout le reste est juste des producteurs de decisions.

---

## Files that define the architecture

```
engine.ts
  brainTick()           -> decision entry point
  applyOutcome()        -> mutation gate
  pauseExecution()      -> lifecycle mutation

PolicyManager.ts
  evaluateAll()         -> policy orchestration

BudgetPolicy.ts
TimeoutPolicy.ts
RetryPolicy.ts
  evaluate()            -> read + decide only

PolicyOutcomeAdapter.ts
  policyToOutcome()     -> normalization layer

ExecutionController.ts
  pause/resume/fail     -> operator decisions
```

---

## The architecture test (must always stay TRUE)

```
Add a new Policy     -> NO engine change
Add operator action  -> NO policy change
Add new Phase        -> NO decision change
Replace tools        -> NO policy change
```

Si une de ces reponses devient **NO**, l'architecture a commence a deriver.

```
Phoenix stability rule:
Decision model must never depend on capabilities.
Capabilities must depend on the decision model.
```
