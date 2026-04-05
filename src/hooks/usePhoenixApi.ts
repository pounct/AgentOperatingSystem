"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import {
  getHealth,
  getProvidersStatus,
  getModels,
  getUsage,
  generateText,
  HealthResponse,
  ProvidersStatusResponse,
  ModelsResponse,
  UsageResponse,
  GenerateResponse,
  ErrorResponse,
} from "@/lib/phoenix-api";
import { normalizeHealth, normalizeProviders, normalizeModels, normalizeUsage } from "@/lib/normalizers";

interface UsePhoenixApiState {
  health: HealthResponse | null;
  providers: ProvidersStatusResponse | null;
  models: ModelsResponse | null;
  usage: UsageResponse | null;
  loading: {
    health: boolean;
    providers: boolean;
    models: boolean;
    usage: boolean;
  };
  error: ErrorResponse | null;
}

// Safe default state - never undefined
const DEFAULT_STATE: UsePhoenixApiState = {
  health: null,
  providers: null,
  models: null,
  usage: null,
  loading: {
    health: true,
    providers: true,
    models: true,
    usage: false,
  },
  error: null,
};

/**
 * Custom hook for Phoenix API state management
 */
export function usePhoenixApi(apiKey: string = "") {
  const [state, setState] = useState<UsePhoenixApiState>(DEFAULT_STATE);

  const mountedRef = useRef(true);
  const initialLoadRef = useRef(false);

  // Cleanup on unmount
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Initial data fetch - runs once on mount
  useEffect(() => {
    if (initialLoadRef.current) return;
    initialLoadRef.current = true;

    const fetchInitialData = async () => {
      // Fetch health
      const healthResult = await getHealth();
      if (mountedRef.current) {
        setState((prev) => ({
          ...prev,
          health: healthResult.data,
          error: healthResult.error || prev.error,
          loading: { ...prev.loading, health: false },
        }));
      }

      // Fetch providers
      const providersResult = await getProvidersStatus();
      if (mountedRef.current) {
        setState((prev) => ({
          ...prev,
          providers: providersResult.data,
          error: providersResult.error || prev.error,
          loading: { ...prev.loading, providers: false },
        }));
      }

      // Fetch models
      const modelsResult = await getModels();
      if (mountedRef.current) {
        setState((prev) => ({
          ...prev,
          models: modelsResult.data,
          error: modelsResult.error || prev.error,
          loading: { ...prev.loading, models: false },
        }));
      }
    };

    fetchInitialData();
  }, []);

  // Fetch usage when API key changes
  useEffect(() => {
    let cancelled = false;

    const fetchUsageData = async () => {
      if (!apiKey) {
        if (!cancelled && mountedRef.current) {
          setState((prev) => ({ ...prev, usage: null }));
        }
        return;
      }

      if (!cancelled && mountedRef.current) {
        setState((prev) => ({ ...prev, loading: { ...prev.loading, usage: true } }));
      }

      const result = await getUsage(apiKey);

      if (!cancelled && mountedRef.current) {
        setState((prev) => ({
          ...prev,
          usage: result.data,
          error: result.error || prev.error,
          loading: { ...prev.loading, usage: false },
        }));
      }
    };

    fetchUsageData();

    return () => {
      cancelled = true;
    };
  }, [apiKey]);

  // Fetch health status
  const fetchHealth = useCallback(async () => {
    setState((prev) => ({ ...prev, loading: { ...prev.loading, health: true } }));
    const { data, error } = await getHealth();
    if (mountedRef.current) {
      setState((prev) => ({
        ...prev,
        health: data,
        error: error || prev.error,
        loading: { ...prev.loading, health: false },
      }));
    }
    return { data, error };
  }, []);

  // Fetch providers status
  const fetchProviders = useCallback(async () => {
    setState((prev) => ({ ...prev, loading: { ...prev.loading, providers: true } }));
    const { data, error } = await getProvidersStatus();
    if (mountedRef.current) {
      setState((prev) => ({
        ...prev,
        providers: data,
        error: error || prev.error,
        loading: { ...prev.loading, providers: false },
      }));
    }
    return { data, error };
  }, []);

  // Fetch models
  const fetchModels = useCallback(async () => {
    setState((prev) => ({ ...prev, loading: { ...prev.loading, models: true } }));
    const { data, error } = await getModels();
    if (mountedRef.current) {
      setState((prev) => ({
        ...prev,
        models: data,
        error: error || prev.error,
        loading: { ...prev.loading, models: false },
      }));
    }
    return { data, error };
  }, []);

  // Fetch usage for the given API key
  const fetchUsage = useCallback(async (key?: string) => {
    const effectiveKey = key || apiKey;
    if (!effectiveKey) {
      return { data: null, error: { error: { code: "AUTH_ERROR", message: "API key required", details: null, request_id: "" } } };
    }
    setState((prev) => ({ ...prev, loading: { ...prev.loading, usage: true } }));
    const { data, error } = await getUsage(effectiveKey);
    if (mountedRef.current) {
      setState((prev) => ({
        ...prev,
        usage: data,
        error: error || prev.error,
        loading: { ...prev.loading, usage: false },
      }));
    }
    return { data, error };
  }, [apiKey]);

  // Generate text
  const generate = useCallback(
    async (prompt: string, model: string): Promise<{ data: GenerateResponse | null; error: ErrorResponse | null }> => {
      if (!apiKey) {
        return { data: null, error: { error: { code: "AUTH_ERROR", message: "API key required", details: null, request_id: "" } } };
      }
      return generateText(apiKey, prompt, model);
    },
    [apiKey]
  );

  // Refresh all data
  const refreshAll = useCallback(async () => {
    await Promise.all([fetchHealth(), fetchProviders(), fetchModels()]);
    if (apiKey) {
      await fetchUsage();
    }
  }, [fetchHealth, fetchProviders, fetchModels, fetchUsage, apiKey]);

  return {
    ...state,
    fetchHealth,
    fetchProviders,
    fetchModels,
    fetchUsage,
    generate,
    refreshAll,
  };
}

/**
 * Hook for generating text with loading state
 */
export function useGenerateText() {
  const [loading, setLoading] = useState(false);
  const [response, setResponse] = useState<GenerateResponse | null>(null);
  const [error, setError] = useState<ErrorResponse | null>(null);

  const generate = useCallback(async (apiKey: string, prompt: string, model: string) => {
    setLoading(true);
    setError(null);
    setResponse(null);

    const { data, error } = await generateText(apiKey, prompt, model);

    setLoading(false);
    if (error) {
      setError(error);
    } else {
      setResponse(data);
    }

    return { data, error };
  }, []);

  const reset = useCallback(() => {
    setLoading(false);
    setResponse(null);
    setError(null);
  }, []);

  return { loading, response, error, generate, reset };
}
