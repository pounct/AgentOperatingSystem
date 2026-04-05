/**
 * Phoenix API Response Normalizers
 *
 * Pattern: Defensive View Models
 * Rule: UI must be crash-proof, even when runtime is unstable
 *
 * Flow:
 *   API Response → Normalizer → View Model → UI
 *
 * Architecture:
 *   Gateway → Provider Adapter → Normalizer → Phoenix UI
 */

import type {
  HealthResponse,
  ProvidersStatusResponse,
  ModelsResponse,
  UsageResponse,
  ProviderHealthDTO,
} from "./phoenix-api";

// ============ View Models (Safe, Normalized) ============

export interface ProviderHealthViewModel {
  name: string;
  available: boolean;
  latency: number;
  modelsCount: number;
  description: string;
}

export interface HealthViewModel {
  status: string;
  version: string;
  providers: ProviderHealthViewModel[];
  isHealthy: boolean;
}

export interface ProvidersViewModel {
  providers: ProviderHealthViewModel[];
  fallbackChain: string[];
  availableCount: number;
  totalCount: number;
}

export interface ModelViewModel {
  name: string;
  provider: string;
  capabilities: string[];
  specialty: string;
  size: string;
  isFree: boolean;
}

export interface ModelsViewModel {
  models: Record<string, string[]>;
  providers: string[];
  totalModels: number;
}

export interface UsageViewModel {
  user: string;
  budgetLimit: number;
  currentSpend: number;
  remainingBudget: number;
  percentUsed: number;
  models: Array<{
    name: string;
    inputTokens: number;
    outputTokens: number;
    cost: number;
    requests: number;
  }>;
}

// ============ Normalizers ============

/**
 * Normalize health response
 */
export function normalizeHealth(data: HealthResponse | null | undefined): HealthViewModel {
  const defaultResult: HealthViewModel = {
    status: "unknown",
    version: "0.0.0",
    providers: [],
    isHealthy: false,
  };

  if (!data) return defaultResult;

  const providers: ProviderHealthViewModel[] = (data.providers || []).map((p) => {
    if (typeof p === "string") {
      return { name: p, available: true, latency: 0, modelsCount: 0, description: "" };
    }
    return {
      name: p.name || "unknown",
      available: p.available ?? true,
      latency: p.latency_ms ?? 0,
      modelsCount: p.models_available ?? 0,
      description: "",
    };
  });

  return {
    status: data.status || "unknown",
    version: data.version || "0.0.0",
    providers,
    isHealthy: data.status === "healthy" || data.status === "ok",
  };
}

/**
 * Normalize providers response
 */
export function normalizeProviders(data: ProvidersStatusResponse | null | undefined): ProvidersViewModel {
  const defaultResult: ProvidersViewModel = {
    providers: [],
    fallbackChain: [],
    availableCount: 0,
    totalCount: 0,
  };

  if (!data) return defaultResult;

  const providers: ProviderHealthViewModel[] = (data.providers || []).map((p) => ({
    name: p.name || "unknown",
    available: p.available ?? false,
    latency: p.latency ?? 0,
    modelsCount: p.models_count ?? 0,
    description: p.description || "",
  }));

  return {
    providers,
    fallbackChain: data.fallback_chain || [],
    availableCount: providers.filter((p) => p.available).length,
    totalCount: providers.length,
  };
}

/**
 * Normalize models response
 *
 * CRITICAL: This is where Gateway → Phoenix data flow is validated.
 * If this returns empty, Models.tsx shows "No models found".
 */
export function normalizeModels(data: ModelsResponse | null | undefined): ModelsViewModel {
  const defaultResult: ModelsViewModel = {
    models: {},
    providers: [],
    totalModels: 0,
  };

  if (!data) return defaultResult;

  const models = data.models || {};
  const providers = Object.keys(models);

  const totalModels = Object.values(models).reduce((acc: number, modelList) => {
    return acc + (Array.isArray(modelList) ? modelList.length : 0);
  }, 0);

  return {
    models,
    providers,
    totalModels,
  };
}

/**
 * Normalize usage response
 */
export function normalizeUsage(data: UsageResponse | null | undefined): UsageViewModel {
  const defaultResult: UsageViewModel = {
    user: "unknown",
    budgetLimit: 0,
    currentSpend: 0,
    remainingBudget: 0,
    percentUsed: 0,
    models: [],
  };

  if (!data) return defaultResult;

  const budgetLimit = data.budget_limit ?? 0;
  const currentSpend = data.current_spend ?? 0;
  const remainingBudget = data.remaining_budget ?? budgetLimit - currentSpend;
  const percentUsed = budgetLimit > 0 ? (currentSpend / budgetLimit) * 100 : 0;

  const models = Object.entries(data.usage_by_model || {}).map(([name, usage]) => ({
    name,
    inputTokens: usage?.input_tokens ?? 0,
    outputTokens: usage?.output_tokens ?? 0,
    cost: usage?.cost ?? 0,
    requests: usage?.requests ?? 0,
  }));

  return {
    user: data.user || "unknown",
    budgetLimit,
    currentSpend,
    remainingBudget,
    percentUsed,
    models,
  };
}

// ============ Safe Access Helpers ============

export function safeLength<T>(arr: T[] | undefined | null): number {
  return Array.isArray(arr) ? arr.length : 0;
}

export function safeValues<T>(obj: Record<string, T> | undefined | null): T[] {
  return obj ? Object.values(obj) : [];
}

export function safeKeys<T>(obj: Record<string, T> | undefined | null): string[] {
  return obj ? Object.keys(obj) : [];
}

export function safeRecord<T>(value: unknown): Record<string, T> {
  if (!value) return {};
  if (typeof value !== "object") return {};
  return value as Record<string, T>;
}

export function safeArray<T>(value: T[] | undefined | null): T[] {
  return Array.isArray(value) ? value : [];
}
