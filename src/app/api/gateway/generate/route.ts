/**
 * POST /api/gateway/generate
 *
 * Proxies generate requests with automatic retry across providers.
 * Uses provider adapter for routing logic + fallback chain.
 * v2: Smart routing, retry with fallback, per-provider timeout.
 */

import { NextRequest, NextResponse } from "next/server";
import {
  providerEndpoints,
  AVAILABLE_MODELS,
  recordRequest,
  withRetry,
  smartRoute,
} from "@/lib/providers";
import type { ProviderEndpoint } from "@/lib/providers";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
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

    if ((!requestedModel || auto_route) && prompt) {
      const routeResult = smartRoute(prompt);
      selectedModel = routeResult.model;
      routedTask = routeResult.task;
    }

    // Validate model exists
    if (!AVAILABLE_MODELS[selectedModel]) {
      return NextResponse.json(
        {
          error: {
            code: "MODEL_NOT_FOUND",
            message: `Model "${selectedModel}" not found. Available: ${Object.keys(AVAILABLE_MODELS).join(", ")}`,
            details: null,
            request_id: `req_${Date.now()}`,
          },
        },
        { status: 404 }
      );
    }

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
      }
    );

    if (!result.success || !result.data) {
      recordRequest(false, result.latencyMs);
      return NextResponse.json(
        {
          error: {
            code: "SERVICE_UNAVAILABLE",
            message: `All providers failed after ${result.attempts} attempts`,
            details: {
              attempts: result.attempts,
              errors: result.errors,
              providers: providerEndpoints.map((p) => ({
                name: p.name,
                state: p.circuitState,
                failures: p.failureCount,
              })),
            },
            request_id: `req_${Date.now()}`,
          },
        },
        { status: 503 }
      );
    }

    recordRequest(true, result.latencyMs);
    const data = result.data;

    return NextResponse.json({
      response: data.response || data.message?.content || "",
      model: selectedModel,
      provider: result.provider?.name || "unknown",
      provider_url: result.provider?.url || "",
      latency_ms: result.latencyMs,
      cached: data.cached || false,
      request_id: `req_${Date.now()}`,
      routed_task: routedTask,
      retry_attempts: result.attempts,
      usage: {
        input_tokens: data.prompt_eval_count || 0,
        output_tokens: data.eval_count || 0,
      },
      cost: 0.0,
    });
  } catch (err) {
    recordRequest(false, 0);
    return NextResponse.json(
      { error: { code: "BAD_REQUEST", message: "Invalid request body", details: null, request_id: `req_${Date.now()}` } },
      { status: 400 }
    );
  }
}
