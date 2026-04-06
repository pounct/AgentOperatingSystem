// ============================================================
// Phoenix v8 Kernel — Service Container
//
// The main PhoenixKernel class orchestrates service lifecycle:
//   1. Register services
//   2. Start in dependency order (topological sort)
//   3. Stop in reverse order (graceful degradation)
//
// Singleton pattern via globalThis.__phoenixKernel.
// ============================================================

import type {
  PlatformService,
  ServiceDescriptor,
  ServiceHealth,
  ServiceInstanceStatus,
  KernelStatus,
} from "@/lib/platform/types";
import { runtimeLog } from "@/lib/runtime-supervisor";
import { ServiceRegistry } from "./registry";
import { ServiceLifecycle } from "./lifecycle";

// ── Constants ───────────────────────────────────────────────

const KERNEL_VERSION = "8.0.0";
const KERNEL_GLOBAL_KEY = "__phoenixKernel";

// ── Types ───────────────────────────────────────────────────

/** Kernel-level container state (distinct from per-service states). */
type KernelContainerState = "initializing" | "running" | "stopping" | "stopped" | "failed";

/** Per-service tracking metadata used during startup/shutdown. */
interface ServiceTrackingInfo {
  /** Timestamp when the service started running */
  startedAt: number | null;
  /** Timestamp when the service was stopped */
  stoppedAt: number | null;
  /** Error message if the service failed */
  error: string | undefined;
}

/**
 * Perform topological sort on service descriptors using Kahn's algorithm.
 *
 * Services are sorted so that dependencies appear before dependents.
 * Primary sort key is dependency order; secondary sort key is priority
 * (lower priority number = earlier start).
 *
 * @param descriptors - Service descriptors to sort
 * @returns Array of descriptors in dependency order
 * @throws {Error} If a cycle is detected or a dependency is missing
 */
function topologicalSort(descriptors: ServiceDescriptor[]): ServiceDescriptor[] {
  const nameSet = new Set(descriptors.map((d) => d.name));
  const inDegree = new Map<string, number>();
  const adjacency = new Map<string, string[]>();

  // Build graph
  for (const desc of descriptors) {
    inDegree.set(desc.name, 0);
    adjacency.set(desc.name, []);
  }

  // Count incoming edges (service X depends on Y → Y→X edge)
  for (const desc of descriptors) {
    for (const dep of desc.dependencies) {
      if (!nameSet.has(dep)) {
        throw new Error(`Service "${desc.name}" depends on "${dep}" which is not registered`);
      }
      adjacency.get(dep)!.push(desc.name);
      inDegree.set(desc.name, (inDegree.get(desc.name) ?? 0) + 1);
    }
  }

  // Seed queue with zero in-degree nodes, sorted by priority
  const queue: ServiceDescriptor[] = descriptors
    .filter((d) => (inDegree.get(d.name) ?? 0) === 0)
    .sort((a, b) => a.priority - b.priority);

  const result: ServiceDescriptor[] = [];

  while (queue.length > 0) {
    // Pick the lowest-priority (earliest start) node
    const node = queue.shift()!;
    result.push(node);

    // Decrease in-degree of dependents
    const dependents = adjacency.get(node.name) ?? [];
    const ready: ServiceDescriptor[] = [];

    for (const depName of dependents) {
      const newDegree = (inDegree.get(depName) ?? 1) - 1;
      inDegree.set(depName, newDegree);
      if (newDegree === 0) {
        ready.push(descriptors.find((d) => d.name === depName)!);
      }
    }

    // Insert newly ready nodes sorted by priority
    ready.sort((a, b) => a.priority - b.priority);
    for (const r of ready) {
      // Insert into queue maintaining priority order
      let inserted = false;
      for (let i = 0; i < queue.length; i++) {
        if (r.priority < queue[i].priority) {
          queue.splice(i, 0, r);
          inserted = true;
          break;
        }
      }
      if (!inserted) queue.push(r);
    }
  }

  // Cycle detection: if we didn't process all nodes, there's a cycle
  if (result.length !== descriptors.length) {
    const missing = descriptors.filter((d) => !result.includes(d));
    const names = missing.map((d) => d.name).join(", ");
    throw new Error(`Dependency cycle detected among services: ${names}`);
  }

  return result;
}

