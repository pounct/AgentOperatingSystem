/**
 * OllamaFreeAPI Gateway Service
 * 
 * Proxies requests to free Ollama servers.
 * Uses OllamaFreeAPI library endpoints directly via HTTP.
 * 
 * Port: 8010
 */

import { Hono } from "hono";
import { cors } from "hono/cors";

const app = new Hono();
app.use("*", cors());

// ============================================================
// OllamaFreeAPI - Free server endpoints (from ollamafreeapi Python library)
// These are community-hosted free Ollama servers
// ============================================================

const OLLAMA_FREE_ENDPOINTS = [
  "https://ollama-free-api.vercel.app",
  "https://ollamafreeapi-2.fly.dev",
  "https://ollamafreeapi.fly.dev",
];

// Active models available through OllamaFreeAPI
const AVAILABLE_MODELS: Record<string, {
  name: string;
  family: string;
  size: string;
  capabilities: string[];
}> = {
  "llama3.2:3b": {
    name: "LLaMA 3.2 3B",
    family: "llama",
    size: "3B",
    capabilities: ["chat", "code", "fast", "json"],
  },
  "llama3.2:1b": {
    name: "LLaMA 3.2 1B",
    family: "llama",
    size: "1B",
    capabilities: ["chat", "fast", "json"],
  },
  "deepseek-r1:latest": {
    name: "DeepSeek R1",
    family: "qwen",
    size: "7B",
    capabilities: ["reasoning", "chat", "code"],
  },
  "deepseek-r1:8b": {
    name: "DeepSeek R1 8B",
    family: "qwen",
    size: "8B",
    capabilities: ["reasoning", "chat", "code"],
  },
  "gpt-oss:20b": {
    name: "GPT-OSS 20B",
    family: "gemma",
    size: "20B",
    capabilities: ["chat", "code", "reasoning"],
  },
  "mistral:latest": {
    name: "Mistral Latest",
    family: "mistral",
    size: "7B",
    capabilities: ["chat", "code", "fast"],
  },
  "mistral:7b": {
    name: "Mistral 7B",
    family: "mistral",
    size: "7B",
    capabilities: ["chat", "code", "fast"],
  },
  "mistral-nemo:custom": {
    name: "Mistral Nemo 12B",
    family: "mistral",
    size: "12.2B",
    capabilities: ["chat", "code", "reasoning"],
  },
  "gemma2:9b": {
    name: "Gemma 2 9B",
    family: "gemma",
    size: "9B",
    capabilities: ["chat", "code"],
  },
  "qwen2.5:14b": {
    name: "Qwen 2.5 14B",
    family: "qwen",
    size: "14B",
    capabilities: ["chat", "code", "reasoning", "multilingual"],
  },
  "smollm2:135m": {
    name: "SmolLM2 135M",
    family: "smollm",
    size: "135M",
    capabilities: ["chat", "fast"],
  },
  "bakllava:latest": {
    name: "BakLLaVA",
    family: "llava",
    size: "7B",
    capabilities: ["vision", "chat"],
  },
  "phi4:latest": {
    name: "Phi-4",
    family: "phi",
    size: "14B",
    capabilities: ["reasoning", "code", "chat"],
  },
  "llama3.1:8b": {
    name: "LLaMA 3.1 8B",
    family: "llama",
    size: "8B",
    capabilities: ["chat", "code", "tools", "json"],
  },
};

// ============================================================
// Helpers
// ============================================================

// Find a working endpoint (with faster timeout)
async function findWorkingEndpoint(): Promise<string | null> {
  for (const endpoint of OLLAMA_FREE_ENDPOINTS) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 3000);
      const res = await fetch(`${endpoint}/api/tags`, {
        signal: controller.signal,
      });
      clearTimeout(timeout);
      if (res.ok) return endpoint;
    } catch {
      continue;
    }
  }
  return null;
}

// Send chat request to an endpoint
async function sendChatRequest(
  endpoint: string,
  model: string,
  prompt: string,
  stream: boolean = false
): Promise<Response> {
  const url = stream
    ? `${endpoint}/api/chat`
    : `${endpoint}/api/generate`;

  const body = stream
    ? {
        model,
        messages: [{ role: "user", content: prompt }],
        stream: true,
      }
    : {
        model,
        prompt,
        stream: false,
      };

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

  return res;
}

// ============================================================
// Routes
// ============================================================

// Health check (fast - doesn't wait for external endpoints)
app.get("/health", (c) => {
  return c.json({
    status: "healthy",
    provider: "ollama-free-api",
    version: "1.0.0",
    providers: [
      {
        name: "OllamaFreeAPI",
        available: true,
        latency_ms: 0,
        circuit_state: "closed",
        models_available: Object.keys(AVAILABLE_MODELS).length,
      },
    ],
  });
});

// List available models
app.get("/api/tags", async (c) => {
  const workingEndpoint = await findWorkingEndpoint();

  if (workingEndpoint) {
    try {
      const res = await fetch(`${workingEndpoint}/api/tags`);
      if (res.ok) {
        const data = await res.json();
        return c.json(data);
      }
    } catch {
      // fallback to local list
    }
  }

  // Fallback: return local model list
  return c.json({
    models: Object.entries(AVAILABLE_MODELS).map(([id, info]) => ({
      name: id,
      model: id,
      size: info.size,
      family: info.family,
      capabilities: info.capabilities,
    })),
  });
});

