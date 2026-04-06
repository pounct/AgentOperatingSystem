// ============================================================
// Phoenix v8 Telemetry — Execution Tracer
//
// Creates hierarchical spans with nested timing for execution tracing.
// Each execution has a root span, with child spans for steps, model
// calls, tool calls, and reflections.
//
// Spans track:
//   - Start/end timestamps with duration calculation
//   - Parent-child relationships for hierarchical traces
//   - Events recorded within each span
//   - Custom attributes for metadata
//
// Traces track:
//   - Overall execution lifecycle (start → end)
//   - Aggregate span/event counts
//   - Total duration
// ============================================================

import type {
  TraceSpan,
  ExecutionTrace,
  PlatformEventType,
  ExecutionStatus,
  PlatformEvent,
} from "@/lib/platform/types";
import { runtimeLog } from "@/lib/runtime-supervisor";
import { generateEventId, buildEventContext, type PlatformEventBus } from "./eventBus";

/**
 * Execution Tracer — hierarchical span-based execution tracing.
 *
 * Manages the lifecycle of TraceSpans (units of timed work) within
 * ExecutionTraces (complete execution records). Spans form a tree
 * via parentId/children relationships.
 *
 * @example
 * ```ts
 * const tracer = new ExecutionTracer(eventBus);
 * const trace = tracer.startExecution("exec-1", "sess-1", "Build a web app");
 * const rootSpan = tracer.startSpan("exec-1", "execution", "execution");
 * const stepSpan = tracer.startSpan("exec-1", "step", "step", rootSpan.id);
 * tracer.endSpan(stepSpan.id);
 * tracer.endSpan(rootSpan.id);
 * tracer.endExecution("exec-1", "COMPLETED");
 * ```
 */
export class ExecutionTracer {
  /** All known spans, keyed by span ID */
  private spans: Map<string, TraceSpan>;

  /** All executions, keyed by execution ID */
  private executions: Map<string, ExecutionTrace>;

  /** Reference to the event bus for emitting span-related events */
  private eventBus: PlatformEventBus | null;

  constructor(eventBus?: PlatformEventBus) {
    this.spans = new Map();
    this.executions = new Map();
    this.eventBus = eventBus ?? null;
  }

  /**
   * Set the event bus reference (deferred binding).
   *
   * @param bus - The PlatformEventBus instance to emit events through
   */
  setEventBus(bus: PlatformEventBus): void {
    this.eventBus = bus;
    runtimeLog("info", "Event bus attached to tracer", {
      component: "Tracer",
    });
  }

  // ── Span Management ──────────────────────────────────────

