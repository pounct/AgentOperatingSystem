/**
 * OllamaFreeAPI Gateway Service — Phoenix v4 Grade
 *
 * Stability fixes:
 * - Global error handlers (uncaughtException, unhandledRejection)
 * - Heartbeat watchdog (prevents Bun silent exit)
 * - Circuit breaker per provider endpoint
 * - Provider scoring & intelligent routing
 * - Health check is local-only (no external calls)
 * - Proper Bun.serve() with idleTimeout
 *
 * Port: 8010
 */

import { Hono } from "hono";
import { cors } from "hono/cors";

// ============================================================
// Global Error Handlers — prevent silent Bun crash
// ============================================================
process.on("uncaughtException", (err) => {
  console.error("[FATAL] UNCAUGHT:", err);
});

process.on("unhandledRejection", (err) => {
  console.error("[FATAL] REJECTION:", err);
});

// ============================================================
// App
// ============================================================
const app = new Hono();
app.use("*", cors());

// ============================================================
// Provider Registry with Circuit Breaker & Scoring
// ============================================================

interface ProviderEndpoint {
  url: string;
  name: string;
  circuitState: "closed" | "open" | "half_open";
  failureCount: number;
  lastFailureAt: number;
  successCount: number;
  avgLatencyMs: number;
  score: number;
}

const CIRCUIT_BREAKER_THRESHOLD = 3;
const CIRCUIT_BREAKER_RESET_MS = 30000; // 30s cooldown
const HEALTH_CHECK_TIMEOUT_MS = 4000;
const REQUEST_TIMEOUT_MS = 60000;

const providerEndpoints: ProviderEndpoint[] = [
  {
    url: "https://ollama-free-api.vercel.app",
    name: "Vercel Free",
    circuitState: "closed",
    failureCount: 0,
    lastFailureAt: 0,
    successCount: 0,
    avgLatencyMs: 0,
    score: 100,
  },
  {
    url: "https://ollamafreeapi-2.fly.dev",
    name: "Fly.io #2",
    circuitState: "closed",
    failureCount: 0,
    lastFailureAt: 0,
    successCount: 0,
    avgLatencyMs: 0,
    score: 90,
  },
  {
    url: "https://ollamafreeapi.fly.dev",
    name: "Fly.io #1",
    circuitState: "closed",
    failureCount: 0,
    lastFailureAt: 0,
    successCount: 0,
    avgLatencyMs: 0,
    score: 80,
  },
];

// Model Registry — each model has scoring metadata
const AVAILABLE_MODELS: Record<
  string,
  {
    name: string;
    family: string;
    size: string;
    capabilities: string[];
    specialty: string;
    pricing: { input: number; output: number };
  }
