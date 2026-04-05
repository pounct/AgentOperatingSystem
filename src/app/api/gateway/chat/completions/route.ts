/**
 * POST /api/gateway/chat/completions
 * Proxies OpenAI-compatible chat completion requests to the best OllamaFreeAPI provider
 */

import { NextRequest, NextResponse } from "next/server";
import {
  findBestProvider,
  recordSuccess,
  recordFailure,
  providerEndpoints,
  REQUEST_TIMEOUT_MS,
} from "../../lib/models";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { messages, model: requestedModel, stream } = body as {
      model?: string;
      messages: Array<{ role: string; content: string }>;
      stream?: boolean;
    };

    const selectedModel = requestedModel || "llama3.2:3b";
    const provider = findBestProvider();

    if (!provider) {
      return NextResponse.json(
        {
          error: {
            message: "All free Ollama endpoints are unavailable",
            type: "server_error",
            code: "service_unavailable",
          },
        },
        { status: 503 }
      );
    }

    const startTime = Date.now();

    try {
      if (stream) {
        // Streaming mode — proxy the SSE stream directly
        const controller = new AbortController();
        const timeout = setTimeout(
          () => controller.abort(),
          REQUEST_TIMEOUT_MS
        );

        const res = await fetch(`${provider.url}/api/chat`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            model: selectedModel,
            messages,
            stream: true,
          }),
          signal: controller.signal,
        });
        clearTimeout(timeout);

        // Proxy the upstream SSE response
        return new NextResponse(res.body, {
          headers: {
            "Content-Type": "text/event-stream",
            "Cache-Control": "no-cache",
            Connection: "keep-alive",
          },
        });
      }

      // Non-streaming mode
      const controller = new AbortController();
      const timeout = setTimeout(
        () => controller.abort(),
        REQUEST_TIMEOUT_MS
      );

      const res = await fetch(`${provider.url}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: selectedModel,
          messages,
          stream: false,
        }),
        signal: controller.signal,
      });
      clearTimeout(timeout);

      if (!res.ok) {
        recordFailure(provider);
        return NextResponse.json(
          {
            error: {
              message: `Upstream ${provider.name} returned ${res.status}`,
              type: "server_error",
              code: "upstream_error",
            },
          },
          { status: 502 }
        );
      }

      const data = await res.json();
      const latencyMs = Date.now() - startTime;
      recordSuccess(provider, latencyMs);

      const content = data.message?.content || data.response || "";

      return NextResponse.json({
        id: `chatcmpl-${Date.now()}`,
        object: "chat.completion",
        created: Math.floor(Date.now() / 1000),
        model: selectedModel,
        choices: [
          {
            index: 0,
            message: {
              role: "assistant",
              content,
            },
            finish_reason: "stop",
          },
        ],
        usage: {
          prompt_tokens: data.prompt_eval_count || 0,
          completion_tokens: data.eval_count || 0,
          total_tokens:
            (data.prompt_eval_count || 0) + (data.eval_count || 0),
        },
        provider: provider.name,
        latency_ms: latencyMs,
        cost: 0.0,
      });
    } catch (err) {
      recordFailure(provider);
      return NextResponse.json(
        {
          error: {
            message:
              err instanceof Error ? err.message : "Unknown error",
            type: "server_error",
            code: "generation_error",
          },
        },
        { status: 500 }
      );
    }
  } catch (err) {
    return NextResponse.json(
      {
        error: {
          code: "BAD_REQUEST",
          message: "Invalid request body",
          details: null,
          request_id: `req_${Date.now()}`,
        },
      },
      { status: 400 }
    );
  }
}
