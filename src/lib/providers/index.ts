/**
 * Phoenix Provider Adapter — Index
 *
 * Central export point for all provider adapters.
 * Currently: OllamaFreeAPI only.
 * Future: OpenRouter, Local Ollama, vLLM, etc.
 *
 * Architecture:
 *   Gateway = providers abstraction only
 *   Phoenix = orchestration brain
 */

export {
  // OllamaFreeAPI provider
  providerEndpoints,
  AVAILABLE_MODELS,
  gatewayStartTime,
  CIRCUIT_BREAKER_THRESHOLD,
  CIRCUIT_BREAKER_RESET_MS,
  HEALTH_CHECK_TIMEOUT_MS,
  REQUEST_TIMEOUT_MS,
  recordSuccess,
  recordFailure,
  findBestProvider,
  probeProvider,
  probeAllProviders,
  getModelsByProvider,
  getOpenAIModelsResponse,
} from "./ollama-free";

export type {
  ProviderEndpoint,
  ProviderModel,
  OpenAIModelsResponse,
  OpenAIModel,
  ModelsResponse,
  ProvidersStatusResponse,
  HealthResponse,
  UsageResponse,
  CircuitState,
} from "./types";