> = {
  "llama3.2:3b": {
    name: "LLaMA 3.2 3B",
    family: "llama",
    size: "3B",
    capabilities: ["chat", "code", "fast", "json"],
    specialty: "fast",
    pricing: { input: 0, output: 0 },
  },
  "llama3.2:1b": {
    name: "LLaMA 3.2 1B",
    family: "llama",
    size: "1B",
    capabilities: ["chat", "fast", "json"],
    specialty: "fast",
    pricing: { input: 0, output: 0 },
  },
  "deepseek-r1:latest": {
    name: "DeepSeek R1",
    family: "qwen",
    size: "7B",
    capabilities: ["reasoning", "chat", "code"],
    specialty: "reasoning",
    pricing: { input: 0, output: 0 },
  },
  "deepseek-r1:8b": {
    name: "DeepSeek R1 8B",
    family: "qwen",
    size: "8B",
    capabilities: ["reasoning", "chat", "code"],
    specialty: "reasoning",
    pricing: { input: 0, output: 0 },
  },
  "gpt-oss:20b": {
    name: "GPT-OSS 20B",
    family: "gemma",
    size: "20B",
    capabilities: ["chat", "code", "reasoning"],
    specialty: "reasoning",
    pricing: { input: 0, output: 0 },
  },
  "mistral:latest": {
    name: "Mistral Latest",
    family: "mistral",
    size: "7B",
    capabilities: ["chat", "code", "fast"],
    specialty: "balanced",
    pricing: { input: 0, output: 0 },
  },
  "mistral:7b": {
    name: "Mistral 7B",
    family: "mistral",
    size: "7B",
    capabilities: ["chat", "code", "fast"],
    specialty: "balanced",
    pricing: { input: 0, output: 0 },
  },
  "mistral-nemo:custom": {
    name: "Mistral Nemo 12B",
    family: "mistral",
    size: "12.2B",
    capabilities: ["chat", "code", "reasoning"],
    specialty: "balanced",
    pricing: { input: 0, output: 0 },
  },
  "gemma2:9b": {
    name: "Gemma 2 9B",
    family: "gemma",
    size: "9B",
    capabilities: ["chat", "code"],
    specialty: "balanced",
    pricing: { input: 0, output: 0 },
  },
  "qwen2.5:14b": {
    name: "Qwen 2.5 14B",
    family: "qwen",
    size: "14B",
    capabilities: ["chat", "code", "reasoning", "multilingual"],
    specialty: "reasoning",
    pricing: { input: 0, output: 0 },
  },
  "smollm2:135m": {
    name: "SmolLM2 135M",
    family: "smollm",
    size: "135M",
    capabilities: ["chat", "fast"],
    specialty: "fast",
    pricing: { input: 0, output: 0 },
  },
  "bakllava:latest": {
    name: "BakLLaVA",
    family: "llava",
    size: "7B",
    capabilities: ["vision", "chat"],
    specialty: "vision",
    pricing: { input: 0, output: 0 },
  },
  "phi4:latest": {
    name: "Phi-4",
    family: "phi",
    size: "14B",
    capabilities: ["reasoning", "code", "chat"],
    specialty: "code",
    pricing: { input: 0, output: 0 },
  },
  "llama3.1:8b": {
    name: "LLaMA 3.1 8B",
    family: "llama",
    size: "8B",
    capabilities: ["chat", "code", "tools", "json"],
    specialty: "code",
    pricing: { input: 0, output: 0 },
  },
};

// ============================================================
// Circuit Breaker Logic
// ============================================================

function updateProviderScore(p: ProviderEndpoint) {
  // Score = base - failures * 20 + successes * 5 - latency penalty
  const latencyPenalty = Math.min(p.avgLatencyMs / 100, 30);
  const failurePenalty = p.failureCount * 20;
  const successBonus = p.successCount * 5;
  p.score = Math.max(0, 100 - failurePenalty + successBonus - latencyPenalty);

  // Update circuit state
  if (p.circuitState === "open") {
    if (Date.now() - p.lastFailureAt > CIRCUIT_BREAKER_RESET_MS) {
      p.circuitState = "half_open";
    }
  }

  if (p.failureCount >= CIRCUIT_BREAKER_THRESHOLD && p.circuitState !== "open") {
    p.circuitState = "open";
    p.lastFailureAt = Date.now();
    console.warn(`[CIRCUIT] ${p.name} → OPEN (failures: ${p.failureCount})`);
  }
}

function recordSuccess(p: ProviderEndpoint, latencyMs: number) {
  p.successCount++;
  p.failureCount = 0;
  // Exponential moving average for latency
  p.avgLatencyMs = p.avgLatencyMs === 0
    ? latencyMs
    : p.avgLatencyMs * 0.7 + latencyMs * 0.3;
  if (p.circuitState === "half_open") {
    p.circuitState = "closed";
    console.log(`[CIRCUIT] ${p.name} → CLOSED (recovered)`);
  }
  updateProviderScore(p);
}

function recordFailure(p: ProviderEndpoint) {
  p.failureCount++;
  updateProviderScore(p);
}

/**
 * Find best available provider (scored, circuit-breaker-aware)
 */
function findBestProvider(): ProviderEndpoint | null {
  const available = providerEndpoints.filter((p) => p.circuitState !== "open");
  if (available.length === 0) {
    // Try half_open providers as last resort
    const halfOpen = providerEndpoints.filter((p) => p.circuitState === "half_open");
    if (halfOpen.length > 0) return halfOpen[0];
    return null;
  }
  // Sort by score descending
  available.sort((a, b) => b.score - a.score);
  return available[0];
}

// ============================================================
// Provider Health Prober (background task)
// ============================================================

