"use client";

import { useState, useCallback } from "react";
import dynamic from "next/dynamic";
import { Sidebar, NavSection } from "@/components/dashboard/Sidebar";
import { useRegisterAllSections, useIdlePrefetch, SECTION_REGISTRY } from "@/lib/ui-scheduler";
import { Button } from "@/components/ui/button";
import { DEMO_API_KEYS } from "@/lib/phoenix-api";
import { Moon, Sun, Key, Github, Menu } from "lucide-react";
import { useTheme } from "next-themes";
import { motion, AnimatePresence } from "framer-motion";

// ─── Phoenix UI Scheduler: Dynamic Imports ──────────────────────
// All sections are loaded via dynamic() — Turbopack compiles ON DEMAND.
// This eliminates the 14,910-line monolithic upfront compilation.
//
// Architecture:
//   Page = Scheduler
//   Components = Jobs
//   dynamic() = Queue
//   Admission Control = Backpressure gate (max 3 concurrent, 4000 lines max)
//   Prefetch = requestIdleCallback optimization

const LoadingFallback = () => (
  <div className="space-y-4 p-6">
    <div className="flex items-center gap-3">
      <div className="h-6 w-48 bg-muted animate-pulse rounded" />
      <div className="h-4 w-24 bg-muted animate-pulse rounded" />
    </div>
    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
      {Array.from({ length: 3 }).map((_, i) => (
        <div key={i} className="h-28 bg-muted/50 animate-pulse rounded-lg" />
      ))}
    </div>
    <div className="h-64 bg-muted/30 animate-pulse rounded-lg" />
    <div className="h-48 bg-muted/20 animate-pulse rounded-lg" />
  </div>
);

// Dynamic section components — compiled on demand, not upfront
const DynamicOverview = dynamic(
  () => import("@/components/dashboard/Overview"),
  { ssr: false, loading: LoadingFallback }
);
const DynamicProviders = dynamic(
  () => import("@/components/dashboard/Providers"),
  { ssr: false, loading: LoadingFallback }
);
const DynamicModels = dynamic(
  () => import("@/components/dashboard/Models"),
  { ssr: false, loading: LoadingFallback }
);
const DynamicUsage = dynamic(
  () => import("@/components/dashboard/Usage"),
  { ssr: false, loading: LoadingFallback }
);
const DynamicBudget = dynamic(
  () => import("@/components/dashboard/Budget"),
  { ssr: false, loading: LoadingFallback }
);
const DynamicReliabilityBudget = dynamic(
  () => import("@/components/dashboard/ReliabilityBudget"),
  { ssr: false, loading: LoadingFallback }
);
const DynamicAdaptiveRuntime = dynamic(
  () => import("@/components/dashboard/AdaptiveRuntime"),
  { ssr: false, loading: LoadingFallback }
);
const DynamicNervousSystem = dynamic(
  () => import("@/components/dashboard/NervousSystem"),
  { ssr: false, loading: LoadingFallback }
);
const DynamicCapabilityRegistry = dynamic(
  () => import("@/components/dashboard/CapabilityRegistry"),
  { ssr: false, loading: LoadingFallback }
);
const DynamicExecutionPlanner = dynamic(
  () => import("@/components/dashboard/ExecutionPlanner"),
  { ssr: false, loading: LoadingFallback }
);
const DynamicExecutionLayer = dynamic(
  () => import("@/components/dashboard/ExecutionLayer"),
  { ssr: false, loading: LoadingFallback }
);
const DynamicRuntimeOS = dynamic(
  () => import("@/components/dashboard/RuntimeOS"),
  { ssr: false, loading: LoadingFallback }
);
const DynamicAICloudKernel = dynamic(
  () => import("@/components/dashboard/AICloudKernel"),
  { ssr: false, loading: LoadingFallback }
);
const DynamicApiPlayground = dynamic(
  () => import("@/components/dashboard/ApiPlayground"),
  { ssr: false, loading: LoadingFallback }
);
const DynamicResilienceEngine = dynamic(
  () => import("@/components/dashboard/ResilienceEngine"),
  { ssr: false, loading: LoadingFallback }
);
const DynamicAgentRuntime = dynamic(
  () => import("@/components/dashboard/AgentRuntime"),
  { ssr: false, loading: LoadingFallback }
);
const DynamicPlatformView = dynamic(
  () => import("@/components/dashboard/PlatformView"),
  { ssr: false, loading: LoadingFallback }
);
const DynamicRuntimeObservability = dynamic(
  () => import("@/components/dashboard/RuntimeObservability"),
  { ssr: false, loading: LoadingFallback }
);
const DynamicFailureIntelligence = dynamic(
  () => import("@/components/dashboard/FailureIntelligence"),
  { ssr: false, loading: LoadingFallback }
);
const DynamicUIScheduler = dynamic(
  () => import("@/components/dashboard/UIScheduler"),
  { ssr: false, loading: LoadingFallback }
);


