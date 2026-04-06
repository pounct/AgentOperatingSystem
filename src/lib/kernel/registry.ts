// ============================================================
// Phoenix v8 Kernel — Service Registry
//
// Name→service mapping with metadata. Each registered service
// gets an immutable snapshot of its descriptor and a timestamp
// for observability.
// ============================================================

import type { PlatformService, ServiceDescriptor } from "@/lib/platform/types";
import { runtimeLog } from "@/lib/runtime-supervisor";

/** Internal representation of a registered service with tracking metadata. */
export interface RegisteredService {
  /** The platform service instance */
  service: PlatformService;
  /** Immutable copy of the service descriptor at registration time */
  descriptor: ServiceDescriptor;
  /** Timestamp when the service was registered (ms since epoch) */
  registeredAt: number;
}

/**
 * Service Registry — central name→service mapping for the Phoenix Kernel.
 *
 * Responsibilities:
 *  - Prevent duplicate registrations by name
 *  - Store an immutable descriptor snapshot alongside each service
 *  - Provide enumeration and lookup APIs
 *
 * @example
 * ```ts
 * const registry = new ServiceRegistry();
 * registry.register(myService);
 * const svc = registry.get("scheduler");
 * console.log(registry.list()); // [{ name, version, ... }]
 * ```
 */
export class ServiceRegistry {
  private services: Map<string, RegisteredService> = new Map();

  /**
   * Register a platform service by its descriptor name.
   *
   * If a service with the same name is already registered, the previous
   * entry is replaced and a warning is logged.
   *
   * @param service - The platform service to register
   * @throws {Error} If the service has no descriptor or empty name
   */
  register(service: PlatformService): void {
    const { name } = service.descriptor;
    if (!name || name.trim().length === 0) {
      throw new Error("Service registration requires a non-empty descriptor name");
    }

    const existing = this.services.get(name);
    if (existing) {
      runtimeLog("warn", `Service "${name}" already registered — replacing previous instance`, { component: "Kernel.Registry" });
    }

    this.services.set(name, {
      service,
      descriptor: { ...service.descriptor, dependencies: [...service.descriptor.dependencies] },
      registeredAt: Date.now(),
    });
  }

  /**
   * Retrieve a registered service by name.
   *
   * @param name - The unique service name
   * @returns The platform service instance, or undefined if not found
   */
  get(name: string): PlatformService | undefined {
    return this.services.get(name)?.service;
  }

  /**
   * Check whether a service with the given name is registered.
   *
   * @param name - The service name to check
   * @returns true if the service exists in the registry
   */
  has(name: string): boolean {
    return this.services.has(name);
  }

  /**
   * List all registered service descriptors.
   *
   * Returns immutable snapshots (not the live descriptor objects) so
   * callers cannot mutate registry state.
   *
   * @returns Array of service descriptors sorted by priority ascending
   */
  list(): ServiceDescriptor[] {
    const descriptors: ServiceDescriptor[] = [];
    for (const entry of this.services.values()) {
      descriptors.push({ ...entry.descriptor, dependencies: [...entry.descriptor.dependencies] });
    }
    return descriptors.sort((a, b) => a.priority - b.priority);
  }

  /**
   * Get the total number of registered services.
   *
   * @returns Service count
   */
  count(): number {
    return this.services.size;
  }

  /**
   * Get the internal registered service record with tracking metadata.
   *
   * @param name - The service name
   * @returns The registered service record, or undefined if not found
   */
  getRegistered(name: string): RegisteredService | undefined {
    return this.services.get(name);
  }

  /**
   * Remove all registered services.
   */
  clear(): void {
    this.services.clear();
  }

  /**
   * Get all registered service entries (internal use by container).
   *
   * @returns Iterable of [name, RegisteredService] pairs
   */
  entries(): IterableIterator<[string, RegisteredService]> {
    return this.services.entries();
  }
}
