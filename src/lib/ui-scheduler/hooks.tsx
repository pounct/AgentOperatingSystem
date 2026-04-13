/**
 * Phoenix UI Scheduler — React Integration
 *
 * Custom hooks that bridge the UI Scheduler with Next.js dynamic imports.
 * Provides scheduled lazy loading with admission control and idle prefetch.
 */

"use client";

import { useEffect, useRef, useState } from "react";
import { getUIScheduler } from "./scheduler";
import { SECTION_REGISTRY } from "./registry";
import { sectionPreloadMap } from "./preload";
import type { UISchedulerMetrics, ScheduledSection } from "./types";

/** Track prefetch promises to avoid duplicate prefetches */
const prefetchPromises = new Map<string, Promise<void>>();

/**
 * Hook to get scheduler metrics (reactive).
 * Polls at the given interval.
 */
export function useSchedulerMetrics(pollIntervalMs = 2000): UISchedulerMetrics {
  const [metrics, setMetrics] = useState<UISchedulerMetrics>(() =>
    getUIScheduler().getMetrics()
  );
  const schedulerRef = useRef(getUIScheduler());

  useEffect(() => {
    const interval = setInterval(() => {
      setMetrics(schedulerRef.current.getMetrics());
    }, pollIntervalMs);
    return () => clearInterval(interval);
  }, [pollIntervalMs]);

  return metrics;
}

/**
 * Hook to register all sections with the scheduler on mount.
 * Should be called once at the app root level.
 */
export function useRegisterAllSections(): void {
  const schedulerRef = useRef(getUIScheduler());
  const registeredRef = useRef(false);

  useEffect(() => {
    if (registeredRef.current) return;
    registeredRef.current = true;

    for (const def of SECTION_REGISTRY) {
      schedulerRef.current.register(
        def.key,
        def.label,
        def.priority,
        def.estimatedSizeLines
      );
    }
  }, []);
}

/**
 * Hook to start idle prefetching.
 * Starts prefetching low-priority sections after the user has been idle.
 * Uses explicit static import paths from the preload map (Turbopack-compatible).
 */
export function useIdlePrefetch(): void {
  const schedulerRef = useRef(getUIScheduler());
  const lastActivityRef = useRef(Date.now());

  useEffect(() => {
    const resetIdle = () => {
      lastActivityRef.current = Date.now();
    };

    // Track user activity
    const events = ["mousemove", "keydown", "scroll", "touchstart", "click"];
    for (const event of events) {
      window.addEventListener(event, resetIdle, { passive: true });
    }

    // Idle detection loop — checks every second
    const idleCheck = setInterval(() => {
      const idleTime = Date.now() - lastActivityRef.current;
      const config = schedulerRef.current.getConfig();
      if (idleTime >= config.prefetchIdleDelayMs) {
        const queue = schedulerRef.current.getPrefetchQueue();
        if (queue.length > 0) {
          prefetchSections(queue.slice(0, config.maxPrefetchPerCycle));
        }
      }
    }, 1000);

    return () => {
      for (const event of events) {
        window.removeEventListener(event, resetIdle);
      }
      clearInterval(idleCheck);
    };
  }, []);
}

/**
 * Prefetch a list of sections using the static preload map.
 * Each entry in sectionPreloadMap has an explicit dynamic import()
 * with a STATIC path — compatible with Turbopack code splitting.
 */
async function prefetchSections(
  sections: ScheduledSection[]
): Promise<void> {
  for (const section of sections) {
    // Skip if already prefetching
    if (prefetchPromises.has(section.key)) {
      continue;
    }

    const preloadFn = sectionPreloadMap[section.key];
    if (!preloadFn) continue;

    // Create prefetch promise (fire-and-forget)
    const promise = preloadFn()
      .then((mod) => {
        getUIScheduler().markPrefetched(section.key);
        prefetchPromises.delete(section.key);
      })
      .catch(() => {
        prefetchPromises.delete(section.key);
      });

    prefetchPromises.set(section.key, promise);
  }
}
