/**
 * POST /api/gateway/generate
 *
 * Proxies generate requests with automatic retry across providers.
 * v5: Structured logging with request IDs, cost tracking,
 * adaptive routing with cost awareness.
 */

import { NextRequest, NextResponse } from "next/server";
import {
  getProviders,
  AVAILABLE_MODELS,
  ensureProvidersProbed,
  withRetry,
  smartRoute,
  startRecoveryLoop,
  generateRequestId,
  logStructured,
  recordCost,
} from "@/lib/providers";
import type { ProviderEndpoint } from "@/lib/providers";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  ensureProvidersProbed();
  startRecoveryLoop();

  const requestId = generateRequestId();

  try {
    const body = await request.json();
    const { prompt, model: requestedModel, auto_route } = body as {
      prompt: string;
      model?: string;
      auto_route?: boolean;
    };

    // Smart routing: auto-detect task and select optimal model
    let selectedModel = requestedModel || "llama3.2:3b";
    let routedTask: string | null = null;
    let decisionPath = "direct";

    if ((!requestedModel || auto_route) && prompt) {
      const routeResult = smartRoute(prompt);
      selectedModel = routeResult.model;
      routedTask = routeResult.task;
      decisionPath = `auto_route.${routeResult.task}`;

      logStructured({
        level: "info",
        requestId,
        component: "ROUTER",
        message: `Auto-routed task '${routeResult.task}' → model ${routeResult.model}`,
        decisionPath,
        metadata: { promptLength: prompt.length },
      });
    }

    // Validate model exists
    if (!AVAILABLE_MODELS[selectedModel]) {
      logStructured({
        level: "error",
        requestId,
        component: "VALIDATE",
        message: `Model "${selectedModel}" not found`,
        decisionPath: "error.model_not_found",
      });

      return NextResponse.json(
        {
          error: {
            code: "MODEL_NOT_FOUND",
            message: `Model "${selectedModel}" not found. Available: ${Object.keys(AVAILABLE_MODELS).join(", ")}`,
            details: null,
            request_id: requestId,
          },
        },
        { status: 404 }
      );
    }

    logStructured({
      level: "info",
      requestId,
      component: "GENERATE",
      message: `Processing generate request (model: ${selectedModel})`,
      decisionPath,
    });

    // Execute with retry across fallback chain
    const result = await withRetry(
      async (provider: ProviderEndpoint) => {
        const timeoutMs = provider.timeoutMs || 60000;
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), timeoutMs);

        const res = await fetch(`${provider.url}/api/generate`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ model: selectedModel, prompt, stream: false }),
          signal: controller.signal,
        });
        clearTimeout(timeout);

        if (!res.ok) {
          throw new Error(`Upstream ${provider.name} returned ${res.status}`);
        }

        return res.json();
      },
      { requestId, model: selectedModel }
    );

    if (!result.success || !result.data) {
      return NextResponse.json(
        {
          error: {
            code: "SERVICE_UNAVAILABLE",
            message: `All providers failed after ${result.attempts} attempts`,
            details: {
              attempts: result.attempts,
              errors: result.errors,
              providers: getProviders().map((p) => ({
                name: p.name,
                tier: p.tier,
                state: p.circuitState,
                failures: p.failureCount,
                score: Math.round(p.score),
                confidence: Math.round(p.confidence.score),
                is_last_resort: p.isLastResort || false,
              })),
            },
            request_id: requestId,
          },
        },
        { status: 503 }
      );
    }

    const data = result.data;
    const inputTokens = data.prompt_eval_count || 0;
    const outputTokens = data.eval_count || 0;

    // Record cost
    recordCost(selectedModel, result.provider?.name || "unknown", inputTokens, outputTokens, 0);

    logStructured({
      level: "info",
      requestId,
      component: "GENERATE",
      message: `Request completed successfully`,
      provider: result.provider?.name,
      latencyMs: result.latencyMs,
      decisionPath: `${decisionPath}.success`,
      metadata: { inputTokens, outputTokens, retryAttempts: result.attempts },
    });

    return NextResponse.json({
      response: data.response || data.message?.content || "",
      model: selectedModel,
      provider: result.provider?.name || "unknown",
      provider_tier: result.provider?.tier || "free",
      provider_url: result.provider?.url || "",
      latency_ms: result.latencyMs,
      cached: data.cached || false,
      request_id: requestId,
      routed_task: routedTask,
      retry_attempts: result.attempts,
      usage: {
        input_tokens: inputTokens,
        output_tokens: outputTokens,
      },
      cost: 0.0,
    });
  } catch (err) {
    logStructured({
      level: "error",
      requestId,
      component: "GENERATE",
      message: `Invalid request body`,
      decisionPath: "error.bad_request",
    });

    return NextResponse.json(
      { error: { code: "BAD_REQUEST", message: "Invalid request body", details: null, request_id: requestId } },
      { status: 400 }
    );
  }
}