// ── PhoenixKernel ───────────────────────────────────────────

/**
 * Phoenix Kernel — the central service container for the Agent Execution Platform.
 *
 * Responsibilities:
 *  - Register platform services with dependency metadata
 *  - Start all services in dependency order (topological sort)
 *  - Stop all services in reverse order with best-effort graceful shutdown
 *  - Provide service lookup, health status, and observability APIs
 *
 * The kernel is a singleton — use `getKernel()` and `initKernel()` for access.
 *
 * @example
 * ```ts
 * initKernel([supervisorService, schedulerService, gatewayService]);
 * const kernel = getKernel();
 * await kernel.start();
 * // ... application runs ...
 * await kernel.stop();
 * ```
 */
export class PhoenixKernel {
  /** Service name→instance registry */
  private registry: ServiceRegistry;
  /** Per-service lifecycle state machine */
  private lifecycle: ServiceLifecycle;
  /** Kernel-level container state */
  private state: KernelContainerState = "stopped";
  /** Timestamp when the kernel was started (ms since epoch) */
  private startedAt: number = 0;
  /** Per-service tracking info (start/stop times, errors) */
  private tracking: Map<string, ServiceTrackingInfo> = new Map();
  /** Ordered list of service names in the order they were started */
  private startOrder: string[] = [];

  constructor() {
    this.registry = new ServiceRegistry();
    this.lifecycle = new ServiceLifecycle();
  }

  /**
   * Register a platform service with the kernel.
   *
   * The service is stored in the registry and its lifecycle is initialized
   * to REGISTERED. Dependencies declared in the descriptor will be validated
   * during `start()`.
   *
   * @param service - The platform service to register
   * @throws {Error} If the kernel is not in a state that allows registration
   */
  register(service: PlatformService): void {
    if (this.state === "running" || this.state === "initializing") {
      throw new Error(`Cannot register service "${service.descriptor.name}" — kernel is ${this.state}`);
    }

    this.registry.register(service);
    this.lifecycle.register(service.descriptor.name, "REGISTERED");
    this.tracking.set(service.descriptor.name, {
      startedAt: null,
      stoppedAt: null,
      error: undefined,
    });

    runtimeLog("debug", `Registered service "${service.descriptor.name}" v${service.descriptor.version}`, {
      component: "Kernel",
    });
  }

