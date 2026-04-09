// ============================================================
// Phoenix v9.5 — Execution Modules Barrel
//
// Re-exports all execution modules.
//
// Architecture:
//   ExecutionEngine = dispatcher (orchestration only)
//   PlanningModule = PLAN phase (brain.plan → create steps)
//   DecisionModule = DECIDE phase (brain.decide → apply action)
//   ReflectionModule = REFLECT phase (brain.reflect → act on assessment)
//   StepResolver = dependency resolution (pure function)
//
// Each module is a stateless service. Features = new modules,
// never modifications to the engine.
// ============================================================

export { PlanningModule } from "./planningModule";
export { DecisionModule } from "./decisionModule";
export { ReflectionModule } from "./reflectionModule";
export { StepResolver } from "./stepResolver";
export type {
  TickContext,
  PlanningTickInput,
  DecisionTickInput,
  ReflectionTickInput,
  StepResolverInput,
} from "./types";
