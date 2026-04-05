/**
 * POST /api/gateway/chat/completions
 *
 * Proxies OpenAI-compatible chat completion requests with retry.
 * v4: Smart routing, exponential backoff, dynamic scoring, streaming,
 * tier-based fallback, last resort support.
 */

import { NextRequest, NextResponse } from "next/server";
import {
  getProviders,
  AVAILABLE_MODELS,
  ensureProvidersProbed,
  withRetry,
  smartRoute,
  startRecoveryLoop,
} from "@/lib/providers";
import type { ProviderEndpoint } from "@/lib/providers";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  ensureProvidersProbed();
  startRecoveryLoop();

  try {
    const body = await request.json();
    const { messages, model: requestedModel, stream, auto_route } = body as {
      model?: string;
      messages: Array<{ role: string; content: string }>;
      stream?: boolean;
      auto_route?: boolean;
    };

    // Smart routing
    let selectedModel = requestedModel || "llama3.2:3b";
    let routedTask: string | null = null;

    if ((!requestedModel || auto_route) && messages?.length > 0) {
      const lastMessage = messages[messages.length - 1]?.content || "";
      const routeResult = smartRoute(lastMessage);
      selectedModel = routeResult.model;
      routedTask = routeResult.task;
    }

    // Validate model exists
    if (!AVAILABLE_MODELS[selectedModel]) {
      return NextResponse.json(
        {
          error: {
            message: `Model "${selectedModel}" not found. Available: ${Object.keys(AVAILABLE_MODELS).join(", ")}`,
            type: "invalid_request_error",
            code: "model_not_found",
          },
        },
        { status: 404 }
      );
    }

    // Streaming mode
    if (stream) {
      const result = await withRetry(
        async (provider: ProviderEndpoint) => {
          const timeoutMs = provider.timeoutMs || 60000;
          const controller = new AbortController();
          const timeout = setTimeout(() => controller.abort(), timeoutMs);

          const res = await fetch(`${provider.url}/api/chat`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ model: selectedModel, messages, stream: true }),
            signal: controller.signal,
          });
          clearTimeout(timeout);

          if (!res.ok) {
            throw new Error(`Upstream ${provider.name} returned ${res.status}`);
          }

          return res;
        }
      );

      if (!result.success || !result.data) {
        return NextResponse.json(
          {
            error: {
              message: `All providers failed after ${result.attempts} attempts`,
              type: "server_error",
              code: "service_unavailable",
            },
          },
          { status: 503 }
        );
      }

      return new NextResponse(result.data.body, {
        headers: {
          "Content-Type": "text/event-stream",
          "Cache-Control": "no-cache",
          Connection: "keep-alive",
          "X-Provider": result.provider?.name || "unknown",
          "X-Provider-Tier": result.provider?.tier || "free",
          "X-Routed-Task": routedTask || "none",
          "X-Retry-Attempts": String(result.attempts),
          "X-Confidence": String(result.provider ? Math.round(result.provider.confidence.score) : 0),
        },
      });
    }

    // Non-streaming mode
    const result = await withRetry(
      async (provider: ProviderEndpoint) => {
        const timeoutMs = provider.timeoutMs || 60000;
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), timeoutMs);

        const res = await fetch(`${provider.url}/api/chat`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ model: selectedModel, messages, stream: false }),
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
      return NextResponse.json(
        {
          error: {
            message: `All providers failed after ${result.attempts} attempts`,
            type: "server_error",
            code: "service_unavailable",
          },
        },
        { status: 503 }
      );
    }

    const data = result.data;
    const content = data.message?.content || data.response || "";

    return NextResponse.json({
      id: `chatcmpl-${Date.now()}`,
      object: "chat.completion",
      created: Math.floor(Date.now() / 1000),
      model: selectedModel,
      choices: [
        {
          index: 0,
          message: { role: "assistant", content },
          finish_reason: "stop",
        },
      ],
      usage: {
        prompt_tokens: data.prompt_eval_count || 0,
        completion_tokens: data.eval_count || 0,
        total_tokens: (data.prompt_eval_count || 0) + (data.eval_count || 0),
      },
      provider: result.provider?.name || "unknown",
      provider_tier: result.provider?.tier || "free",
      routed_task: routedTask,
      retry_attempts: result.attempts,
      latency_ms: result.latencyMs,
      confidence: result.provider ? Math.round(result.provider.confidence.score) : 0,
      cost: 0.0,
    });
  } catch (err) {
    return NextResponse.json(
      { error: { code: "BAD_REQUEST", message: "Invalid request body", details: null, request_id: `req_${Date.now()}` } },
      { status: 400 }
    );
  }
}
