// ============================================================
// Phoenix v8 Platform — Initialization
//
// Wires the kernel, telemetry, execution engine, and all
// platform services together. Called once on first API access.
//
// Architecture stack:
//   Control Plane
//   Telemetry
//   Orchestration
//   Agents
//   Execution Engine
//   Scheduler
//   Supervisor
//   Gateway
//   Tools
//   Memory
//   Kernel
//   Storage
// ============================================================

import { runtimeLog } from "@/lib/runtime-supervisor";
import { getKernel, initKernel } from "@/lib/kernel";
import { getPlatformServices } from "./services";
import { initCircuitBreaker } from "@/lib/execution/circuitBreaker";

const PLATFORM_INIT_KEY = "__phoenixPlatformInit";

/**
 * Ensure the Phoenix platform is initialized.
 *
 * Initializes:
 *  1. Kernel with all platform services
 *  2. Starts the kernel (dependency-ordered service startup)
 *
 * Safe to call multiple times (idempotent via globalThis flag).
 */
export async function ensurePlatformInitialized(): Promise<void> {
  const g = globalThis as Record<string, unknown>;
  if (g[PLATFORM_INIT_KEY]) return;

  try {
    const services = getPlatformServices();
    const kernel = initKernel(services);
    await kernel.start();

    g[PLATFORM_INIT_KEY] = true;

    runtimeLog("info", `Phoenix v8.6 Platform initialized — ${services.length} services running`, {
      component: "Platform",
    });
  } catch (err) {
    const errorStr = err instanceof Error ? err.message : String(err);
    runtimeLog("error", `Platform initialization failed: ${errorStr}`, {
      component: "Platform",
    });
    // Don't set the flag — allow retry on next request
  }
}

/**
 * Check whether the platform has been initialized.
 */
export function isPlatformInitialized(): boolean {
  const g = globalThis as Record<string, unknown>;
  return !!g[PLATFORM_INIT_KEY];
}
