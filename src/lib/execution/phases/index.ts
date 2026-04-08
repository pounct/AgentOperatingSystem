// ============================================================
// Phoenix v9.8 — Execution Phases Barrel
//
// Re-exports all execution phases.
//
// Architecture:
//   ExecutionEngine = pipeline runner (orchestration only)
//   ExecutionPipeline = phase orchestrator
//   ExecutionPhase = phase contract (interface)
//   ExecutionCycle = shared state bag
//   PlanningPhase = PLAN phase
//   DecisionPhase = DECIDE phase
//   ReflectionPhase = REFLECT phase
//   StepPhase = dependency resolution
//
// Adding new behavior = new phase (register with pipeline).
// Modifying engine = NEVER (after initial setup).
// ============================================================

export { PlanningPhase } from "./planningPhase";
export { DecisionPhase } from "./decisionPhase";
export { ReflectionPhase } from "./reflectionPhase";
export { StepPhase } from "./stepPhase";
