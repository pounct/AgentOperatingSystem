// ============================================================
// Phoenix v8 Telemetry — Platform Event Bus
//
// Typed pub/sub system for all platform events.
// Maintains a ring buffer of event history for replay and debugging.
//
// Every event flows through the bus:
//   Source → emit(event) → history push (sync) → queueMicrotask([handler1, handler2, ...]) (async)
// ============================================================

import type {
  PlatformEventType,
  PlatformEvent,
  ExecutionContext,
} from "@/lib/platform/types";
import { runtimeLog } from "@/lib/runtime-supervisor";

/** Event handler function type */
export type EventHandler = (event: PlatformEvent) => void;

/** Options for querying event history */
export interface HistoryQueryOptions {
  /** Filter by event type */
  type?: PlatformEventType;
  /** Only events after this timestamp (ms) */
  since?: number;
  /** Maximum number of events to return */
  limit?: number;
}

/** Maximum events stored in the ring buffer before eviction */
const HISTORY_MAX_SIZE = 1000;

/**
 * Platform Event Bus — typed pub/sub for all Phoenix events.
 *
 * Features:
 *  - Typed event handlers per PlatformEventType
 *  - Ring buffer history (max 1000 events) for debugging and replay
 *  - Unsubscribe function returned from `on()`
 *  - Filtered history queries by type, time, and limit
 *
 * @example
 * ```ts
 * const bus = new PlatformEventBus();
 * const unsub = bus.on("execution.created", (event) => {
 *   console.log("New execution:", event.context.executionId);
 * });
 * // Later: unsub(); // Clean up
 * ```
 */
export class PlatformEventBus {
  /** Registered event handlers, keyed by event type */
  private handlers: Map<PlatformEventType, Set<EventHandler>>;

  /** Ring buffer of past events (FIFO eviction when over max) */
  private history: PlatformEvent[];

  /** Maximum size of the history ring buffer */
  private readonly maxHistorySize: number;

  constructor(maxHistorySize: number = HISTORY_MAX_SIZE) {
    this.handlers = new Map();
    this.history = [];
    this.maxHistorySize = maxHistorySize;
  }

  /**
   * Subscribe to an event type.
   *
   * @param type - The platform event type to listen for
   * @param handler - Callback invoked when events of this type are emitted
   * @returns An unsubscribe function that removes this handler
   */
  on(type: PlatformEventType, handler: EventHandler): () => void {
    if (!this.handlers.has(type)) {
      this.handlers.set(type, new Set());
    }
    this.handlers.get(type)!.add(handler);

    runtimeLog("debug", `Event handler registered for "${type}"`, {
      component: "EventBus",
    });

    // Return unsubscribe function
    return () => {
      this.off(type, handler);
    };
  }

  /**
   * Remove a specific handler for an event type.
   *
   * @param type - The event type the handler was registered on
   * @param handler - The exact handler function reference to remove
   */
  off(type: PlatformEventType, handler: EventHandler): void {
    const typeHandlers = this.handlers.get(type);
    if (!typeHandlers) return;

    typeHandlers.delete(handler);

    // Clean up empty handler sets to avoid memory leaks
    if (typeHandlers.size === 0) {
      this.handlers.delete(type);
    }

    runtimeLog("debug", `Event handler removed for "${type}"`, {
      component: "EventBus",
    });
  }

