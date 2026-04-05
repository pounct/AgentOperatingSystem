/**
 * OllamaFreeAPI Gateway Service — Phoenix v4
 *
 * Architecture: Pure provider proxy (no Phoenix orchestration here)
 * Phoenix orchestration lives in Next.js API routes.
 *
 * Routes:
 *   /health              — Local health check (no external calls)
 *   /v1/models           — OpenAI-compatible model list
 *   /v1/chat/completions — OpenAI-compatible chat (proxy)
 *   /v1/generate         — Ollama-compatible generate (proxy)
 *   /api/tags            — Ollama-compatible tags (proxy)
 *
 * Stability:
 *   - Global error handlers (uncaughtException, unhandledRejection)
 *   - Bun.serve() with idleTimeout=255
 *   - Heartbeat watchdog (prevents Bun silent exit)
 *   - Circuit breaker per provider endpoint
 *   - Provider scoring & intelligent routing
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
const CIRCUIT_BREAKER_RESET_MS = 30000;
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

// Model Registry — 14 free models
const AVAILABLE_MODELS = [
  "llama3.2:3b",
  "llama3.2:1b",
  "deepseek-r1:latest",
  "deepseek-r1:8b",
  "gpt-oss:20b",
  "mistral:latest",
  "mistral:7b",
  "mistral-nemo:custom",
  "gemma2:9b",
  "qwen2.5:14b",
  "smollm2:135m",
  "bakllava:latest",
  "phi4:latest",
  "llama3.1:8b",
];

const MODEL_INFO: Record<string, {
  name: string;
  family: string;
  size: string;
  capabilities: string[];
  specialty: string;
}> = {
  "llama3.2:3b": { name: "LLaMA 3.2 3B", family: "llama", size: "3B", capabilities: ["chat", "code", "fast", "json"], specialty: "fast" },
  "llama3.2:1b": { name: "LLaMA 3.2 1B", family: "llama", size: "1B", capabilities: ["chat", "fast", "json"], specialty: "fast" },
  "deepseek-r1:latest": { name: "DeepSeek R1", family: "qwen", size: "7B", capabilities: ["reasoning", "chat", "code"], specialty: "reasoning" },
  "deepseek-r1:8b": { name: "DeepSeek R1 8B", family: "qwen", size: "8B", capabilities: ["reasoning", "chat", "code"], specialty: "reasoning" },
  "gpt-oss:20b": { name: "GPT-OSS 20B", family: "gemma", size: "20B", capabilities: ["chat", "code", "reasoning"], specialty: "reasoning" },
  "mistral:latest": { name: "Mistral Latest", family: "mistral", size: "7B", capabilities: ["chat", "code", "fast"], specialty: "balanced" },
  "mistral:7b": { name: "Mistral 7B", family: "mistral", size: "7B", capabilities: ["chat", "code", "fast"], specialty: "balanced" },
  "mistral-nemo:custom": { name: "Mistral Nemo 12B", family: "mistral", size: "12.2B", capabilities: ["chat", "code", "reasoning"], specialty: "balanced" },
  "gemma2:9b": { name: "Gemma 2 9B", family: "gemma", size: "9B", capabilities: ["chat", "code"], specialty: "balanced" },
  "qwen2.5:14b": { name: "Qwen 2.5 14B", family: "qwen", size: "14B", capabilities: ["chat", "code", "reasoning", "multilingual"], specialty: "reasoning" },
  "smollm2:135m": { name: "SmolLM2 135M", family: "smollm", size: "135M", capabilities: ["chat", "fast"], specialty: "fast" },
  "bakllava:latest": { name: "BakLLaVA", family: "llava", size: "7B", capabilities: ["vision", "chat"], specialty: "vision" },
  "phi4:latest": { name: "Phi-4", family: "phi", size: "14B", capabilities: ["reasoning", "code", "chat"], specialty: "code" },
  "llama3.1:8b": { name: "LLaMA 3.1 8B", family: "llama", size: "8B", capabilities: ["chat", "code", "tools", "json"], specialty: "code" },
};

// ============================================================
// Circuit Breaker Logic
// ============================================================

function updateProviderScore(p: ProviderEndpoint) {
  const latencyPenalty = Math.min(p.avgLatencyMs / 100, 30);
  const failurePenalty = p.failureCount * 20;
  const successBonus = p.successCount * 5;
  p.score = Math.max(0, 100 - failurePenalty + successBonus - latencyPenalty);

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
  p.avgLatencyMs = p.avgLatencyMs === 0 ? latencyMs : p.avgLatencyMs * 0.7 + latencyMs * 0.3;
  if (p.circuitState === "half_open") {
    p.circuitState = "closed";
    console.log(`[CIRCUIT] ${p.name} → CLOSED`);
  }
  updateProviderScore(p);
}

function recordFailure(p: ProviderEndpoint) {
  p.failureCount++;
  updateProviderScore(p);
}

function findBestProvider(): ProviderEndpoint | null {
  const available = providerEndpoints.filter((p) => p.circuitState !== "open");
  if (available.length === 0) {
    const halfOpen = providerEndpoints.filter((p) => p.circuitState === "half_open");
    return halfOpen.length > 0 ? halfOpen[0] : null;
  }
  available.sort((a, b) => b.score - a.score);
  return available[0];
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
    version: "3.0.0",
    uptime_seconds: Math.floor((Date.now() - startTime) / 1000),
    providers: providerEndpoints.map((p) => ({
      name: p.name,
      url: p.url,
      available: p.circuitState !== "open",
      latency_ms: Math.round(p.avgLatencyMs),
      circuit_state: p.circuitState,
      score: Math.round(p.score),
      models_available: AVAILABLE_MODELS.length,
    })),
    summary: {
      total_providers: providerEndpoints.length,
      alive_providers: alive,
      total_models: AVAILABLE_MODELS.length,
    },
  });
});

// OpenAI-compatible: GET /v1/models
app.get("/v1/models", (c) => {
  return c.json({
    object: "list",
    data: AVAILABLE_MODELS.map((m) => ({
      id: m,
      object: "model",
      owned_by: "ollama-free",
      permission: [],
    })),
  });
});

// Phoenix-native: GET /v1/providers/status
app.get("/v1/providers/status", (c) => {
  const best = findBestProvider();
  return c.json({
    providers: providerEndpoints.map((p) => ({
      name: p.name,
      description: `Free Ollama endpoint (${p.url})`,
      models_count: AVAILABLE_MODELS.length,
      available: p.circuitState !== "open",
      latency: Math.round(p.avgLatencyMs),
      score: Math.round(p.score),
      circuit_state: p.circuitState,
    })),
    active_provider: best?.name || null,
    fallback_chain: providerEndpoints.sort((a, b) => b.score - a.score).map((p) => p.name),
    total_models: AVAILABLE_MODELS.length,
  });
});

// Ollama-compatible: GET /api/tags (proxy)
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
      // fallback to local
    }
  }

  return c.json({
    models: AVAILABLE_MODELS.map((id) => ({
      name: id,
      model: id,
      size: MODEL_INFO[id]?.size || "unknown",
      family: MODEL_INFO[id]?.family || "unknown",
    })),
  });
});

// POST /v1/generate (proxy)
app.post("/v1/generate", async (c) => {
  const body = await c.req.json<{ prompt: string; model?: string }>();
  const { prompt, model: requestedModel } = body;
  const selectedModel = requestedModel || "llama3.2:3b";
  const provider = findBestProvider();

  if (!provider) {
    return c.json({
      error: { code: "SERVICE_UNAVAILABLE", message: "All providers down", details: null, request_id: `req_${Date.now()}` },
    }, 503);
  }

  const start = Date.now();
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    const res = await fetch(`${provider.url}/api/generate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: selectedModel, prompt, stream: false }),
      signal: controller.signal,
    });
    clearTimeout(timeout);

    if (!res.ok) { recordFailure(provider); return c.json({ error: { code: "UPSTREAM_ERROR", message: `${provider.name} returned ${res.status}`, details: null, request_id: `req_${Date.now()}` } }, 502); }

    const data = await res.json();
    const latency = Date.now() - start;
    recordSuccess(provider, latency);

    return c.json({
      response: data.response || data.message?.content || "",
      model: selectedModel,
      provider: provider.name,
      latency_ms: latency,
      usage: { input_tokens: data.prompt_eval_count || 0, output_tokens: data.eval_count || 0 },
      cost: 0.0,
    });
  } catch (err) {
    recordFailure(provider);
    return c.json({ error: { code: "GENERATION_ERROR", message: err instanceof Error ? err.message : "Unknown", details: null, request_id: `req_${Date.now()}` } }, 500);
  }
});

// POST /v1/chat/completions (OpenAI-compatible proxy)
app.post("/v1/chat/completions", async (c) => {
  const body = await c.req.json<{ model?: string; messages: Array<{ role: string; content: string }>; stream?: boolean }>();
  const { messages, model: requestedModel, stream } = body;
  const selectedModel = requestedModel || "llama3.2:3b";
  const provider = findBestProvider();

  if (!provider) {
    return c.json({ error: { message: "All providers unavailable", type: "server_error", code: "service_unavailable" } }, 503);
  }

  const start = Date.now();
  try {
    if (stream) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
      const res = await fetch(`${provider.url}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model: selectedModel, messages, stream: true }),
        signal: controller.signal,
      });
      clearTimeout(timeout);
      return new Response(res.body, {
        headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" },
      });
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    const res = await fetch(`${provider.url}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: selectedModel, messages, stream: false }),
      signal: controller.signal,
    });
    clearTimeout(timeout);

    if (!res.ok) { recordFailure(provider); return c.json({ error: { message: `${provider.name} returned ${res.status}`, type: "server_error", code: "upstream_error" } }, 502); }

    const data = await res.json();
    const latency = Date.now() - start;
    recordSuccess(provider, latency);

    return c.json({
      id: `chatcmpl-${Date.now()}`,
      object: "chat.completion",
      created: Math.floor(Date.now() / 1000),
      model: selectedModel,
      choices: [{ index: 0, message: { role: "assistant", content: data.message?.content || "" }, finish_reason: "stop" }],
      usage: { prompt_tokens: data.prompt_eval_count || 0, completion_tokens: data.eval_count || 0, total_tokens: (data.prompt_eval_count || 0) + (data.eval_count || 0) },
      provider: provider.name,
      latency_ms: latency,
      cost: 0.0,
    });
  } catch (err) {
    recordFailure(provider);
    return c.json({ error: { message: err instanceof Error ? err.message : "Unknown", type: "server_error", code: "generation_error" } }, 500);
  }
});

// ============================================================
// Start Server — Phoenix v4 Grade
// ============================================================

const startTime = Date.now();
const PORT = 8010;

console.log(`\n🦙 Phoenix OllamaFreeAPI Gateway v3.0`);
console.log(`   Port:     ${PORT}`);
console.log(`   Models:   ${AVAILABLE_MODELS.length} available`);
console.log(`   Providers: ${providerEndpoints.length} configured`);
console.log(`   Format:   OpenAI-compatible /v1/models`);
console.log(`   Circuit:  ON (threshold=${CIRCUIT_BREAKER_THRESHOLD})\n`);

const server = Bun.serve({
  port: PORT,
  hostname: "0.0.0.0",
  fetch: app.fetch,
  idleTimeout: 255,
});

console.log(`   Server:   http://0.0.0.0:${PORT}`);
console.log(`   PID:      ${process.pid}\n`);

// AGGRESSIVE keepalive — prevents Bun silent exit
setInterval(() => {
  const uptime = Math.floor((Date.now() - startTime) / 1000);
  console.log(`[HB] uptime=${uptime}s port=${PORT}`);
}, 15000);

process.on("beforeExit", () => {
  // Block exit — keep event loop alive
});
