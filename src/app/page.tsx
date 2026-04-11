"use client";

import { useState, useEffect, useCallback } from "react";
import { Sidebar, NavSection } from "@/components/dashboard/Sidebar";
import { Overview } from "@/components/dashboard/Overview";
import { Providers } from "@/components/dashboard/Providers";
import { Models } from "@/components/dashboard/Models";
import { Usage } from "@/components/dashboard/Usage";
import { Budget } from "@/components/dashboard/Budget";
import { ReliabilityBudget } from "@/components/dashboard/ReliabilityBudget";
import { AdaptiveRuntime } from "@/components/dashboard/AdaptiveRuntime";
import { NervousSystem } from "@/components/dashboard/NervousSystem";
import { CapabilityRegistryDashboard } from "@/components/dashboard/CapabilityRegistry";
import { ExecutionPlannerDashboard } from "@/components/dashboard/ExecutionPlanner";
import { ExecutionLayerDashboard } from "@/components/dashboard/ExecutionLayer";
import { RuntimeOSDashboard } from "@/components/dashboard/RuntimeOS";
import { AICloudKernel } from "@/components/dashboard/AICloudKernel";
import { ApiPlayground } from "@/components/dashboard/ApiPlayground";
import { ResilienceEngine } from "@/components/dashboard/ResilienceEngine";
import { AgentRuntime } from "@/components/dashboard/AgentRuntime";
import { PlatformView } from "@/components/dashboard/PlatformView";
import { RuntimeObservability } from "@/components/dashboard/RuntimeObservability";
import { FailureIntelligenceDashboard } from "@/components/dashboard/FailureIntelligence";
import { Button } from "@/components/ui/button";
import { DEMO_API_KEYS } from "@/lib/phoenix-api";
import { Moon, Sun, Key, Github, ExternalLink, Menu } from "lucide-react";
import { useTheme } from "next-themes";
import { motion, AnimatePresence } from "framer-motion";

const sectionTitles: Record<NavSection, string> = {
  overview: "Overview",
  "agent-runtime": "Agent Runtime",
  "runtime-os": "Runtime OS",
  "execution-layer": "Execution Layer",
  providers: "Providers",
  models: "Models",
  usage: "Usage Analytics",
  budget: "Budget Management",
  reliability: "Reliability Budget",
  adaptive: "Adaptive Runtime",
  "nervous-system": "Nervous System",
  "capability-registry": "Capability Registry",
  "execution-planner": "Execution Planner",
  "ai-kernel": "AI Cloud Kernel",
  resilience: "Resilience Engine",
  playground: "API Playground",
  platform: "Platform",
  "runtime-observability": "Runtime Observability",
  "failure-intelligence": "Failure Intelligence",
};

const pageVariants = {
  initial: { opacity: 0, y: 12 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, y: -8 },
};

export default function Dashboard() {
  const [activeSection, setActiveSection] = useState<NavSection>("overview");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(true);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [apiKey, setApiKey] = useState("free");
  const { theme, setTheme, resolvedTheme } = useTheme();

  // mounted is derived from resolvedTheme (null on server, string on client)
  const mounted = resolvedTheme !== undefined;
  const isMobile = typeof window !== "undefined" && window.innerWidth < 1024;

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

  const renderSection = () => {
    switch (activeSection) {
      case "overview":
        return <Overview apiKey={apiKey} />;
      case "agent-runtime":
        return <AgentRuntime />;
      case "runtime-os":
        return <RuntimeOSDashboard />;
      case "execution-layer":
        return <ExecutionLayerDashboard />;
      case "providers":
        return <Providers />;
      case "models":
        return <Models />;
      case "usage":
        return <Usage apiKey={apiKey} />;
      case "budget":
        return <Budget apiKey={apiKey} />;
      case "reliability":
        return <ReliabilityBudget />;
      case "adaptive":
        return <AdaptiveRuntime />;
      case "nervous-system":
        return <NervousSystem />;
      case "capability-registry":
        return <CapabilityRegistryDashboard />;
      case "execution-planner":
        return <ExecutionPlannerDashboard />;
      case "ai-kernel":
        return <AICloudKernel />;
      case "resilience":
        return <ResilienceEngine />;
      case "playground":
        return <ApiPlayground />;
      case "platform":
        return <PlatformView />;
      case "runtime-observability":
        return <RuntimeObservability />;
      case "failure-intelligence":
        return <FailureIntelligenceDashboard />;
      default:
        return <Overview apiKey={apiKey} />;
    }
  };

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
                  {sectionTitles[activeSection]}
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

        {/* Page Content */}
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
                <span>v9.0</span>
                <span className="w-1 h-1 rounded-full bg-muted-foreground/40" />
                <span>Agent Execution Platform</span>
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
