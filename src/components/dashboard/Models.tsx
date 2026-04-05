"use client";

import { useState, useMemo } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { usePhoenixApi } from "@/hooks/usePhoenixApi";
import { MODEL_PRICING } from "@/lib/phoenix-api";
import type { ModelInfo } from "@/lib/phoenix-api";
import { Search, Cpu, DollarSign, Zap, Filter, Server, Brain, Code2, Eye, Gauge, RefreshCw } from "lucide-react";
import { motion } from "framer-motion";
import { cn } from "@/lib/utils";

const container = {
  hidden: { opacity: 0 },
  show: { opacity: 1, transition: { staggerChildren: 0.04 } },
};

const item = {
  hidden: { opacity: 0, scale: 0.97 },
  show: { opacity: 1, scale: 1 },
};

const specialtyConfig: Record<string, { icon: typeof Brain; color: string; bg: string; border: string; label: string }> = {
  reasoning: { icon: Brain, color: "text-sky-600 dark:text-sky-400", bg: "bg-sky-500/10", border: "border-sky-500/30", label: "Reasoning" },
  code: { icon: Code2, color: "text-emerald-600 dark:text-emerald-400", bg: "bg-emerald-500/10", border: "border-emerald-500/30", label: "Code" },
  vision: { icon: Eye, color: "text-violet-600 dark:text-violet-400", bg: "bg-violet-500/10", border: "border-violet-500/30", label: "Vision" },
  fast: { icon: Gauge, color: "text-amber-600 dark:text-amber-400", bg: "bg-amber-500/10", border: "border-amber-500/30", label: "Fast" },
  balanced: { icon: Zap, color: "text-orange-600 dark:text-orange-400", bg: "bg-orange-500/10", border: "border-orange-500/30", label: "Balanced" },
};