// ─── Section Registry ──────────────────────────────────────────
// Only the ACTIVE section's component code is sent to the browser.
// Previously: ALL 20 components compiled upfront (~14,910 lines).
// Now: Only 1 component compiled at a time (on-demand).

// ─── Section Titles ─────────────────────────────────────────────

const sectionTitles: Record<NavSection, string> = Object.fromEntries(
  SECTION_REGISTRY.map((s) => [s.key, s.label])
) as Record<NavSection, string>;

// ─── Motion Variants ────────────────────────────────────────────

const pageVariants = {
  initial: { opacity: 0, y: 12 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, y: -8 },
};

// ─── Dashboard Component ────────────────────────────────────────

export default function Dashboard() {
  const [activeSection, setActiveSection] = useState<NavSection>("overview");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(true);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [apiKey, setApiKey] = useState("free");
  const { setTheme, resolvedTheme } = useTheme();

  // Initialize UI Scheduler — register all sections for tracking
  useRegisterAllSections();
  // Enable idle prefetch — loads low-priority sections during user idle
  useIdlePrefetch();

  // mounted is derived from resolvedTheme (null on server, string on client)
  const mounted = resolvedTheme !== undefined;

  const toggleTheme = useCallback(() => {
    setTheme(resolvedTheme === "dark" ? "light" : "dark");
  }, [resolvedTheme, setTheme]);

  const handleMobileToggle = useCallback(() => {
    setSidebarOpen((prev) => !prev);
  }, []);

  const handleSectionChange = useCallback((section: NavSection) => {
    setActiveSection(section);
    if (typeof window !== "undefined" && window.innerWidth < 1024) {
      setSidebarOpen(false);
    }
  }, []);

  // Render the active section with proper prop passing
  const renderSection = useCallback(() => {
    switch (activeSection) {
      case "overview":
        return <DynamicOverview apiKey={apiKey} />;
      case "providers":
        return <DynamicProviders />;
      case "models":
        return <DynamicModels />;
      case "usage":
        return <DynamicUsage apiKey={apiKey} />;
      case "budget":
        return <DynamicBudget apiKey={apiKey} />;
      case "reliability":
        return <DynamicReliabilityBudget />;
      case "adaptive":
        return <DynamicAdaptiveRuntime />;
      case "nervous-system":
        return <DynamicNervousSystem />;
      case "capability-registry":
        return <DynamicCapabilityRegistry />;
      case "execution-planner":
        return <DynamicExecutionPlanner />;
      case "execution-layer":
        return <DynamicExecutionLayer />;
      case "runtime-os":
        return <DynamicRuntimeOS />;
      case "ai-kernel":
        return <DynamicAICloudKernel />;
      case "playground":
        return <DynamicApiPlayground />;
      case "resilience":
        return <DynamicResilienceEngine />;
      case "agent-runtime":
        return <DynamicAgentRuntime />;
      case "platform":
        return <DynamicPlatformView />;
      case "runtime-observability":
        return <DynamicRuntimeObservability />;
      case "failure-intelligence":
        return <DynamicFailureIntelligence />;
      case "ui-scheduler":
        return <DynamicUIScheduler />;
      default:
        return <DynamicOverview apiKey={apiKey} />;
    }
  }, [activeSection, apiKey]);

  return (
    <div className="min-h-screen bg-background flex">
      {/* Desktop Sidebar */}
      <div className="hidden lg:block">
        <Sidebar
          activeSection={activeSection}
          onSectionChange={handleSectionChange}
          collapsed={sidebarCollapsed}
          onToggle={() => setSidebarCollapsed(!sidebarCollapsed)}
          isMobile={false}
        />
      </div>

      {/* Mobile Sidebar Overlay */}
      <AnimatePresence>
        {sidebarOpen && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="fixed inset-0 bg-black/50 z-40 lg:hidden"
              onClick={() => setSidebarOpen(false)}
            />
            <motion.div
              initial={{ x: -280 }}
              animate={{ x: 0 }}
              exit={{ x: -280 }}
              transition={{ type: "spring", damping: 30, stiffness: 300 }}
              className="fixed left-0 top-0 h-full w-72 z-50 lg:hidden"
            >
              <Sidebar
                activeSection={activeSection}
                onSectionChange={handleSectionChange}
                collapsed={false}
                onToggle={() => setSidebarOpen(false)}
                isMobile={true}
              />
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Header */}
        <header className="sticky top-0 z-30 border-b bg-background/80 backdrop-blur-xl supports-[backdrop-filter]:bg-background/60">
          <div className="flex items-center justify-between px-4 lg:px-6 h-14">
            {/* Left: Mobile menu + Title */}
            <div className="flex items-center gap-3">
              <Button
                variant="ghost"
                size="icon"
                className="lg:hidden -ml-2"
                onClick={handleMobileToggle}
              >
                <Menu className="h-5 w-5" />
              </Button>
              <div>
                <h1 className="text-lg font-semibold tracking-tight">
                  {sectionTitles[activeSection] || activeSection}
                </h1>
              </div>
            </div>

            {/* Right: API Key + Theme */}
            <div className="flex items-center gap-2">
              {/* API Key Selector */}
              <div className="hidden sm:flex items-center gap-2">
                <Key className="h-3.5 w-3.5 text-muted-foreground" />
                <select
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  className="bg-muted/60 border border-border rounded-md px-2.5 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-ring transition-colors cursor-pointer"
                >
                  {DEMO_API_KEYS.map((demo) => (
                    <option key={demo.key} value={demo.key}>
                      {demo.name} (${demo.budget})
                    </option>
                  ))}
                </select>
              </div>

              {/* Theme Toggle */}
              <Button
                variant="ghost"
                size="icon"
                onClick={toggleTheme}
                className="h-9 w-9"
              >
                {mounted && resolvedTheme === "dark" ? (
                  <Sun className="h-4 w-4" />
                ) : (
                  <Moon className="h-4 w-4" />
                )}
              </Button>
            </div>
          </div>
        </header>

        {/* Page Content — Only renders the ACTIVE section */}
        <main className="flex-1 p-4 lg:p-6 overflow-auto">
          <AnimatePresence mode="wait">
            <motion.div
              key={activeSection}
              variants={pageVariants}
              initial="initial"
              animate="animate"
              exit="exit"
              transition={{ duration: 0.2, ease: "easeOut" }}
            >
              {renderSection()}
            </motion.div>
          </AnimatePresence>
        </main>

        {/* Footer */}
        <footer className="border-t bg-background/50 backdrop-blur-sm">
          <div className="px-4 lg:px-6 py-3">
            <div className="flex flex-col sm:flex-row items-center justify-between gap-2">
              <div className="flex items-center gap-3 text-xs text-muted-foreground">
                <span className="font-medium">Phoenix Agent OS</span>
                <span className="w-1 h-1 rounded-full bg-muted-foreground/40" />
                <span>v9.1</span>
                <span className="w-1 h-1 rounded-full bg-muted-foreground/40" />
                <span>Agent Execution Platform</span>
                <span className="w-1 h-1 rounded-full bg-muted-foreground/40" />
                <span className="text-emerald-600 dark:text-emerald-400">UI Scheduler Active</span>
              </div>
              <div className="flex items-center gap-1">
                <Button variant="ghost" size="sm" className="h-7 text-xs" asChild>
                  <a
                    href="https://github.com/pounct/Phoenix"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <Github className="h-3.5 w-3.5 mr-1" />
                    GitHub
                  </a>
                </Button>
              </div>
            </div>
          </div>
        </footer>
      </div>
    </div>
  );
}