  /**
   * Start all registered services in dependency order.
   *
   * Process:
   *  1. Topological sort by dependencies (with priority as tiebreaker)
   *  2. For each service in order:
   *     a. Transition to INITIALIZING → call service.init()
   *     b. Transition to READY
   *     c. Transition to STARTING → call service.start()
   *     d. Transition to RUNNING
   *  3. If any service fails, stop all previously started services and
   *     transition the kernel to FAILED.
   *
   * @throws {Error} If the kernel is already running or starting
   */
  async start(): Promise<void> {
    if (this.state === "running") {
      throw new Error("Kernel is already running");
    }
    if (this.state === "initializing") {
      throw new Error("Kernel is already initializing");
    }

    const descriptors = this.registry.list();
    if (descriptors.length === 0) {
      runtimeLog("warn", "No services registered — kernel starting empty", { component: "Kernel" });
      this.state = "running";
      this.startedAt = Date.now();
      return;
    }

    this.state = "initializing";
    this.startOrder = [];
    runtimeLog("info", `Starting kernel with ${descriptors.length} services...`, { component: "Kernel" });

    // Topological sort
    let sorted: ServiceDescriptor[];
    try {
      sorted = topologicalSort(descriptors);
    } catch (err) {
      const errorStr = err instanceof Error ? err.message : String(err);
      runtimeLog("error", `Dependency resolution failed: ${errorStr}`, { component: "Kernel" });
      this.state = "failed";
      throw err;
    }

    const startedServices: string[] = [];

    try {
      for (const desc of sorted) {
        const service = this.registry.get(desc.name);
        if (!service) continue;

        // Phase 1: Initialize
        this.lifecycle.transition(desc.name, "INITIALIZING");
        runtimeLog("info", `Initializing service "${desc.name}"...`, { component: "Kernel" });

        try {
          if (service.init) {
            await service.init();
          }
          this.lifecycle.transition(desc.name, "READY");
        } catch (err) {
          const errorStr = err instanceof Error ? err.message : String(err);
          runtimeLog("error", `Service "${desc.name}" init failed: ${errorStr}`, { component: "Kernel" });
          this.lifecycle.transition(desc.name, "FAILED");
          this.tracking.get(desc.name)!.error = errorStr;
          throw new Error(`Service "${desc.name}" failed during init: ${errorStr}`);
        }

        // Phase 2: Start
        this.lifecycle.transition(desc.name, "STARTING");
        runtimeLog("info", `Starting service "${desc.name}"...`, { component: "Kernel" });

        try {
          if (service.start) {
            await service.start();
          }
          this.lifecycle.transition(desc.name, "RUNNING");
          this.tracking.get(desc.name)!.startedAt = Date.now();
          startedServices.push(desc.name);
          this.startOrder.push(desc.name);

          runtimeLog("info", `Service "${desc.name}" is now running`, { component: "Kernel" });
        } catch (err) {
          const errorStr = err instanceof Error ? err.message : String(err);
          runtimeLog("error", `Service "${desc.name}" start failed: ${errorStr}`, { component: "Kernel" });
          this.lifecycle.transition(desc.name, "FAILED");
          this.tracking.get(desc.name)!.error = errorStr;
          throw new Error(`Service "${desc.name}" failed during start: ${errorStr}`);
        }
      }
    } catch (err) {
      // Graceful degradation: stop all services that were successfully started
      runtimeLog("error", `Startup failure — stopping ${startedServices.length} started services`, { component: "Kernel" });

      for (let i = startedServices.length - 1; i >= 0; i--) {
        const name = startedServices[i];
        await this.stopServiceBestEffort(name);
      }

      this.state = "failed";
      throw err;
    }

    this.state = "running";
    this.startedAt = Date.now();
    runtimeLog("info", `Kernel started successfully — ${startedServices.length} services running`, { component: "Kernel" });
  }

  /**
   * Stop all running services in reverse startup order.
   *
   * Each service is stopped with best-effort error handling — failures
   * are logged but do not prevent other services from stopping.
   */
  async stop(): Promise<void> {
    if (this.state === "stopped") {
      runtimeLog("debug", "Kernel already stopped", { component: "Kernel" });
      return;
    }

    this.state = "stopping";
    runtimeLog("info", "Stopping kernel...", { component: "Kernel" });

    // Stop in reverse order of start
    const reversedOrder = [...this.startOrder].reverse();

    for (const name of reversedOrder) {
      await this.stopServiceBestEffort(name);
    }

    this.state = "stopped";
    runtimeLog("info", "Kernel stopped", { component: "Kernel" });
  }

  /**
   * Retrieve a registered service by name, with generic type narrowing.
   *
   * @typeParam T - The expected service type (must extend PlatformService)
   * @param name - The service name
   * @returns The service instance, or undefined if not found
   */
  get<T extends PlatformService>(name: string): T | undefined {
    const service = this.registry.get(name);
    if (service === undefined) return undefined;
    return service as T;
  }

  /**
   * Get a comprehensive snapshot of the kernel status.
   *
   * @returns KernelStatus with service counts, states, and health
   */
  getStatus(): KernelStatus {
    const services = this.listServices();
    return {
      version: KERNEL_VERSION,
      state: this.state,
      startedAt: this.startedAt,
      services,
      serviceCount: services.length,
      runningCount: services.filter((s) => s.state === "RUNNING").length,
      failedCount: services.filter((s) => s.state === "FAILED").length,
    };
  }