export function Models() {
  const { models, providers, loading, fetchModels } = usePhoenixApi();
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedProvider, setSelectedProvider] = useState<string>("all");
  const [selectedSpecialty, setSelectedSpecialty] = useState<string>("all");
  const [sortBy, setSortBy] = useState<string>("name");
  const [refreshing, setRefreshing] = useState(false);

  // Get model_info from gateway or fallback to MODEL_PRICING
  const modelInfoMap = useMemo(() => {
    const info: Record<string, ModelInfo> = {};

    // Priority 1: model_info from gateway
    if (models?.model_info) {
      Object.entries(models.model_info).forEach(([id, m]) => {
        info[id] = m;
      });
    }

    // Priority 2: Fill gaps from MODEL_PRICING
    if (models?.models) {
      Object.values(models.models).forEach((modelList) => {
        if (Array.isArray(modelList)) {
          modelList.forEach((name) => {
            if (!info[name]) {
              const pricing = MODEL_PRICING[name];
              if (pricing) {
                info[name] = {
                  name,
                  family: "unknown",
                  size: "unknown",
                  capabilities: pricing.capabilities,
                  specialty: pricing.specialty || "balanced",
                  pricing: { input: pricing.input, output: pricing.output },
                };
              }
            }
          });
        }
      });
    }

    return info;
  }, [models]);

  const providerList = useMemo(() => {
    if (!models?.models) return [];
    return Object.keys(models.models);
  }, [models]);

  const allCapabilities = useMemo(() => {
    const caps = new Set<string>();
    Object.values(modelInfoMap).forEach((m) => {
      m.capabilities?.forEach((cap) => caps.add(cap));
    });
    return Array.from(caps);
  }, [modelInfoMap]);

  const allSpecialties = useMemo(() => {
    const specs = new Set<string>();
    Object.values(modelInfoMap).forEach((m) => {
      if (m.specialty) specs.add(m.specialty);
    });
    return Array.from(specs);
  }, [modelInfoMap]);

  const filteredModels = useMemo(() => {
    if (!models?.models || Object.keys(models.models).length === 0) return [];

    const result: Array<{
      name: string;
      provider: string;
      info: ModelInfo;
      isFree: boolean;
    }> = [];

    Object.entries(models.models).forEach(([provider, modelList]) => {
      if (selectedProvider !== "all" && provider !== selectedProvider) return;
      if (Array.isArray(modelList)) {
        modelList.forEach((modelName) => {
          if (searchQuery && !modelName.toLowerCase().includes(searchQuery.toLowerCase())) return;

          const info = modelInfoMap[modelName] || {
            name: modelName,
            family: "unknown",
            size: "unknown",
            capabilities: ["chat"],
            specialty: "balanced",
            pricing: { input: 0, output: 0 },
          };

          if (selectedSpecialty !== "all" && info.specialty !== selectedSpecialty) return;

          const isFree = info.pricing?.input === 0 && info.pricing?.output === 0;

          result.push({ name: modelName, provider, info, isFree });
        });
      }
    });

    result.sort((a, b) => {
      switch (sortBy) {
        case "name": return a.name.localeCompare(b.name);
        case "size": {
          const parseSize = (s: string) => {
            const num = parseFloat(s);
            const unit = s.toLowerCase();
            if (unit.includes("b")) return num * 1000;
            if (unit.includes("m")) return num;
            return num;
          };
          return parseSize(a.info.size) - parseSize(b.info.size);
        }
        case "price": return (a.info.pricing?.input || 0) - (b.info.pricing?.input || 0);
        case "specialty": return (a.info.specialty || "").localeCompare(b.info.specialty || "");
        case "capabilities": return (b.info.capabilities?.length || 0) - (a.info.capabilities?.length || 0);
        default: return 0;
      }
    });

    return result;
  }, [models, modelInfoMap, searchQuery, selectedProvider, selectedSpecialty, sortBy]);

  const getCapabilityVariant = (cap: string) => {
    const map: Record<string, string> = {
      chat: "bg-primary/10 text-primary border-primary/20",
      code: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20",
      vision: "bg-violet-500/10 text-violet-600 dark:text-violet-400 border-violet-500/20",
      "function-calling": "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20",
      reasoning: "bg-sky-500/10 text-sky-600 dark:text-sky-400 border-sky-500/20",
      multilingual: "bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20",
      fast: "bg-orange-500/10 text-orange-600 dark:text-orange-400 border-orange-500/20",
      json: "bg-teal-500/10 text-teal-600 dark:text-teal-400 border-teal-500/20",
      tools: "bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border-indigo-500/20",
    };
    return map[cap] || "bg-muted text-muted-foreground border-border";
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    await fetchModels();
    setTimeout(() => setRefreshing(false), 1000);
  };

  const totalModels = models?.total || filteredModels.length;
  const freeCount = filteredModels.filter((m) => m.isFree).length;

  return (
    <motion.div variants={container} initial="hidden" animate="show" className="space-y-6">
      <motion.div variants={item}>
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
          <div>
            <h2 className="text-2xl font-bold tracking-tight">Models</h2>
            <p className="text-muted-foreground text-sm">Available LLM models across all providers</p>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={handleRefresh}
            disabled={refreshing}
            className="gap-1.5"
          >
            <RefreshCw className={cn("h-3.5 w-3.5", refreshing && "animate-spin")} />
            Refresh
          </Button>
        </div>
      </motion.div>

      {/* Search and Filters */}
      <motion.div variants={item}>
        <Card>
          <CardContent className="pt-5">
            <div className="flex flex-col sm:flex-row gap-3">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  placeholder="Search models..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-9 h-9"
                />
              </div>
              <Select value={selectedProvider} onValueChange={setSelectedProvider}>
                <SelectTrigger className="w-full sm:w-44 h-9">
                  <Filter className="h-3.5 w-3.5 mr-1.5 text-muted-foreground" />
                  <SelectValue placeholder="Provider" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Providers</SelectItem>
                  {providerList.map((provider) => (
                    <SelectItem key={provider} value={provider}>{provider}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={selectedSpecialty} onValueChange={setSelectedSpecialty}>
                <SelectTrigger className="w-full sm:w-40 h-9">
                  <Zap className="h-3.5 w-3.5 mr-1.5 text-muted-foreground" />
                  <SelectValue placeholder="Specialty" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Specialties</SelectItem>
                  {allSpecialties.map((spec) => {
                    const config = specialtyConfig[spec];
                    return (
                      <SelectItem key={spec} value={spec}>
                        {config?.label || spec}
                      </SelectItem>
                    );
                  })}
                </SelectContent>
              </Select>
              <Select value={sortBy} onValueChange={setSortBy}>
                <SelectTrigger className="w-full sm:w-36 h-9">
                  <SelectValue placeholder="Sort by" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="name">Name</SelectItem>
                  <SelectItem value="size">Size</SelectItem>
                  <SelectItem value="specialty">Specialty</SelectItem>
                  <SelectItem value="capabilities">Capabilities</SelectItem>
                  <SelectItem value="price">Price</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </CardContent>
        </Card>
      </motion.div>

      {/* Quick Stats */}
      <motion.div variants={item} className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          { icon: Cpu, label: "Models", value: totalModels.toString(), sub: `${freeCount} free` },
          { icon: DollarSign, label: "Min Cost/1K", value: "$0.00", sub: "Free tier active" },
          { icon: Zap, label: "Capabilities", value: allCapabilities.length.toString(), sub: `${allSpecialties.length} specialties` },
          { icon: Server, label: "Providers", value: providerList.length.toString(), sub: "circuit-protected" },
        ].map((stat) => (
          <Card key={stat.label} className="bg-card/50 hover:shadow-sm transition-shadow">
            <CardContent className="p-4">
              <div className="flex items-center gap-2.5">
                <div className="h-8 w-8 rounded-lg bg-primary/10 flex items-center justify-center">
                  <stat.icon className="h-4 w-4 text-primary" />
                </div>
                <div>
                  <p className="text-lg font-bold tracking-tight">{stat.value}</p>
                  <p className="text-[10px] text-muted-foreground uppercase tracking-wide">{stat.label}</p>
                  {stat.sub && <p className="text-[9px] text-muted-foreground/70">{stat.sub}</p>}
                </div>
              </div>
            </CardContent>
          </Card>
        ))}
      </motion.div>

      {/* Models Grid */}
      {loading.models ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <Card key={i} className="animate-pulse">
              <CardHeader className="pb-2">
                <div className="h-4 bg-muted rounded w-32" />
                <div className="h-3 bg-muted rounded w-20 mt-2" />
              </CardHeader>
              <CardContent>
                <div className="space-y-2">
                  <div className="h-3 bg-muted rounded w-full" />
                  <div className="h-3 bg-muted rounded w-3/4" />
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      ) : filteredModels.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center">
            <Cpu className="h-10 w-10 text-muted-foreground mx-auto mb-3 opacity-30" />
            <p className="text-base font-medium">No models found</p>
            <p className="text-sm text-muted-foreground mt-1">Try adjusting your search or filters</p>
            <Button variant="outline" size="sm" className="mt-4" onClick={handleRefresh}>
              <RefreshCw className="h-3.5 w-3.5 mr-1.5" />
              Refresh from Gateway
            </Button>
          </CardContent>
        </Card>
      ) : (
        <motion.div
          variants={container}
          className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4"
        >
          {filteredModels.map((model) => {
            const spec = specialtyConfig[model.info.specialty || "balanced"] || specialtyConfig.balanced;
            const SpecialtyIcon = spec.icon;

            return (
              <motion.div key={`${model.provider}-${model.name}`} variants={item}>
                <Card className="h-full hover:shadow-md hover:border-primary/20 transition-all duration-200">
                  <CardHeader className="pb-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <CardTitle className="text-sm font-semibold truncate">{model.info.name || model.name}</CardTitle>
                        <CardDescription className="text-xs mt-0.5 flex items-center gap-1.5">
                          <span>{model.provider}</span>
                          {model.info.size && model.info.size !== "unknown" && (
                            <span className="text-muted-foreground/60">· {model.info.size}</span>
                          )}
                        </CardDescription>
                      </div>
                      <div className="shrink-0 flex items-center gap-1">
                        {model.isFree && (
                          <Badge variant="outline" className="text-[9px] px-1.5 py-0 bg-emerald-500/10 text-emerald-600 border-emerald-500/30 font-semibold">
                            FREE
                          </Badge>
                        )}
                        <div className={cn("h-6 w-6 rounded-md flex items-center justify-center", spec.bg, spec.border, "border")}>
                          <SpecialtyIcon className={cn("h-3 w-3", spec.color)} />
                        </div>
                      </div>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    {/* Specialty badge */}
                    <div className={cn(
                      "inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-[10px] font-medium border",
                      spec.bg, spec.color, spec.border
                    )}>
                      <SpecialtyIcon className="h-3 w-3" />
                      {spec.label}
                    </div>

                    {/* Pricing */}
                    <div className="grid grid-cols-2 gap-2">
                      <div className="p-2 rounded-md bg-muted/50 border border-border/30">
                        <p className="text-[10px] text-muted-foreground">Input / 1K tok</p>
                        <p className={cn(
                          "text-xs font-semibold tabular-nums",
                          model.isFree && "text-emerald-600 dark:text-emerald-400"
                        )}>
                          {model.isFree ? "FREE" : `$${(model.info.pricing?.input || 0).toFixed(5)}`}
                        </p>
                      </div>
                      <div className="p-2 rounded-md bg-muted/50 border border-border/30">
                        <p className="text-[10px] text-muted-foreground">Output / 1K tok</p>
                        <p className={cn(
                          "text-xs font-semibold tabular-nums",
                          model.isFree && "text-emerald-600 dark:text-emerald-400"
                        )}>
                          {model.isFree ? "FREE" : `$${(model.info.pricing?.output || 0).toFixed(5)}`}
                        </p>
                      </div>
                    </div>

                    {/* Capabilities */}
                    <div className="flex flex-wrap gap-1">
                      {model.info.capabilities?.map((cap) => (
                        <span
                          key={cap}
                          className={cn(
                            "inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium border",
                            getCapabilityVariant(cap)
                          )}
                        >
                          {cap}
                        </span>
                      ))}
                    </div>
                  </CardContent>
                </Card>
              </motion.div>
            );
          })}
        </motion.div>
      )}
    </motion.div>
  );
}