// Phoenix-compatible: GET /v1/models
app.get("/v1/models", async (c) => {
  return c.json({
    models: {
      "ollama-free": Object.keys(AVAILABLE_MODELS),
    },
    fallback_order: ["ollama-free"],
  });
});

// Phoenix-compatible: GET /v1/providers/status
app.get("/v1/providers/status", (c) => {
  return c.json({
    providers: [
      {
        name: "OllamaFreeAPI",
        description: "Free distributed Ollama API - 14 community-hosted LLMs",
        models_count: Object.keys(AVAILABLE_MODELS).length,
        available: true,
        latency: 0,
      },
    ],
    fallback_chain: ["OllamaFreeAPI"],
  });
});

// Phoenix-compatible: POST /v1/generate
app.post("/v1/generate", async (c) => {
  const { prompt, model } = await c.req.json<{
    prompt: string;
    model?: string;
  }>();

  const selectedModel = model || "llama3.2:3b";
  const endpoint = await findWorkingEndpoint();

  if (!endpoint) {
    return c.json(
      {
        error: {
          code: "SERVICE_UNAVAILABLE",
          message: "No free Ollama endpoints available. Please try again later.",
          details: null,
          request_id: `req_${Date.now()}`,
        },
      },
      500
    );
  }

  const startTime = Date.now();

  try {
    const res = await sendChatRequest(endpoint, selectedModel, prompt, false);
    const data = await res.json();

    const latencyMs = Date.now() - startTime;
    const responseText = data.response || data.message?.content || "";

    return c.json({
      response: responseText,
      model: selectedModel,
      provider: "OllamaFreeAPI",
      latency_ms: latencyMs,
      cached: data.cached || false,
      request_id: `req_${Date.now()}`,
      usage: {
        input_tokens: data.prompt_eval_count || 0,
        output_tokens: data.eval_count || 0,
      },
      cost: 0.0, // Free!
    });
  } catch (err) {
    return c.json(
      {
        error: {
          code: "GENERATION_ERROR",
          message: err instanceof Error ? err.message : "Unknown error",
          details: null,
          request_id: `req_${Date.now()}`,
        },
      },
      500
    );
  }
});

// Phoenix-compatible: POST /v1/chat/completions (OpenAI-compatible)
app.post("/v1/chat/completions", async (c) => {
  const body = await c.req.json<{
    model?: string;
    messages: Array<{ role: string; content: string }>;
    stream?: boolean;
  }>();

  const { messages, model: requestedModel, stream } = body;
  const selectedModel = requestedModel || "llama3.2:3b";
  const endpoint = await findWorkingEndpoint();

  if (!endpoint) {
    return c.json(
      {
        error: {
          message: "No free Ollama endpoints available",
          type: "server_error",
          code: "service_unavailable",
        },
      },
      503
    );
  }

  const startTime = Date.now();

  try {
    if (stream) {
      // Streaming response
      const res = await fetch(`${endpoint}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: selectedModel,
          messages,
          stream: true,
        }),
      });

      // Pipe the stream
      return new Response(res.body, {
        headers: {
          "Content-Type": "text/event-stream",
          "Cache-Control": "no-cache",
          Connection: "keep-alive",
        },
      });
    }

    // Non-streaming
    const res = await fetch(`${endpoint}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: selectedModel,
        messages,
        stream: false,
      }),
    });

    const data = await res.json();
    const latencyMs = Date.now() - startTime;
    const content = data.message?.content || data.response || "";

    return c.json({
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
        total_tokens: (data.prompt_eval_count || 0) + (data.eval_count || 0),
      },
      provider: "OllamaFreeAPI",
      latency_ms: latencyMs,
      cost: 0.0,
    });
  } catch (err) {
    return c.json(
      {
        error: {
          message: err instanceof Error ? err.message : "Unknown error",
          type: "server_error",
          code: "generation_error",
        },
      },
      500
    );
  }
});

// Usage endpoint (free tier)
app.get("/v1/usage", async (c) => {
  return c.json({
    user: "free_tier",
    budget_limit: 0, // Unlimited free
    current_spend: 0,
    remaining_budget: Infinity,
    usage_by_model: {},
  });
});

// Model info
app.get("/v1/model/:name", async (c) => {
  const name = c.req.param("name");
  const modelInfo = AVAILABLE_MODELS[name];

  if (!modelInfo) {
    return c.json({ error: `Model ${name} not found` }, 404);
  }

  return c.json({
    name,
    ...modelInfo,
    provider: "OllamaFreeAPI",
    pricing: { input: 0, output: 0 }, // Free!
  });
});

// List all model info
app.get("/v1/model-info", async (c) => {
  return c.json(
    Object.entries(AVAILABLE_MODELS).map(([id, info]) => ({
      name: id,
      ...info,
      provider: "OllamaFreeAPI",
      pricing: { input: 0, output: 0 },
    }))
  );
});

// ============================================================
// Start Server
// ============================================================

const PORT = 8010;
console.log(`🦙 OllamaFreeAPI Gateway running on http://localhost:${PORT}`);
console.log(`   Models: ${Object.keys(AVAILABLE_MODELS).length} available`);
console.log(`   Endpoints: ${OLLAMA_FREE_ENDPOINTS.length} configured`);
console.log(`   Cost: FREE forever`);

Bun.serve({
  port: PORT,
  hostname: "0.0.0.0",
  fetch: app.fetch,
});