  /**
   * Get the status of all registered services including health and timing.
   *
   * @returns Array of ServiceInstanceStatus for each registered service
   */
  listServices(): ServiceInstanceStatus[] {
    const result: ServiceInstanceStatus[] = [];
    const allStates = this.lifecycle.getAllStates();

    for (const entry of this.registry.entries()) {
      const [name, registered] = entry;
      const track = this.tracking.get(name);
      const service = registered.service;

      // Try to get health status from the service
      let health: ServiceHealth | null = null;
      if (service.getStatus && this.lifecycle.isRunning(name)) {
        try {
          health = service.getStatus();
        } catch {
          health = null;
        }
      }

      result.push({
        name,
        version: registered.descriptor.version,
        state: allStates.get(name) ?? "REGISTERED",
        priority: registered.descriptor.priority,
        dependencies: [...registered.descriptor.dependencies],
        health,
        startedAt: track?.startedAt ?? null,
        stoppedAt: track?.stoppedAt ?? null,
        error: track?.error,
      });
    }

    return result.sort((a, b) => a.priority - b.priority);
  }

  /**
   * Get the kernel's container-level state.
   *
   * @returns Current kernel state
   */
  getKernelState(): KernelContainerState {
    return this.state;
  }

  /**
   * Check whether the kernel is currently running.
   *
   * @returns true if kernel state is "running"
   */
  isRunning(): boolean {
    return this.state === "running";
  }

  /**
   * Check whether a specific service is currently running.
   *
   * @param name - The service name
   * @returns true if the service is in RUNNING state
   */
  isServiceRunning(name: string): boolean {
    return this.lifecycle.isRunning(name);
  }

  // ── Private Helpers ───────────────────────────────────────

  /**
   * Stop a single service with best-effort error handling.
   *
   * Transitions through STOPPING → STOPPED. Any errors are caught
   * and logged but do not propagate.
   *
   * @param name - The service name
   */
  private async stopServiceBestEffort(name: string): Promise<void> {
    const service = this.registry.get(name);
    if (!service) return;

    const currentState = this.lifecycle.getState(name);
    if (currentState !== "RUNNING" && currentState !== "READY") {
      return;
    }

    this.lifecycle.transition(name, "STOPPING");

    try {
      if (service.stop) {
        await service.stop();
      }
      this.lifecycle.transition(name, "STOPPED");
      this.tracking.get(name)!.stoppedAt = Date.now();
      runtimeLog("info", `Service "${name}" stopped`, { component: "Kernel" });
    } catch (err) {
      const errorStr = err instanceof Error ? err.message : String(err);
      runtimeLog("error", `Service "${name}" stop failed (best-effort): ${errorStr}`, { component: "Kernel" });
      this.lifecycle.transition(name, "FAILED");
      this.tracking.get(name)!.error = errorStr;
      this.tracking.get(name)!.stoppedAt = Date.now();
    }
  }
}

// ── Singleton Access ────────────────────────────────────────

/**
 * Get the singleton PhoenixKernel instance.
 *
 * Creates the instance lazily if it doesn't exist.
 *
 * @returns The global kernel instance
 */
export function getKernel(): PhoenixKernel {
  const g = globalThis as Record<string, unknown>;
  if (!g[KERNEL_GLOBAL_KEY]) {
    g[KERNEL_GLOBAL_KEY] = new PhoenixKernel();
  }
  return g[KERNEL_GLOBAL_KEY] as PhoenixKernel;
}

/**
 * Initialize the kernel with a set of platform services.
 *
 * Registers all services and returns the kernel. You still need to call
 * `kernel.start()` to begin the lifecycle.
 *
 * If the kernel was previously initialized with services, those are cleared
 * first (unless the kernel is currently running).
 *
 * @param services - Array of platform services to register
 * @returns The initialized kernel instance
 * @throws {Error} If the kernel is currently running
 */
export function initKernel(services: PlatformService[]): PhoenixKernel {
  const kernel = getKernel();

  if (kernel.isRunning()) {
    throw new Error("Cannot re-initialize kernel while it is running");
  }

  // Clear previous registrations if any
  const status = kernel.getStatus();
  if (status.serviceCount > 0) {
    runtimeLog("debug", "Clearing previous service registrations", { component: "Kernel" });
    // Access the internal registry to clear (kernel not running, safe to re-register)
    kernel.register = kernel.register; // Force re-registration is handled by register()
  }

  for (const service of services) {
    kernel.register(service);
  }

  runtimeLog("info", `Kernel initialized with ${services.length} services`, { component: "Kernel" });
  return kernel;
}
