"use client";

import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import {
  LayoutDashboard,
  Server,
  Cpu,
  BarChart3,
  Wallet,
  Terminal,
  Brain,
  Network,
  Layers,
  Cloud,
  Zap,
  Shield,
  Activity,
  Bot,
  Boxes,
  Sparkles,
  Timer,
  Radio,
} from "lucide-react";
import Image from "next/image";

export type NavSection =
  | "overview"
  | "agent-runtime"
  | "runtime-os"
  | "execution-layer"
  | "providers"
  | "models"
  | "usage"
  | "budget"
  | "nervous-system"
  | "capability-registry"
  | "execution-planner"
  | "ai-kernel"
  | "resilience"
  | "playground"
  | "reliability"
  | "adaptive"
  | "platform"
  | "runtime-observability"
  | "failure-intelligence"
  | "signal-stream"
  | "ui-scheduler";

interface SidebarProps {
  activeSection: NavSection;
  onSectionChange: (section: NavSection) => void;
  collapsed: boolean;
  onToggle: () => void;
  isMobile: boolean;
}

const navGroups: {
  label?: string;
  items: { id: NavSection; label: string; icon: typeof LayoutDashboard }[];
}[] = [
  {
    label: "Core",
    items: [
      { id: "overview", label: "Overview", icon: LayoutDashboard },
      { id: "agent-runtime", label: "Agent Runtime", icon: Bot },
      { id: "platform", label: "Platform", icon: Boxes },
      { id: "runtime-observability", label: "Observability", icon: Activity },
      { id: "signal-stream", label: "Signal Stream", icon: Radio },
      { id: "ui-scheduler", label: "UI Scheduler", icon: Timer },
      { id: "providers", label: "Providers", icon: Server },
      { id: "models", label: "Models", icon: Cpu },
      { id: "playground", label: "API Playground", icon: Terminal },
    ],
  },
  {
    label: "Intelligence",
    items: [
      { id: "runtime-os", label: "Runtime OS", icon: Brain },
      { id: "execution-layer", label: "Execution Layer", icon: Zap },
      { id: "nervous-system", label: "Nervous System", icon: Network },
      { id: "capability-registry", label: "Capability Registry", icon: Layers },
    ],
  },
  {
    label: "Operations",
    items: [
      { id: "usage", label: "Usage Analytics", icon: BarChart3 },
      { id: "budget", label: "Budget", icon: Wallet },
      { id: "resilience", label: "Resilience", icon: Shield },
      { id: "failure-intelligence", label: "Intelligence", icon: Sparkles },
      { id: "ai-kernel", label: "AI Kernel", icon: Cloud },
    ],
  },
];

export function Sidebar({
  activeSection,
  onSectionChange,
  collapsed,
  isMobile,
}: SidebarProps) {
  const sidebarContent = (
    <div className="flex flex-col h-full bg-sidebar text-sidebar-foreground">
      {/* Logo */}
      <div className="flex items-center gap-3 px-4 py-4 border-b border-sidebar-border">
        <div className="relative shrink-0">
          <Image
            src="/phoenix-logo.png"
            alt="Phoenix Logo"
            width={32}
            height={32}
            className="rounded-lg"
          />
          <div className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 bg-green-500 rounded-full border-2 border-sidebar" />
        </div>
        {!collapsed && (
          <div className="flex flex-col min-w-0">
            <span className="font-bold text-sm tracking-tight">Phoenix</span>
            <span className="text-[10px] text-sidebar-foreground/50 font-medium">
              Agent Execution Platform
            </span>
          </div>
        )}
      </div>

      {/* Navigation */}
      <ScrollArea className="flex-1 px-3 py-3">
        <nav className="space-y-5">
          {navGroups.map((group) => (
            <div key={group.label}>
              {!collapsed && group.label && (
                <p className="px-2 mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-sidebar-foreground/40">
                  {group.label}
                </p>
              )}
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const isActive = activeSection === item.id;

                  return (
                    <Button
                      key={item.id}
                      variant="ghost"
                      className={cn(
                        "w-full justify-start gap-2.5 h-8 text-sm font-normal transition-all",
                        isActive &&
                          "bg-primary/10 text-primary font-medium phoenix-glow",
                        collapsed && !isMobile && "justify-center px-2"
                      )}
                      onClick={() => onSectionChange(item.id)}
                    >
                      <Icon
                        className={cn(
                          "h-4 w-4 shrink-0",
                          isActive
                            ? "text-primary"
                            : "text-sidebar-foreground/50"
                        )}
                      />
                      {(!collapsed || isMobile) && (
                        <span className="truncate">{item.label}</span>
                      )}
                    </Button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>
      </ScrollArea>

      {/* Footer */}
      <Separator className="opacity-50" />
      {!collapsed && (
        <div className="px-4 py-3">
          <div className="flex items-center gap-2 text-[10px] text-sidebar-foreground/40">
            <Activity className="h-3 w-3" />
            <span>All systems operational</span>
          </div>
        </div>
      )}
    </div>
  );

  if (isMobile) {
    return <aside className="h-full w-full border-r border-sidebar-border">{sidebarContent}</aside>;
  }

  return (
    <aside
      className={cn(
        "flex flex-col h-screen border-r border-sidebar-border transition-all duration-300",
        collapsed ? "w-[68px]" : "w-64"
      )}
    >
      {sidebarContent}
    </aside>
  );
}
