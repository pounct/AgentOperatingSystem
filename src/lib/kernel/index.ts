// ============================================================
// Phoenix v8 Kernel — Public API
//
// Central re-exports for the service container module.
// ============================================================

export { ServiceRegistry } from "./registry";
export type { RegisteredService } from "./registry";

export { ServiceLifecycle } from "./lifecycle";
export type { TransitionResult } from "./lifecycle";

export { PhoenixKernel, getKernel, initKernel } from "./container";
