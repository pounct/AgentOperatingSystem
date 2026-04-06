// ============================================================
// Phoenix v8 Execution Engine — Execution Context Builder
//
// Creates scoped context objects for events and traces.
// Context objects carry correlation IDs (executionId, sessionId,
// stepId, etc.) through the execution pipeline, enabling
// distributed tracing and structured log correlation.
//
// All functions are pure — no side effects, no I/O.
// ============================================================

import type { ExecutionContext } from "@/lib/platform/types";

/**
 * Create a new execution context with the provided parameters.
 *
 * The returned context is a frozen-eligible plain object that
 * carries correlation identifiers through the execution pipeline.
 * Only `executionId` and `sessionId` are required — all other
 * fields are optional tracing identifiers.
 *
 * @param params - Context parameters
 * @param params.executionId - Unique execution identifier (required)
 * @param params.sessionId - Parent session identifier (required)
 * @param params.stepId - Current step identifier
 * @param params.spanId - OpenTelemetry-compatible span identifier
 * @param params.requestId - HTTP request correlation ID
 * @param params.agentId - Agent instance identifier
 * @param params.metadata - Arbitrary key-value metadata for tracing
 * @returns A new ExecutionContext with all provided fields
 *
 * @example
 * ```ts
 * const ctx = createExecutionContext({
 *   executionId: "exec_abc123",
 *   sessionId: "sess_def456",
 *   stepId: "step_001",
 * });
 * ```
 */
export function createExecutionContext(params: {
  executionId: string;
  sessionId: string;
  stepId?: string;
  spanId?: string;
  requestId?: string;
  agentId?: string;
  metadata?: Record<string, unknown>;
}): ExecutionContext {
  return {
    executionId: params.executionId,
    sessionId: params.sessionId,
    stepId: params.stepId,
    spanId: params.spanId,
    requestId: params.requestId,
    agentId: params.agentId,
    metadata: params.metadata,
  };
}

/**
 * Merge a base execution context with partial overrides.
 *
 * Creates a new context object — the base is never mutated.
 * Override fields replace base fields; undefined override
 * fields are ignored (base values preserved). Metadata is
 * shallow-merged when both base and override provide it.
 *
 * @param base - The base execution context
 * @param overrides - Partial fields to override in the base
 * @returns A new ExecutionContext with overrides applied
 *
 * @example
 * ```ts
 * const childCtx = mergeContext(parentCtx, {
 *   stepId: "step_002",
 *   metadata: { retryCount: 2 },
 * });
 * ```
 */
export function mergeContext(
  base: ExecutionContext,
  overrides: Partial<ExecutionContext>
): ExecutionContext {
  const merged: ExecutionContext = {
    executionId: base.executionId,
    sessionId: base.sessionId,
    stepId: base.stepId,
    spanId: base.spanId,
    requestId: base.requestId,
    agentId: base.agentId,
    metadata: base.metadata ? { ...base.metadata } : undefined,
  };

  if (overrides.stepId !== undefined) merged.stepId = overrides.stepId;
  if (overrides.spanId !== undefined) merged.spanId = overrides.spanId;
  if (overrides.requestId !== undefined) merged.requestId = overrides.requestId;
  if (overrides.agentId !== undefined) merged.agentId = overrides.agentId;

  // Shallow-merge metadata
  if (overrides.metadata !== undefined) {
    if (merged.metadata) {
      merged.metadata = { ...merged.metadata, ...overrides.metadata };
    } else {
      merged.metadata = { ...overrides.metadata };
    }
  }

  return merged;
}

/**
 * Convert an execution context into structured log fields.
 *
 * Produces a flat Record<string, string> suitable for attaching
 * to log entries, telemetry events, or trace attributes. All
 * ID fields are truncated to 8 characters for readability while
 * still being unique enough for correlation.
 *
 * @param ctx - The execution context to convert
 * @returns Flat key-value map of log fields
 *
 * @example
 * ```ts
 * const fields = contextToLogFields(ctx);
 * // { execution_id: "abc12345", session_id: "def45678", step_id: "step001" }
 * ```
 */
export function contextToLogFields(ctx: ExecutionContext): Record<string, string> {
  const fields: Record<string, string> = {
    execution_id: ctx.executionId.slice(0, 8),
    session_id: ctx.sessionId.slice(0, 8),
  };

  if (ctx.stepId) fields.step_id = ctx.stepId.slice(0, 8);
  if (ctx.spanId) fields.span_id = ctx.spanId.slice(0, 8);
  if (ctx.requestId) fields.request_id = ctx.requestId.slice(0, 8);
  if (ctx.agentId) fields.agent_id = ctx.agentId.slice(0, 8);

  // Flatten metadata into dot-notation fields
  if (ctx.metadata) {
    for (const [key, value] of Object.entries(ctx.metadata)) {
      const safeKey = key.replace(/[^a-zA-Z0-9_]/g, "_");
      fields[`meta.${safeKey}`] = typeof value === "string" ? value : JSON.stringify(value);
    }
  }

  return fields;
}
