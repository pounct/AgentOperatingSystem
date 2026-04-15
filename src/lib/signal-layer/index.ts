/**
 * Phoenix Signal Layer — Public API
 *
 * Central re-exports for the unified signal infrastructure.
 *
 * v1.0
 */

// Types
export type {
  SystemEvent,
  SignalSeverity,
  SignalCategory,
  SignalBusConfig,
  SignalBusSnapshot,
  SignalEmitOptions,
  EscalationConfig,
  EscalationRule,
  DedupEntry,
} from "./types";

export { DEFAULT_SIGNAL_BUS_CONFIG, SEVERITY_RANK } from "./types";

// Signal Bus
export { SignalBus, getSignalBus, emitSignal } from "./signal-bus";

// Health Validator
export {
  computeHealthScore,
  validateHealthSemantic,
  validateHealthAndGetScore,
} from "./health-validator";

export type { HealthValidationWarning } from "./health-validator";