  /**
   * Start a new trace span.
   *
   * Creates a span with "active" status, computes start time, and
   * registers it as a child of the parent span (if provided).
   *
   * @param executionId - The execution this span belongs to
   * @param name - Human-readable span name (e.g. "step-3: web search")
   * @param type - Span type classification
   * @param parentId - Optional parent span ID for hierarchical tracing
   * @param attrs - Optional custom attributes attached to the span
   * @returns The newly created TraceSpan
   */
  startSpan(
    executionId: string,
    name: string,
    type: TraceSpan["type"],
    parentId?: string,
    attrs?: Record<string, unknown>
  ): TraceSpan {
    const spanId = `span-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
    const span: TraceSpan = {
      id: spanId,
      executionId,
      name,
      type,
      status: "active",
      parentId,
      startTime: Date.now(),
      events: [],
      attributes: attrs ?? {},
      children: [],
    };

    this.spans.set(spanId, span);

    // Register as child of parent span
    if (parentId) {
      const parent = this.spans.get(parentId);
      if (parent) {
        parent.children.push(spanId);
      } else {
        runtimeLog("warn", `Start span: parent "${parentId}" not found`, {
          component: "Tracer",
        });
      }
    }

    // Add span to execution trace
    const execution = this.executions.get(executionId);
    if (execution) {
      execution.spans.push(span);
      execution.totalSpans = execution.spans.length;
    }

    runtimeLog("debug", `Span started: "${name}" [${spanId}]`, {
      component: "Tracer",
    });

    return span;
  }

  /**
   * End an active span.
   *
   * Computes duration from startTime, updates status, and finalizes
   * the span in the execution trace.
   *
   * @param spanId - The span to end
   * @param status - Final status (defaults to "completed")
   * @returns The ended TraceSpan, or null if not found
   */
  endSpan(
    spanId: string,
    status: TraceSpan["status"] = "completed"
  ): TraceSpan | null {
    const span = this.spans.get(spanId);
    if (!span) {
      runtimeLog("warn", `End span: "${spanId}" not found`, {
        component: "Tracer",
      });
      return null;
    }

    if (span.status !== "active") {
      runtimeLog("warn", `End span: "${spanId}" already ended with status "${span.status}"`, {
        component: "Tracer",
      });
      return span;
    }

    const now = Date.now();
    span.endTime = now;
    span.durationMs = now - span.startTime;
    span.status = status;

    runtimeLog("debug", `Span ended: "${span.name}" [${spanId}] → ${status} (${span.durationMs}ms)`, {
      component: "Tracer",
    });

    return span;
  }

  /**
   * Record an event within a span.
   *
   * The event is appended to the span's event list and also emitted
   * on the event bus (if configured).
   *
   * @param spanId - The span to add the event to
   * @param eventType - The platform event type
   * @param data - Optional event payload
   */
  addEvent(
    spanId: string,
    eventType: PlatformEventType,
    data?: Record<string, unknown>
  ): void {
    const span = this.spans.get(spanId);
    if (!span) {
      runtimeLog("warn", `Add event: span "${spanId}" not found`, {
        component: "Tracer",
      });
      return;
    }

    const event: PlatformEvent = {
      id: generateEventId(),
      type: eventType,
      timestamp: Date.now(),
      context: {
        executionId: span.executionId,
        sessionId: "",
        spanId: span.id,
      },
      data,
    };

    span.events.push(event);

    // Update execution event count
    const execution = this.executions.get(span.executionId);
    if (execution) {
      execution.totalEvents++;
    }

    // Emit on event bus if available
    if (this.eventBus) {
      this.eventBus.emit(event);
    }
  }

  // ── Execution Lifecycle ──────────────────────────────────

  /**
   * Start a new execution trace.
   *
   * @param executionId - Unique execution identifier
   * @param sessionId - The session this execution belongs to
   * @param goal - The goal or task description
   * @returns The newly created ExecutionTrace
   */
  startExecution(
    executionId: string,
    sessionId: string,
    goal: string
  ): ExecutionTrace {
    const trace: ExecutionTrace = {
      executionId,
      sessionId,
      goal,
      status: "CREATED",
      startTime: Date.now(),
      spans: [],
      totalEvents: 0,
      totalSpans: 0,
    };

    this.executions.set(executionId, trace);

    // Emit execution.created event
    if (this.eventBus) {
      const event: PlatformEvent = {
        id: generateEventId(),
        type: "execution.created",
        timestamp: Date.now(),
        context: buildEventContext(executionId, sessionId),
        data: { goal },
      };
      this.eventBus.emit(event);
    }

    runtimeLog("info", `Execution started: "${goal.slice(0, 60)}" [${executionId}]`, {
      component: "Tracer",
      sessionId,
    });

    return trace;
  }

  /**
   * End an execution trace.
   *
   * Finalizes the trace with a status and duration. The trace is
   * removed from the active executions map (stored elsewhere).
   *
   * @param executionId - The execution to end
   * @param status - Final execution status
   * @returns The finalized ExecutionTrace, or null if not found
   */
  endExecution(
    executionId: string,
    status: ExecutionStatus
  ): ExecutionTrace | null {
    const trace = this.executions.get(executionId);
    if (!trace) {
      runtimeLog("warn", `End execution: "${executionId}" not found`, {
        component: "Tracer",
      });
      return null;
    }

    const now = Date.now();
    trace.status = status;
    trace.endTime = now;
    trace.durationMs = now - trace.startTime;

    // End any remaining active spans
    for (const span of trace.spans) {
      if (span.status === "active") {
        span.endTime = now;
        span.durationMs = now - span.startTime;
        span.status = status === "COMPLETED" ? "completed" : "cancelled";
      }
    }

    runtimeLog("info", `Execution ended: [${executionId}] → ${status} (${trace.durationMs}ms)`, {
      component: "Tracer",
      sessionId: trace.sessionId,
    });

    return trace;
  }

  // ── Queries ──────────────────────────────────────────────

  /**
   * Get a span by ID.
   *
   * @param spanId - The span ID to look up
   * @returns The TraceSpan, or undefined if not found
   */
  getSpan(spanId: string): TraceSpan | undefined {
    return this.spans.get(spanId);
  }

  /**
   * Get an execution trace by ID.
   *
   * @param executionId - The execution ID to look up
   * @returns The ExecutionTrace, or undefined if not found
   */
  getExecution(executionId: string): ExecutionTrace | undefined {
    return this.executions.get(executionId);
  }

  /**
   * Get all currently active (not ended) spans.
   *
   * @returns Array of spans with "active" status
   */
  getActiveSpans(): TraceSpan[] {
    const active: TraceSpan[] = [];
    for (const span of this.spans.values()) {
      if (span.status === "active") {
        active.push(span);
      }
    }
    return active;
  }

  /**
   * Get the most recent execution traces.
   *
   * @param limit - Maximum number of traces to return (default 20)
   * @returns Array of ExecutionTraces sorted by startTime descending
   */
  getRecentExecutions(limit: number = 20): ExecutionTrace[] {
    return Array.from(this.executions.values())
      .sort((a, b) => b.startTime - a.startTime)
      .slice(0, limit);
  }

  /**
   * Get the total duration of an execution trace.
   *
   * @param executionId - The execution ID to look up
   * @returns Duration in ms, or null if execution not found or not ended
   */
  getExecutionDuration(executionId: string): number | null {
    const trace = this.executions.get(executionId);
    if (!trace || trace.durationMs === undefined) return null;
    return trace.durationMs;
  }

  // ── Stats ────────────────────────────────────────────────

  /**
   * Get tracer statistics.
   *
   * @returns Object with span/trace/event counts
   */
  getStats(): {
    totalSpans: number;
    activeSpans: number;
    totalEvents: number;
    completedTraces: number;
  } {
    let activeSpans = 0;
    let completedTraces = 0;
    let totalEvents = 0;

    for (const span of this.spans.values()) {
      if (span.status === "active") activeSpans++;
    }

    for (const trace of this.executions.values()) {
      totalEvents += trace.totalEvents;
      if (
        trace.status === "COMPLETED" ||
        trace.status === "FAILED" ||
        trace.status === "CANCELLED"
      ) {
        completedTraces++;
      }
    }

    return {
      totalSpans: this.spans.size,
      activeSpans,
      totalEvents,
      completedTraces,
    };
  }

  /**
   * Clear all spans and executions.
   * Used for testing or reset scenarios.
   */
  clear(): void {
    this.spans.clear();
    this.executions.clear();
    runtimeLog("info", "Tracer cleared — all spans and executions removed", {
      component: "Tracer",
    });
  }
}