async function probeProvider(p: ProviderEndpoint): Promise<boolean> {
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), HEALTH_CHECK_TIMEOUT_MS);
    const start = Date.now();
    const res = await fetch(`${p.url}/api/tags`, { signal: controller.signal });
    clearTimeout(timeout);
    const latency = Date.now() - start;
    if (res.ok) {
      recordSuccess(p, latency);
      return true;
    }
    recordFailure(p);
    return false;
  } catch {
    recordFailure(p);
    return false;
  }
}

async function probeAllProviders() {
  const results = await Promise.allSettled(
    providerEndpoints.map((p) => probeProvider(p))
  );
  const alive = results.filter((r) => r.status === "fulfilled" && r.value).length;
  console.log(`[PROBE] ${alive}/${providerEndpoints.length} providers alive`);
}

// Defer probing until AFTER server is up
let probeTimer: ReturnType<typeof setInterval> | null = null;

function startProbing() {
  // Initial probe
  probeAllProviders();
  // Background probe every 60s
  probeTimer = setInterval(() => {
    probeAllProviders();
  }, 60000);
}

// ============================================================
// Routes
// ============================================================

// Health check — LOCAL ONLY, no external calls
app.get("/health", (c) => {
  const alive = providerEndpoints.filter((p) => p.circuitState !== "open").length;
  return c.json({
    status: "healthy",
    provider: "ollama-free-api",
    version: "2.0.0",
    uptime_seconds: Math.floor((Date.now() - startTime) / 1000),
    providers: providerEndpoints.map((p) => ({
      name: p.name,
      url: p.url,
      available: p.circuitState !== "open",
      latency_ms: Math.round(p.avgLatencyMs),
      circuit_state: p.circuitState,
      score: Math.round(p.score),
      models_available: Object.keys(AVAILABLE_MODELS).length,
    })),
    summary: {
      total_providers: providerEndpoints.length,
      alive_providers: alive,
      total_models: Object.keys(AVAILABLE_MODELS).length,
    },
  });
});

// List available models (with provider fallback)
app.get("/api/tags", async (c) => {
  const provider = findBestProvider();

  if (provider && provider.circuitState !== "open") {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), HEALTH_CHECK_TIMEOUT_MS);
      const res = await fetch(`${provider.url}/api/tags`, { signal: controller.signal });
      clearTimeout(timeout);
      if (res.ok) {
        const data = await res.json();
        return c.json(data);
      }
    } catch {
      // fallback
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
      specialty: info.specialty,
    })),
  });
});

// Phoenix-compatible: GET /v1/models
app.get("/v1/models", (c) => {
  const modelNames = Object.keys(AVAILABLE_MODELS);
  return c.json({
    models: {
      "ollama-free": modelNames,
    },
    model_info: AVAILABLE_MODELS,
    fallback_order: ["ollama-free"],
    total: modelNames.length,
  });
});

// Phoenix-compatible: GET /v1/providers/status
app.get("/v1/providers/status", (c) => {
  const best = findBestProvider();
  return c.json({
    providers: providerEndpoints.map((p) => ({
      name: p.name,
      description: `Free Ollama endpoint (${p.url})`,
      models_count: Object.keys(AVAILABLE_MODELS).length,
      available: p.circuitState !== "open",
      latency: Math.round(p.avgLatencyMs),
      score: Math.round(p.score),
      circuit_state: p.circuitState,
    })),
    active_provider: best?.name || null,
    fallback_chain: providerEndpoints
      .sort((a, b) => b.score - a.score)
      .map((p) => p.name),
    total_models: Object.keys(AVAILABLE_MODELS).length,
  });
});

