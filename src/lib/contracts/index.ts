// ============================================================
// Phoenix v9 — Contracts Barrel Export
//
// Central export point for all Brain-Execution contracts.
//
// Import from here:
//   import { AgentBrain, BrainDecision } from "@/lib/contracts";
//
// NEVER import from execution/ or agent/ in contract files.
// Contracts are the shared language — they own no dependencies.
// ============================================================

// ── Brain Contract ───────────────────────────────────────────
export type {
  Goal,
  GoalConstraint,
  BrainPlan,
  BrainPlanStep,
  BrainStepAction,
  BrainDecision,
  ExecuteStepDecision,
  CompleteDecision,
  FailDecision,
  WaitDecision,
  DelegateDecision,
  RevisePlanDecision,
  BrainReflection,
  ExecutionStateView,
  ReadonlyExecutionView,
  DeepReadonly,
  BrainCapabilities,
} from "./agentBrain";

export type {
  AgentBrain,
} from "./agentBrain";

// ── Brain-Execution Bridge ───────────────────────────────────
export type {
  BrainInvocation,
  PlanInvocation,
  DecideInvocation,
  ReflectInvocation,
  BrainInvocationResult,
  PlanResult,
  DecisionResult,
  ReflectionResult,
  BrainBinding,
  BrainSwitchEvent,
  BrainAwareExecutionRequest,
} from "./brainExecutionBridge";
