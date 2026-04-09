# Phoenix Architecture — The 4 Layer Model (v10.6)

```

```
+-------------------------------------------------------------+
|                     EXECUTION LAYER                          |
|                  (Orchestration Brain)                      |
+-------------------------------------------------------------+
| Responsibility:                                             |
| - Drive execution forward                                   |
| - Run phases                                                |
| - Coordinate lifecycle                                      |
| - Never decide policy                                       |
|                                                             |
| Contains:                                                   |
| engine.ts                                                   |
| ExecutionPipeline.ts                                        |
| ExecutionPhase.ts                                           |
| PhaseResult.ts                                              |
|                                                             |
| Can depend on:                                              |
| -> Decision Layer                                            |
| -> Capability Layer                                          |
| -> Infrastructure Layer                                      |
|                                                             |
| Must NOT contain:                                           |
| x Business rules                                            |
| x Budget logic                                              |
| x Tool implementations                                      |
| x Memory logic                                              |
+-------------------------------------------------------------+


+-------------------------------------------------------------+
|                     DECISION LAYER                           |
|                  (Governance Brain)                         |
+-------------------------------------------------------------+
| Responsibility:                                             |
| - Decide what is allowed                                    |
| - Normalize decisions                                       |
| - Define ExecutionOutcome                                   |
| - Never mutate execution                                    |
|                                                             |
| Contains:                                                   |
| PolicyManager.ts                                            |
| BudgetPolicy.ts                                             |
| TimeoutPolicy.ts                                            |
| RetryPolicy.ts                                              |
| PolicyOutcomeAdapter.ts                                     |
| ExecutionOutcome.ts                                         |
|                                                             |
| Can depend on:                                              |
| -> Infrastructure Layer (read only)                          |
|                                                             |
| Must NOT depend on:                                         |
| x Execution layer                                           |
| x Capabilities                                              |
|                                                             |
| Critical rule:                                              |
| Policies READ state but NEVER change state                  |
+-------------------------------------------------------------+


+-------------------------------------------------------------+
|                    CAPABILITY LAYER                          |
|                  (What the agent can do)                    |
+-------------------------------------------------------------+
| Responsibility:                                             |
| - Tools                                                     |
| - Memory                                                    |
| - LLM access                                                |
| - Delegation                                                |
| - Context building                                          |
|                                                             |
| Contains:                                                   |
| ToolRegistry.ts                                             |
| MemoryProvider.ts                                           |
| LLMGateway.ts                                               |
| DelegationManager.ts                                        |
| CapabilityKernel (future)                                   |
|                                                             |
| Can depend on:                                              |
| -> Infrastructure layer                                      |
|                                                             |
| Must NOT depend on:                                         |
| x Decision layer                                            |
| x Execution layer                                           |
|                                                             |
| Critical rule:                                              |
| Capabilities expose functions, never decisions              |
+-------------------------------------------------------------+


+-------------------------------------------------------------+
|                 INFRASTRUCTURE LAYER                         |
|                (Technical Foundation)                       |
+-------------------------------------------------------------+
| Responsibility:                                             |
| - State storage                                             |
| - Telemetry                                                 |
| - Logging                                                   |
| - Events                                                    |
| - Config                                                    |
|                                                             |
| Contains:                                                   |
| ExecutionState.ts                                           |
| Telemetry.ts                                                |
| EventBus.ts                                                 |
| Logger.ts                                                   |
| Config.ts                                                   |
| PhaseServices.ts                                            |
|                                                             |
| Can depend on:                                              |
| -> Nothing (base layer)                                      |
|                                                             |
| Must NOT depend on:                                         |
| x Any upper layer                                           |
|                                                             |
| Critical rule:                                              |
| Infrastructure provides data, never meaning                 |
+-------------------------------------------------------------+
```

---

## Dependency Direction (MUST NEVER CHANGE)

```
Execution Layer
      |
      v
Decision Layer
      |
      v
Capability Layer
      |
      v
Infrastructure Layer
```

Reverse dependencies sont **interdites**.

Si ca arrive -> architecture corruption.

---

## The Phoenix Stability Law

La vraie regle qui rend Phoenix industriel :

```
Execution controls flow
Decision controls permission
Capabilities provide power
Infrastructure provides reality
```

Si une couche commence a faire le travail d'une autre -> dette technique exponentielle.

---

## The Golden Rule (most important)

```
Decisions must not depend on capabilities.

If a policy needs to know which tool exists,
the architecture is already broken.
```

Pourquoi ?

Parce que sinon :

```
Add tool -> modify policy -> modify engine -> cascade changes
```

Au lieu de :

```
Add tool -> register capability -> done
```

---

## Industrial Runtime Test

Un runtime devient industriel quand ces reponses sont TRUE :

```
Remove Memory        -> Execution still works
Remove Tools         -> Policies still work
Replace LLM          -> Engine unchanged
Add Policy           -> No execution change
Add Capability       -> No policy change
```

Si une reponse devient FALSE -> couplage cache.

---

## Phoenix Mental Model (30 seconds)

Si quelqu'un demande :

**"Comment Phoenix fonctionne ?"**

La vraie reponse est :

```
Phoenix is not an agent.

Phoenix is an execution government
for agents.
```

L'agent n'est qu'un workload.

Phoenix est le systeme de lois.

---

## The Real Evolution Path

Phoenix a maintenant la base pour :

```
v11 -> Capability Kernel
v12 -> Multi-agent execution
v13 -> Distributed execution
v14 -> Deterministic replay
v15 -> Execution clusters
```

Parce que la separation des couches est maintenant correcte.

Sans ca -> impossible d'evoluer proprement.

---

## The Architecture Invariant

La phrase qui doit rester vraie pour toujours :

```
Execution decides WHAT happens.
Policies decide IF it may happen.
Capabilities decide HOW it happens.
Infrastructure stores THAT it happened.
```

Si cette phrase reste vraie -> Phoenix reste stable a long terme.