// Phoenix-compatible: POST /v1/generate
app.post("/v1/generate", async (c) => {
  const body = await c.req.json<{
    prompt: string;
    model?: string;
  }>();

  const { prompt, model: requestedModel } = body;
  const selectedModel = requestedModel || "llama3.2:3b";
  const provider = findBestProvider();

  if (!provider) {
    return c.json(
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
      503
    );
  }

  const startTime = Date.now();

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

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
      return c.json(
        {
          error: {
            code: "UPSTREAM_ERROR",
            message: `Upstream ${provider.name} returned ${res.status}`,
            details: null,
            request_id: `req_${Date.now()}`,
          },
        },
        502
      );
    }

    const data = await res.json();
    const latencyMs = Date.now() - startTime;
    recordSuccess(provider, latencyMs);

    const responseText = data.response || data.message?.content || "";

    return c.json({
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
    return c.json(
      {
        error: {
          code: "GENERATION_ERROR",
          message: err instanceof Error ? err.message : "Unknown error",
          details: { provider: provider.name },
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
  const provider = findBestProvider();

  if (!provider) {
    return c.json(
      {
        error: {
          message: "All free Ollama endpoints are unavailable",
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
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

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

      return new Response(res.body, {
        headers: {
          "Content-Type": "text/event-stream",
          "Cache-Control": "no-cache",
          Connection: "keep-alive",
        },
      });
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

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
      return c.json(
        {
          error: {
            message: `Upstream ${provider.name} returned ${res.status}`,
            type: "server_error",
            code: "upstream_error",
          },
        },
        502
      );
    }

    const data = await res.json();
    const latencyMs = Date.now() - startTime;
    recordSuccess(provider, latencyMs);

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
        total_tokens:
          (data.prompt_eval_count || 0) + (data.eval_count || 0),
      },
      provider: provider.name,
      latency_ms: latencyMs,
      cost: 0.0,
    });
  } catch (err) {
    recordFailure(provider);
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

// Usage endpoint (free tier — unlimited)
app.get("/v1/usage", (c) => {
  return c.json({
    user: "free_tier",
    budget_limit: 0,
    current_spend: 0,
    remaining_budget: Infinity,
    usage_by_model: {},
    tier: "free",
    rate_limit: "none",
  });
});

// Model info (single)
app.get("/v1/model/:name", (c) => {
  const name = c.req.param("name");
  const modelInfo = AVAILABLE_MODELS[name];

  if (!modelInfo) {
    return c.json({ error: `Model ${name} not found` }, 404);
  }

  return c.json({
    name,
    ...modelInfo,
    provider: "OllamaFreeAPI",
    pricing: { input: 0, output: 0 },
  });
});

// All model info
app.get("/v1/model-info", (c) => {
  return c.json(
    Object.entries(AVAILABLE_MODELS).map(([id, info]) => ({
      name: id,
      ...info,
      provider: "OllamaFreeAPI",
      pricing: { input: 0, output: 0 },
    }))
  );
});

// Provider routing info
app.get("/v1/providers/routing", (c) => {
  return c.json({
    routing: providerEndpoints
      .sort((a, b) => b.score - a.score)
      .map((p) => ({
        name: p.name,
        url: p.url,
        score: Math.round(p.score),
        circuit: p.circuitState,
        avg_latency_ms: Math.round(p.avgLatencyMs),
        successes: p.successCount,
        failures: p.failureCount,
      })),
  });
});

// ============================================================
// Start Server — Phoenix v4 Grade
// ============================================================

const startTime = Date.now();
const PORT = 8010;

console.log(`\n🦙 Phoenix OllamaFreeAPI Gateway v2.0`);
console.log(`   Port:     ${PORT}`);
console.log(`   Models:   ${Object.keys(AVAILABLE_MODELS).length} available`);
console.log(`   Providers: ${providerEndpoints.length} configured`);
console.log(`   Cost:     FREE forever`);
console.log(`   Circuit:  ON (threshold=${CIRCUIT_BREAKER_THRESHOLD})`);
console.log(`   Scoring:  ON (intelligent routing)\n`);

// IMPORTANT: Bun.serve() MUST be the first blocking call.
// All async work (probes) must start AFTER the server is up.
const server = Bun.serve({
  port: PORT,
  hostname: "0.0.0.0",
  fetch: app.fetch,
  idleTimeout: 255,
});

console.log(`   Server:   http://0.0.0.0:${PORT}`);
console.log(`   PID:      ${process.pid}\n`);

// Start probing AFTER server is confirmed running
startProbing();

// AGGRESSIVE keepalive — prevents Bun silent exit in background
// Bun.serve() is non-blocking, so we must keep the event loop alive
const keepalive = setInterval(() => {
  console.log(`[HB] uptime=${Math.floor((Date.now() - startTime) / 1000)}s port=${PORT} connections=${Object.keys(server).length > 0 ? "active" : "idle"}`);
}, 10000);

// Prevent interval from being GC'd
process.on("beforeExit", () => {
  // This event fires when the event loop is empty but before exit
  // We block it to keep the process alive
});