  /**
   * Emit a platform event to all registered handlers (non-blocking).
   *
   * The event is pushed to the history ring buffer synchronously (O(1)).
   * Handler dispatch is deferred to the next microtask via `queueMicrotask()`,
   * so the caller is never blocked by handler execution.
   *
   * Handler errors are caught individually and logged — they never
   * propagate back to the caller or affect other handlers.
   *
   * Use {@link emitSync} if synchronous dispatch is explicitly needed
   * (e.g. tests, shutdown sequences).
   *
   * @param event - The complete PlatformEvent to emit
   */
  emit(event: PlatformEvent): void {
    // Push to history ring buffer synchronously (O(1), fast)
    this.history.push(event);
    if (this.history.length > this.maxHistorySize) {
      this.history.shift();
    }

    // Snapshot handlers at emit time to avoid concurrent modification
    // and dispatch asynchronously via queueMicrotask (non-blocking)
    const typeHandlers = this.handlers.get(event.type);
    if (typeHandlers) {
      const handlersSnapshot = Array.from(typeHandlers);
      queueMicrotask(() => {
        for (const handler of handlersSnapshot) {
          try {
            handler(event);
          } catch (err) {
            const errorStr =
              err instanceof Error ? err.message : String(err);
            runtimeLog("error", `Event handler error for "${event.type}": ${errorStr}`, {
              component: "EventBus",
            });
          }
        }
      });
    }

    runtimeLog("debug", `Event emitted: "${event.type}" [${event.id}]`, {
      component: "EventBus",
    });
  }

  /**
   * Emit a platform event with synchronous handler dispatch.
   *
   * Identical to {@link emit} except handlers are invoked immediately
   * in the same call stack. Use sparingly — only when ordering guarantees
   * are required (e.g. tests, shutdown sequences, initialization).
   *
   * The event is still pushed to the history ring buffer before handlers run.
   *
   * @param event - The complete PlatformEvent to emit
   */
  emitSync(event: PlatformEvent): void {
    // Push to history ring buffer synchronously
    this.history.push(event);
    if (this.history.length > this.maxHistorySize) {
      this.history.shift();
    }

    // Dispatch to all handlers synchronously
    const typeHandlers = this.handlers.get(event.type);
    if (typeHandlers) {
      for (const handler of typeHandlers) {
        try {
          handler(event);
        } catch (err) {
          const errorStr =
            err instanceof Error ? err.message : String(err);
          runtimeLog("error", `Event handler error for "${event.type}": ${errorStr}`, {
            component: "EventBus",
          });
        }
      }
    }

    runtimeLog("debug", `Event emitted (sync): "${event.type}" [${event.id}]`, {
      component: "EventBus",
    });
  }

  /**
   * Query the event history with optional filters.
   *
   * Events are returned in chronological order (oldest first).
   *
   * @param options - Filter criteria (type, since timestamp, limit)
   * @returns Array of matching PlatformEvents
   */
  getHistory(options?: HistoryQueryOptions): PlatformEvent[] {
    let results = this.history;

    // Filter by type
    if (options?.type) {
      results = results.filter((e) => e.type === options.type);
    }

    // Filter by timestamp (inclusive)
    if (options?.since !== undefined) {
      results = results.filter((e) => e.timestamp >= options.since!);
    }

    // Apply limit (from the end — most recent events)
    if (options?.limit !== undefined && options.limit > 0) {
      const start = Math.max(0, results.length - options.limit);
      results = results.slice(start);
    }

    return results;
  }

  /**
   * Get the total number of events currently stored in history.
   *
   * @returns The count of events in the ring buffer
   */
  getHistoryCount(): number {
    return this.history.length;
  }

  /**
   * Clear all events from the history ring buffer.
   */
  clearHistory(): void {
    this.history = [];
    runtimeLog("info", "Event history cleared", { component: "EventBus" });
  }
}

// ── Helper ──────────────────────────────────────────────────

/**
 * Generate a unique event ID.
 * Format: `{timestamp}-{random7chars}`
 */
export function generateEventId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

/**
 * Build a minimal ExecutionContext for event creation.
 *
 * @param executionId - The execution this event belongs to
 * @param sessionId - The session this event belongs to
 * @param extra - Optional additional context fields
 * @returns A ExecutionContext object
 */
export function buildEventContext(
  executionId: string,
  sessionId: string,
  extra?: Partial<ExecutionContext>
): ExecutionContext {
  return {
    executionId,
    sessionId,
    ...extra,
  };
}
