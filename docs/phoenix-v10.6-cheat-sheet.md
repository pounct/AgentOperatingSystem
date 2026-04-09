```
+------------------------------------------------------------+
|               PHOENIX v10.6 CHEAT SHEET                   |
|          BudgetPolicy (auto-governance) vs Controller     |
+------------------------------------------------------------+

[ LEGEND ]
- (file:line) = emplacement exact dans le code
- PolicyDecision = decision declarative, lecture seule
- ExecutionOutcome = outcome standardise applique par Engine
- APPLY = seul point qui mute l'etat
- Controller = operateur humain

- - - - - - - - - - - - - - - - - - - - - - - - - - - - - - -
AUTO-GOVERNANCE FLOW (BudgetPolicy)
- - - - - - - - - - - - - - - - - - - - - - - - - - - - - - -
brainTick()                     engine.ts:750
+-> policyManager.evaluateAll() engine.ts:762-768
      - passe PolicyContext (ctx.executionState, telemetry...)
      - Engine NE CONNAIT PAS BudgetPolicy

evaluateAll()                   PolicyManager.ts:115-121
+-> tri [TimeoutPolicy(10), BudgetPolicy(20), RetryPolicy(30)]
      - first-deny-wins
      - retourne PolicyDecision { allow, reason, action }

BudgetPolicy.evaluate()          BudgetPolicy.ts:34-74
+-> lit ctx.executionState.get(executionId)  <- LECTURE SEULE
      - verifie tokens, cout, budget
      - NE MUTATE JAMAIS
      - retourne { allow: false, reason, action: "fail" }

policyToOutcome()                PolicyOutcomeAdapter.ts:39-52
+-> convertit PolicyDecision -> ExecutionOutcome
      - { action: "fail", authority: "policy", reason }

applyOutcome()                   engine.ts:868-928
+-> journal() + failExecution()/pause/retry
      - Engine = SOLE authority pour muter
      - toutes decisions passent ici

- - - - - - - - - - - - - - - - - - - - - - - - - - - - - - -
OPERATOR FLOW (Controller)
- - - - - - - - - - - - - - - - - - - - - - - - - - - - - - -
controller.pause(id)             ExecutionController.ts:95-112
+-> construit ExecutionOutcome { action: "pause", authority: "operator", reason }
      - NE MUTATE PAS directement

journalDecision()                ExecutionController.ts:115-130
+-> enregistre l'intention

engine.pauseExecution()          engine.ts:900-915
+-> Engine applique ExecutionOutcome via applyOutcome()
      - respect du lifecycle standard
      - audit + stopBeat + event emit

- - - - - - - - - - - - - - - - - - - - - - - - - - - - - - -
COMPONENT CAPABILITIES
- - - - - - - - - - - - - - - - - - - - - - - - - - - - - - -
Engine (engine.ts)
  - Peut: appliquer ExecutionOutcome, journaliser, fail/pause/retry
  - Ne peut pas: connaitre ou muter policies directement

PolicyManager (PolicyManager.ts)
  - Peut: trier policies, iterer evaluate()
  - Ne peut pas: muter execution state

BudgetPolicy / TimeoutPolicy / RetryPolicy
  - Peut: lire ctx.executionState, decider allow/deny
  - Ne peut pas: muter execution state ou emettre outcome direct

Controller (ExecutionController.ts)
  - Peut: emettre ExecutionOutcome pour operateur
  - Ne peut pas: muter execution state directement

applyOutcome() (engine.ts)
  - Point unique qui mute l'etat
  - Garantit invariant: toutes actions passent ici

- - - - - - - - - - - - - - - - - - - - - - - - - - - - - - -
INVARIANT CLE
- - - - - - - - - - - - - - - - - - - - - - - - - - - - - - -
+---------------------------------------------+
| applyOutcome() = SOLE MUTATION GATE         |
| -> Toutes decisions, qu'elles viennent de   |
|    policies ou de l'operateur, passent par |
|    ce point.                                |
+---------------------------------------------+

- - - - - - - - - - - - - - - - - - - - - - - - - - - - - - -
FILE NAVIGATION CHEAT SHEET
- - - - - - - - - - - - - - - - - - - - - - - - - - - - - - -
engine.ts              : brainTick(), applyOutcome(), pauseExecution()
PolicyManager.ts       : evaluateAll(), getSortedPolicies()
BudgetPolicy.ts        : evaluate() (lecture seule)
TimeoutPolicy.ts       : evaluate() (lecture seule)
RetryPolicy.ts         : evaluate() (lecture seule)
PolicyOutcomeAdapter.ts: policyToOutcome()
ExecutionController.ts : pause(), resume(), fail(), retry(), journalDecision()

- - - - - - - - - - - - - - - - - - - - - - - - - - - - - - -
NOTE
- - - - - - - - - - - - - - - - - - - - - - - - - - - - - - -
- Pattern identique pour policies (auto) et Controller (operateur)
- Separation stricte lecture vs mutation
- Seul applyOutcome() mute -> coherence + auditabilite
- Ajout de nouvelles policies = plug-and-play
```
