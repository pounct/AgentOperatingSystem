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
import { usePhoenixApi } from "@/hooks/usePhoenixApi";
import { normalizeModels, normalizeProviders } from "@/lib/normalizers";
import { MODEL_PRICING } from "@/lib/phoenix-api";
import { Search, Cpu, DollarSign, Zap, Clock, Filter, Server } from "lucide-react";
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

export function Models() {
  const { models, providers, loading } = usePhoenixApi();
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedProvider, setSelectedProvider] = useState<string>("all");
  const [sortBy, setSortBy] = useState<string>("name");

  const modelsVM = useMemo(() => normalizeModels(models), [models]);
  const providersVM = useMemo(() => normalizeProviders(providers), [providers]);

  const allCapabilities = useMemo(() => {
    const caps = new Set<string>();
    Object.values(MODEL_PRICING).forEach((model) => {
      model.capabilities.forEach((cap) => caps.add(cap));
    });
    return Array.from(caps);
  }, []);

  const filteredModels = useMemo(() => {
    if (!modelsVM.models || Object.keys(modelsVM.models).length === 0) return [];

    const result: {
      name: string;
      provider: string;
      pricing: { input: number; output: number; capabilities: string[] };
    }[] = [];

    Object.entries(modelsVM.models).forEach(([provider, modelList]) => {
      if (selectedProvider !== "all" && provider !== selectedProvider) return;
      if (Array.isArray(modelList)) {
        modelList.forEach((modelName) => {
          if (searchQuery && !modelName.toLowerCase().includes(searchQuery.toLowerCase())) return;
          const pricing = MODEL_PRICING[modelName] || {
            input: 0.0001,
            output: 0.0001,
            capabilities: ["chat"],
          };
          result.push({ name: modelName, provider, pricing });
        });
      }
    });

    result.sort((a, b) => {
      switch (sortBy) {
        case "name": return a.name.localeCompare(b.name);
        case "input_price": return a.pricing.input - b.pricing.input;
        case "output_price": return a.pricing.output - b.pricing.output;
        case "provider": return a.provider.localeCompare(b.provider);
        default: return 0;
      }
    });

    return result;
  }, [modelsVM.models, searchQuery, selectedProvider, sortBy]);

  const getCapabilityVariant = (cap: string) => {
    const map: Record<string, string> = {
      chat: "bg-primary/10 text-primary border-primary/20",
      code: "bg-emerald-500/10 text-emerald-600 border-emerald-500/20",
      vision: "bg-violet-500/10 text-violet-600 border-violet-500/20",
      "function-calling": "bg-amber-500/10 text-amber-600 border-amber-500/20",
      reasoning: "bg-sky-500/10 text-sky-600 border-sky-500/20",
      multilingual: "bg-rose-500/10 text-rose-600 border-rose-500/20",
    };
    return map[cap] || "bg-muted text-muted-foreground border-border";
  };

  const providerList = modelsVM.providers || [];

  return (
    <motion.div variants={container} initial="hidden" animate="show" className="space-y-6">
      <motion.div variants={item}>
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
          <div>
            <h2 className="text-2xl font-bold tracking-tight">Models</h2>
            <p className="text-muted-foreground text-sm">Available LLM models across all providers</p>
          </div>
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
              <Select value={sortBy} onValueChange={setSortBy}>
                <SelectTrigger className="w-full sm:w-36 h-9">
                  <SelectValue placeholder="Sort by" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="name">Name</SelectItem>
                  <SelectItem value="provider">Provider</SelectItem>
                  <SelectItem value="input_price">Input Price</SelectItem>
                  <SelectItem value="output_price">Output Price</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </CardContent>
        </Card>
      </motion.div>

      {/* Quick Stats */}
      <motion.div variants={item} className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          { icon: Cpu, label: "Models", value: filteredModels.length.toString() },
          { icon: DollarSign, label: "Min Input/1K", value: filteredModels.length > 0 ? `$${Math.min(...filteredModels.map((m) => m.pricing.input)).toFixed(5)}` : "$0" },
          { icon: Zap, label: "Capabilities", value: allCapabilities.length.toString() },
          { icon: Server, label: "Active Providers", value: providersVM.availableCount.toString() },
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
          </CardContent>
        </Card>
      ) : (
        <motion.div
          variants={container}
          className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4"
        >
          {filteredModels.map((model) => (
            <motion.div key={`${model.provider}-${model.name}`} variants={item}>
              <Card className="h-full hover:shadow-md hover:border-primary/20 transition-all duration-200">
                <CardHeader className="pb-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <CardTitle className="text-sm font-semibold truncate">{model.name}</CardTitle>
                      <CardDescription className="text-xs mt-0.5">{model.provider}</CardDescription>
                    </div>
                    <div className="shrink-0">
                      <Badge variant="outline" className="text-[9px] px-1.5 py-0">
                        {model.provider.split(" ")[0]}
                      </Badge>
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="space-y-3">
                  {/* Pricing */}
                  <div className="grid grid-cols-2 gap-2">
                    <div className="p-2 rounded-md bg-muted/50 border border-border/30">
                      <p className="text-[10px] text-muted-foreground">Input / 1K tok</p>
                      <p className="text-xs font-semibold tabular-nums">${model.pricing.input.toFixed(5)}</p>
                    </div>
                    <div className="p-2 rounded-md bg-muted/50 border border-border/30">
                      <p className="text-[10px] text-muted-foreground">Output / 1K tok</p>
                      <p className="text-xs font-semibold tabular-nums">${model.pricing.output.toFixed(5)}</p>
                    </div>
                  </div>

                  {/* Capabilities */}
                  <div className="flex flex-wrap gap-1">
                    {model.pricing.capabilities.map((cap) => (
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
          ))}
        </motion.div>
      )}
    </motion.div>
  );
}
