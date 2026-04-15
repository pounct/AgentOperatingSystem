# Phoenix Agent OS

> Self-healing LLM Gateway + Agent Execution Platform

Phoenix is a production-grade, autonomous AI gateway that intelligently routes requests across multiple free LLM providers with circuit breakers, automatic recovery, confidence scoring, and a full agent execution platform. It includes a comprehensive real-time dashboard with 22+ specialized views.

**Version:** 9.1 | **Architecture:** Agent Execution Platform | **License:** MIT

---

## Table of Contents

- [Quick Start](#-quick-start)
- [Features](#-features)
- [Architecture](#-architecture)
- [Project Structure](#-project-structure)
- [Tech Stack](#-tech-stack)
- [Available Models](#-available-models)
- [API Reference](#-api-reference)
- [Dashboard Sections](#-dashboard-sections)
- [Core Subsystems](#-core-subsystems)
- [Signal Layer](#-signal-layer)
- [Configuration](#-configuration)
- [Development](#-development)
- [Database](#-database)

---

## Quick Start

```bash
# 1. Install dependencies
bun install

# 2. Initialize the database
bun run db:push

# 3. Start development server
bun run dev

# 4. Open the dashboard
# Navigate to the running application (port 3000)
```

The dashboard will show provider health, available models, and all subsystems in real-time. The gateway auto-discovers and routes to free LLM providers on startup.

---

## Features

### Gateway Layer
- **Multi-Provider Routing** — Automatically selects the best available provider using confidence scores and tier priority
- **Circuit Breaker** — Full state machine (CLOSED ↔ OPEN ↔ HALF_OPEN) with configurable failure thresholds
- **Background Recovery** — Auto-probes failed providers every 30s with randomized jitter to prevent thundering herd
- **Request Queue** — Semaphore-based concurrency limiter (max 5 parallel requests)
- **Smart Model Selection** — Task-based routing: detects prompt intent (reasoning, code, vision, chat, creative) and selects optimal model
- **Retry with Fallback** — Exponential backoff across the fallback chain
- **Cost Tracking** — Per-model and per-provider token counting and cost accumulation
- **Confidence Scoring** — Self-optimizing composite: recent success (40%) + global success (30%) + latency stability (20%) + uptime (10%)

### Agent Platform (v7+)
- **Task Planner** — Keyword analysis → task type detection → step generation
- **Execution DAG** — Dependency graph with parallel execution per topological layer
- **State Machine** — 34 valid transitions across the full agent lifecycle
- **Priority Scheduler** — Rate-limited queue with priority-based ordering
- **Tool Registry** — 5 built-in tools with sandboxed execution (timeout, resource guard, output truncation)
- **Memory Layer** — Three-tier memory (working/short-term/long-term) with SQLite persistence
- **Reflection Loop** — Post-step quality evaluation with retry/alternative/escalate decisions
- **Context Builder** — Multi-source context assembly with token budget management

### Execution Engine (v8+)
- **Execution Lifecycle** — Create → Start → Complete/Fail/Cancel with step management
- **Policies** — Timeout, Budget, and Retry policies with configurable thresholds
- **Safety Layer** — Circuit breaker, admission gate, runtime watchdog, scheduler pressure, GC
- **Trace Validation** — 7 validation rules (authority, ordering, completeness, invariant, lifecycle, outcome, integrity)
- **Coverage Analysis** — Graph-based coverage engine with dead zone detection and model drift detection
- **Failure Classification** — Automatic categorization of execution failures

### Observability (v9+)
- **Signal Layer** — Unified event bus with TTL deduplication, health correlation, progressive escalation
- **Runtime Supervisor** — Crash guards, adaptive loop scheduling with backoff + jitter
- **Kernel** — Service container with dependency-ordered startup via topological sort
- **Telemetry** — Event bus, hierarchical tracer, metrics (counters/gauges/histograms)
- **UI Scheduler** — On-demand section compilation with admission control and idle prefetch

---

## Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│                    Phoenix Dashboard (SPA)                      │
│  22 views: Overview, Agent Runtime, Platform, Signal Stream...  │
├─────────────────────────────────────────────────────────────────┤
│                    Next.js 16 API Routes                         │
│  /api/gateway/*   /api/agent/*   /api/platform/*               │
├─────────────────────────────────────────────────────────────────┤
│  ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌──────────────┐   │
│  │  Kernel   │  │  Signal  │  │ Runtime  │  │  Execution   │   │
│  │ (service │  │  Layer   │  │Supervisor│  │   Engine     │   │
│  │ container│  │ (event   │  │ (crash   │  │ (lifecycle,  │   │
│  │  + topo  │  │  bus)    │  │ guards)  │  │  policies)   │   │
│  └──────────┘  └──────────┘  └──────────┘  └──────────────┘   │
│  ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌──────────────┐   │
│  │  Agent   │  │ Telemetry│  │  Memory  │  │   Failure    │   │
│  │ Runtime  │  │ (traces, │  │ (3-tier  │  │ Intelligence │   │
│  │ (planner,│  │ metrics) │  │ + SQLite)│  │ (classifier) │   │
│  │  DAG)    │  │          │  │          │  │              │   │
│  └──────────┘  └──────────┘  └──────────┘  └──────────────┘   │
├─────────────────────────────────────────────────────────────────┤
│                    LLM Provider Adapter                           │
│  Circuit Breaker │ Confidence Score │ Smart Routing │ Queue     │
├─────────────────────────────────────────────────────────────────┤
│              Free LLM Providers (OllamaFreeAPI)                  │
│  Vercel Free · Fly.io #1 · Fly.io #2 (14 models, $0 cost)      │
└─────────────────────────────────────────────────────────────────┘
```

---

## Project Structure

```
src/
├── app/
│   ├── api/
│   │   ├── gateway/              # LLM Gateway API
│   │   │   ├── health/           # Health check with full telemetry
│   │   │   ├── models/           # Available models
│   │   │   ├── providers/status/ # Provider status + circuit states
│   │   │   ├── usage/            # Usage analytics + cost tracking
│   │   │   ├── costs/            # Per-model cost breakdown
│   │   │   ├── logs/             # Structured log entries
│   │   │   ├── generate/         # Text generation endpoint
│   │   │   ├── chat/completions/ # OpenAI-compatible chat API
│   │   │   └── model-info/       # Detailed model information
│   │   ├── agent/                # Agent Runtime API
│   │   │   ├── task/             # Create/execute goals
│   │   │   ├── tools/            # Tool registry CRUD
│   │   │   ├── memory/           # Memory layer operations
│   │   │   ├── sessions/         # Session management
│   │   │   ├── scheduler/        # Priority queue stats
│   │   │   └── runtime/          # Runtime status
│   │   ├── platform/             # Platform API
│   │   │   ├── status/           # Kernel + execution + telemetry
│   │   │   ├── signals/          # Signal Layer event stream
│   │   │   ├── executions/       # Execution listing
│   │   │   ├── telemetry/        # Events, traces, metrics
│   │   │   ├── memory/           # Process memory monitoring
│   │   │   ├── intelligence/     # Failure intelligence
│   │   │   └── ui-scheduler/     # UI Scheduler status
│   │   └── chaos/                # Chaos engineering API
│   ├── page.tsx                  # Main SPA entry (dynamic imports)
│   └── layout.tsx                # Root layout with theme support
│
├── components/
│   └── dashboard/                # 22 dashboard views
│       ├── Overview.tsx          # Gateway health + stats
│       ├── Models.tsx            # Available models browser
│       ├── Providers.tsx         # Provider status cards
│       ├── Usage.tsx             # Usage analytics
│       ├── Budget.tsx            # Budget management
│       ├── AgentRuntime/         # Agent execution dashboard
│       ├── PlatformView/         # Platform kernel dashboard
│       ├── SignalStream.tsx      # Unified signal event stream
│       ├── RuntimeObservability/ # Supervisor + loop metrics
│       ├── FailureIntelligence/  # Failure classification + epistemic
│       ├── UIScheduler/          # Section compilation scheduler
│       ├── NervousSystem.tsx     # Recovery + circuit breaker viz
│       ├── ResilienceEngine.tsx  # Reliability engineering
│       ├── ExecutionLayer.tsx    # Execution pipeline dashboard
│       ├── ExecutionPlanner.tsx  # Task planning visualization
│       ├── AdaptiveRuntime.tsx   # Adaptive policies
│       ├── RuntimeOS.tsx         # OS-like runtime view
│       ├── AICloudKernel.tsx     # AI kernel view
│       ├── CapabilityRegistry.tsx# Model capability registry
│       ├── ApiPlayground.tsx     # Interactive API playground
│       ├── TraceReplay.tsx       # Trace replay engine
│       ├── ScenarioComparison.tsx# Scenario comparison
│       ├── ReliabilityBudget.tsx # Reliability budget tracking
│       ├── Sidebar.tsx           # Navigation sidebar
│       └── StatsCard.tsx         # Reusable stats card
│
├── lib/
│   ├── providers/                # LLM Provider Adapter
│   │   ├── ollama-free.ts        # Provider adapter (circuit breaker, routing, queue)
│   │   ├── types.ts              # Provider types
│   │   └── index.ts              # Public API
│   ├── agent/                    # Agent Runtime
│   │   ├── agent-runtime.ts      # Session lifecycle
│   │   ├── task-planner.ts       # Goal decomposition
│   │   ├── execution-dag.ts      # Dependency graph + parallel exec
│   │   ├── state-machine.ts      # 34-transition state machine
│   │   ├── agent-scheduler.ts    # Priority queue
│   │   ├── tool-registry.ts      # Tools with sandboxed execution
│   │   ├── memory-layer.ts       # 3-tier memory + SQLite persistence
│   │   ├── reflection-loop.ts    # Quality evaluation loop
│   │   ├── context-builder.ts    # Token-aware context assembly
│   │   ├── brainRegistry.ts      # Brain registration
│   │   └── brains/               # Brain implementations
│   ├── execution/                # Execution Engine (80+ files)
│   │   ├── engine.ts             # Execution lifecycle
│   │   ├── circuitBreaker.ts     # Restart storm prevention
│   │   ├── executionMonitor.ts   # Heartbeat monitoring
│   │   ├── executionBudget.ts    # Budget enforcement
│   │   ├── executionAdmission.ts # Pressure-aware admission
│   │   ├── runtimeWatchdog.ts    # Stale execution detection
│   │   ├── failureClassifier.ts  # Failure categorization
│   │   ├── schedulerPressure.ts  # System pressure assessment
│   │   ├── executionJournal.ts   # Audit journal
│   │   ├── restartRateLimiter.ts # Restart rate limiting
│   │   ├── dependencyGraph.ts    # Loop dependency awareness
│   │   ├── runtimeSnapshot.ts    # Crash recovery snapshots
│   │   ├── gc.ts                 # Execution garbage collection
│   │   ├── phases/               # Planning, Decision, Step, Reflection
│   │   ├── policies/             # Timeout, Budget, Retry
│   │   ├── control/              # Controller, Registry, Scheduler
│   │   ├── modules/              # Planning, Decision, Step, Reflection
│   │   ├── trace/                # Validator, Replay, Coverage, CI
│   │   │   ├── validator/rules/  # 7 validation rules
│   │   │   ├── coverage/graph/   # Graph engine, drift, minimizer
│   │   │   └── ci/               # CI validation + fixture generation
│   │   └── failureIntelligence.ts
│   ├── kernel/                   # Service Kernel
│   │   ├── container.ts          # Kahn's algorithm dependency sort
│   │   ├── registry.ts           # Service registry
│   │   └── lifecycle.ts          # Service state machine
│   ├── telemetry/                # Telemetry
│   │   ├── eventBus.ts           # Typed pub/sub event bus
│   │   ├── tracer.ts             # Hierarchical spans
│   │   ├── metrics.ts            # Counters, gauges, histograms
│   │   └── store.ts              # Trace ring buffer
│   ├── signal-layer/             # Unified Signal Layer
│   │   ├── types.ts              # Signal types + escalation config
│   │   ├── signal-bus.ts         # SignalBus with TTL + escalation
│   │   ├── health-validator.ts   # Semantic health validation
│   │   └── index.ts              # Re-exports
│   ├── runtime-supervisor.ts     # Crash guards + adaptive loops
│   ├── ui-scheduler/             # On-demand compilation
│   ├── platform/                 # Platform services
│   ├── contracts/                # Brain/execution contracts
│   ├── normalizers.ts            # Defensive view models
│   ├── phoenix-api.ts            # Client API service
│   └── hooks/                    # React hooks (usePhoenixApi)
│
├── prisma/
│   └── schema.prisma             # SQLite schema (7 models)
│
└── public/
    └── phoenix-logo.png
```

---

## Tech Stack

| Layer | Technology |
|-------|-----------|
| **Framework** | Next.js 16 (App Router) |
| **Language** | TypeScript 5 (strict) |
| **Styling** | Tailwind CSS 4 + shadcn/ui (New York) |
| **Components** | Lucide icons, Framer Motion |
| **Database** | SQLite via Prisma ORM |
| **State** | Zustand + TanStack Query |
| **Theme** | next-themes (light/dark) |
| **Forms** | react-hook-form + zod |
| **Runtime** | Bun |

---

## Available Models

All models are served for **free** through the OllamaFreeAPI providers:

| Model | Size | Specialty | Capabilities |
|-------|------|-----------|-------------|
| LLaMA 3.2 3B | 3B | Fast | chat, code, fast, json |
| LLaMA 3.2 1B | 1B | Fast | chat, fast, json |
| LLaMA 3.1 8B | 8B | Code | chat, code, tools, json |
| DeepSeek R1 | 7B | Reasoning | reasoning, chat, code |
| DeepSeek R1 8B | 8B | Reasoning | reasoning, chat, code |
| GPT-OSS 20B | 20B | Reasoning | chat, code, reasoning |
| Mistral Latest | 7B | Balanced | chat, code, fast |
| Mistral 7B | 7B | Balanced | chat, code, fast |
| Mistral Nemo 12B | 12.2B | Balanced | chat, code, reasoning |
| Gemma 2 9B | 9B | Balanced | chat, code |
| Qwen 2.5 14B | 14B | Reasoning | chat, code, reasoning, multilingual |
| SmolLM2 135M | 135M | Fast | chat, fast |
| BakLLaVA | 7B | Vision | vision, chat |
| Phi-4 | 14B | Code | reasoning, code, chat |

---

## API Reference

### Gateway API

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/gateway/health` | System health with full telemetry (providers, metrics, supervisor, platform) |
| GET | `/api/gateway/models` | List all available models |
| GET | `/api/gateway/providers/status` | Provider status with circuit states and confidence scores |
| GET | `/api/gateway/usage` | Usage analytics and cost tracking |
| GET | `/api/gateway/costs` | Per-model cost breakdown |
| GET | `/api/gateway/logs` | Recent structured log entries |
| GET | `/api/gateway/model-info` | Detailed model information |
| POST | `/api/gateway/generate` | Generate text with a specific model |
| POST | `/api/gateway/chat/completions` | OpenAI-compatible chat completions |

### Agent API

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/agent/task` | Create and execute an agent goal |
| GET/POST/DELETE | `/api/agent/tools` | Tool registry management |
| GET/POST | `/api/agent/memory` | Memory layer operations |
| GET/DELETE | `/api/agent/sessions` | Session management |
| GET | `/api/agent/scheduler` | Priority queue stats |
| GET | `/api/agent/runtime` | Runtime status |

### Platform API

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/platform/status` | Kernel + execution + telemetry status |
| GET | `/api/platform/signals` | Signal Layer event stream (filterable) |
| POST | `/api/platform/signals` | Clear or resolve signals |
| GET | `/api/platform/executions` | Execution listing with filters |
| GET | `/api/platform/telemetry` | Events, traces, metrics |
| GET | `/api/platform/memory` | Process memory monitoring |
| GET | `/api/platform/intelligence` | Failure intelligence data |
| GET | `/api/platform/ui-scheduler` | UI Scheduler section status |
| POST | `/api/chaos` | Chaos engineering (inject failures) |

---

## Dashboard Sections

### Core
| Section | Description |
|---------|-------------|
| **Overview** | Provider health, performance metrics, reliability, traffic control, activity feed |
| **Agent Runtime** | Goal execution, plan steps, reflection results, session history |
| **Platform** | Kernel services, execution stats, telemetry overview, architecture stack |
| **Observability** | Runtime supervisor status, loop metrics, backoff state |
| **Signal Stream** | Unified event bus with TTL dedup, health correlation, escalation |
| **UI Scheduler** | Section compilation states, admission control, memory usage |
| **Providers** | Detailed provider cards with circuit breaker states |
| **Models** | Model browser with capabilities and pricing |
| **API Playground** | Interactive API testing interface |

### Intelligence
| Section | Description |
|---------|-------------|
| **Runtime OS** | OS-like view of runtime processes and resources |
| **Execution Layer** | Execution pipeline visualization |
| **Nervous System** | Recovery loop, circuit breaker, provider health |
| **Capability Registry** | Model capability matrix and specialty mapping |

### Operations
| Section | Description |
|---------|-------------|
| **Usage Analytics** | Per-model usage breakdown, cost tracking |
| **Budget** | Budget management and alerts |
| **Resilience** | Reliability engineering dashboard |
| **Intelligence** | Failure classification, epistemic analysis, learning |
| **AI Kernel** | AI kernel overview and configuration |

---

## Core Subsystems

### Circuit Breaker

Full state machine preventing cascading failures:

```
CLOSED ──(failures >= 3)──> OPEN ──(30s cooldown)──> HALF_OPEN ──(success)──> CLOSED
                                     │                         │
                                     └──────(failure)──────────┘
```

### Runtime Supervisor

Crash-safe background loop management with adaptive scheduling:

- **Crash Guards** — `uncaughtException` and `unhandledRejection` handlers
- **Loop Registry** — All background loops registered with priority, backoff, and jitter
- **Adaptive Scheduling** — Exponential backoff (2^errors) + random jitter per tick
- **Priority Classification** — `critical` (errors→error), `normal` (errors→warn), `background` (errors→debug)
- **Graceful Shutdown** — SIGTERM/SIGINT → stop loops → run shutdown hooks

### Kernel (Service Container)

Dependency-ordered service startup using Kahn's algorithm:

1. Runtime Supervisor → 2. Telemetry → 3. Execution Engine → 4. Agent Runtime → 5. Scheduler → 6. Gateway

Graceful degradation: if any service fails, all started services are stopped in reverse order.

---

## Signal Layer

The unified observability infrastructure that replaces raw `console.error` spam with structured, actionable signals.

### Signal Taxonomy

| Level | Meaning | Example |
|-------|---------|---------|
| `OPERATIONAL` | Expected runtime state | All providers down (outage) |
| `WARN` | Anomaly needing attention | High latency, near-threshold |
| `ERROR` | System bug | Unhandled exception, data corruption |
| `CRITICAL` | Escalated persistent issue | All providers dead for 2+ minutes |

### Key Features

1. **TTL Deduplication** — Same signal re-logs after 60s cooldown, then silence. Prevents spam while maintaining awareness.
2. **Health Score Correlation** — Every signal tagged with `[health:X]` (0-100 score computed from provider availability, latency, circuit states).
3. **Progressive Escalation** — Warnings auto-escalate based on persistence:
   - `all_providers_dead`: OPERATIONAL → CRITICAL after 2 minutes
   - `single_provider_down`: OPERATIONAL → WARN after 5 minutes
   - `high_latency`: OPERATIONAL → WARN after 3 minutes
4. **Resolution Tracking** — Signals can be marked as resolved when conditions improve.

### Usage

```typescript
import { emitSignal, getSignalBus, computeHealthScore } from "@/lib/signal-layer";

// Emit a signal
emitSignal("CircuitBreaker", "circuits_open", "2 circuit breakers open", {
  severity: "warn",
  category: "recovery",
  healthScore: 45,
  context: { providers: ["Fly.io #1", "Fly.io #2"] },
});

// Get signal snapshot
const snapshot = getSignalBus().getSnapshot();
// → { totalEventsEmitted, totalEventsSuppressed, activeSignals, topActiveSignals }

// Compute health score from providers
const score = computeHealthScore(healthResponse); // 0-100
```

---

## Configuration

### Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `DATABASE_URL` | `file:./db/phoenix.db` | SQLite database path |
| `NODE_ENV` | `development` | Environment mode |

### Key Constants (in `ollama-free.ts`)

| Constant | Default | Description |
|----------|---------|-------------|
| `CIRCUIT_BREAKER_THRESHOLD` | 3 | Failures before circuit opens |
| `CIRCUIT_BREAKER_RESET_MS` | 30,000 | Cooldown before HALF_OPEN |
| `MAX_CONCURRENT_REQUESTS` | 5 | Request queue concurrency |
| `RECOVERY_LOOP_INTERVAL_MS` | 30,000 | Health probe interval |
| `PROBE_JITTER_MS` | 5,000 | Random jitter range for probes |
| `HEALTH_CACHE_TTL_MS` | 30,000 | Health cache TTL |
| `REQUEST_TIMEOUT_MS` | 60,000 | Request timeout |

### Signal Bus Config

| Constant | Default | Description |
|----------|---------|-------------|
| `maxBufferSize` | 200 | Ring buffer capacity |
| `dedupTtlMs` | 60,000 | TTL for signal deduplication |
| `maxDedupEntries` | 100 | Maximum dedup cache entries |

---

## Development

### Commands

```bash
bun run dev          # Start dev server (port 3000, logs to dev.log)
bun run lint         # ESLint check
bun run db:push      # Push schema changes to SQLite
bun run db:generate  # Generate Prisma client
bun run db:migrate   # Run database migrations
```

### Architecture Principles

1. **`use client` / `use server`** — Client components for UI, server-side for API routes
2. **API Routes, not Server Actions** — All backend logic in `/api/*` routes
3. **Defensive View Models** — Normalizers ensure UI never crashes from unexpected API data
4. **Dynamic Imports** — All 22 dashboard sections loaded on-demand via `next/dynamic`
5. **Singleton Pattern** — Core subsystems (supervisor, kernel, signal bus) use `globalThis` for HMR-safe initialization
6. **Ring Buffers** — Logs, events, traces all use bounded buffers to prevent memory leaks

### Adding a New Dashboard Section

1. Create the component in `src/components/dashboard/MySection.tsx`
2. Register it in `src/lib/ui-scheduler/registry.ts` with priority and size
3. Add the NavSection type to `src/components/dashboard/Sidebar.tsx`
4. Add the dynamic import and switch case in `src/app/page.tsx`

---

## Database

SQLite via Prisma ORM with 7 models:

| Model | Purpose |
|-------|---------|
| `AgentSession` | Agent execution sessions with goals, plans, and results |
| `AgentMemory` | Three-tier memory (working, short_term, long_term) with importance scoring |
| `AgentStepResultDB` | Step execution results with timing and token counts |
| `AgentReflection` | Post-step reflection evaluations |
| `AgentStateTransition` | State machine audit log |
| `ScheduledTask` | Priority-queued scheduled tasks |
| `ToolCallHistory` | Tool invocation history with sandbox metadata |

---

## License

MIT
