/**
 * POST /api/gateway/generate
 * Proxies generate requests to the best available OllamaFreeAPI provider
 */

import { NextRequest, NextResponse } from "next/server";
import {
  findBestProvider,
  recordSuccess,
  recordFailure,
  providerEndpoints,
  REQUEST_TIMEOUT_MS,
} from "../lib/models";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { prompt, model: requestedModel } = body as {
      prompt: string;
      model?: string;
    };

    const selectedModel = requestedModel || "llama3.2:3b";
    const provider = findBestProvider();

    if (!provider) {
      return NextResponse.json(
        {
          error: {
            code: "SERVICE_UNAVAILABLE",
            message:
              "All free Ollama endpoints are down. Circuit breakers open. Will retry automatically.",
            details: providerEndpoints.map((p) => ({
              name: p.name,
              state: p.circuitState,
              failures: p.failureCount,
            })),
            request_id: `req_${Date.now()}`,
          },
        },
        { status: 503 }
      );
    }

    const startTime = Date.now();

    try {
      const controller = new AbortController();
      const timeout = setTimeout(
        () => controller.abort(),
        REQUEST_TIMEOUT_MS
      );

      const res = await fetch(`${provider.url}/api/generate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: selectedModel,
          prompt,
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
              code: "UPSTREAM_ERROR",
              message: `Upstream ${provider.name} returned ${res.status}`,
              details: null,
              request_id: `req_${Date.now()}`,
            },
          },
          { status: 502 }
        );
      }

      const data = await res.json();
      const latencyMs = Date.now() - startTime;
      recordSuccess(provider, latencyMs);

      const responseText = data.response || data.message?.content || "";

      return NextResponse.json({
        response: responseText,
        model: selectedModel,
        provider: provider.name,
        provider_url: provider.url,
        latency_ms: latencyMs,
        cached: data.cached || false,
        request_id: `req_${Date.now()}`,
        usage: {
          input_tokens: data.prompt_eval_count || 0,
          output_tokens: data.eval_count || 0,
        },
        cost: 0.0,
      });
    } catch (err) {
      recordFailure(provider);
      return NextResponse.json(
        {
          error: {
            code: "GENERATION_ERROR",
            message:
              err instanceof Error ? err.message : "Unknown error",
            details: { provider: provider.name },
            request_id: `req_${Date.now()}`,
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
