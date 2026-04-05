"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Play,
  Pause,
  SkipForward,
  SkipBack,
  RotateCcw,
  CheckCircle2,
  XCircle,
  ArrowRight,
  Clock,
  Zap,
  Eye,
  RotateCcw as RetryIcon,
  TrendingUp,
  TrendingDown,
  Minus,
  BarChart3,
  GitCompare,
  Sparkles,
  Loader2,
  ChevronDown,
  ChevronUp,
} from "lucide-react";

// Types
interface ReplayStep {
  id: string;
  type: 'policy_check' | 'circuit_breaker' | 'execution' | 'retry' | 'fallback' | 'trace' | 'success' | 'failure';
  provider?: string;
  action: string;
  message: string;
  duration: number;
  timestamp: number;
  details?: Record<string, unknown>;
  circuitState?: 'closed' | 'open' | 'half_open';
  healthChange?: { before: number; after: number };
}

interface ScenarioMetrics {
  totalDuration: number;
  failureCount: number;
  retryCount: number;
  fallbackCount: number;
  successRate: number;
  resilienceScore: number;
  providerUsage: Record<string, number>;
  avgHealthImpact: number;
}

interface ScenarioResult {
  id: string;
  name: string;
  steps: ReplayStep[];
  metrics: ScenarioMetrics;
  finalHealth: number;
  completed: boolean;
}

// Demo scenarios data
const DEMO_SCENARIOS: Record<string, ReplayStep[]> = {
  cascade: [
    { id: '1', type: 'policy_check', action: 'Policy Check', message: 'Checking budget and latency constraints', duration: 50, timestamp: 0, details: { budget: 1.0, maxLatency: 60000 } },
    { id: '2', type: 'circuit_breaker', provider: 'openai', action: 'Circuit Check', message: 'openai circuit is CLOSED', duration: 10, timestamp: 60, circuitState: 'closed' },
    { id: '3', type: 'execution', provider: 'openai', action: 'Try Execute', message: 'Executing on openai...', duration: 5000, timestamp: 70 },
    { id: '4', type: 'failure', provider: 'openai', action: 'Timeout', message: 'openai: TIMEOUT after 5000ms', duration: 0, timestamp: 5070, healthChange: { before: 1.0, after: 0.8 } },
    { id: '5', type: 'retry', provider: 'openai', action: 'Retry Decision', message: 'Strategy: RETRY_DIFFERENT_PROVIDER', duration: 100, timestamp: 5070 },
    { id: '6', type: 'circuit_breaker', provider: 'anthropic', action: 'Circuit Check', message: 'anthropic circuit is CLOSED', duration: 10, timestamp: 5170, circuitState: 'closed' },
    { id: '7', type: 'fallback', provider: 'anthropic', action: 'Fallback', message: 'Falling back to anthropic...', duration: 200, timestamp: 5180 },
    { id: '8', type: 'execution', provider: 'anthropic', action: 'Try Execute', message: 'Executing on anthropic...', duration: 3000, timestamp: 5380 },
    { id: '9', type: 'failure', provider: 'anthropic', action: 'Rate Limited', message: 'anthropic: RATE_LIMITED (429)', duration: 0, timestamp: 8380, healthChange: { before: 1.0, after: 0.6 } },
    { id: '10', type: 'retry', provider: 'anthropic', action: 'Retry Decision', message: 'Strategy: RETRY_DIFFERENT_PROVIDER', duration: 100, timestamp: 8380 },
    { id: '11', type: 'circuit_breaker', provider: 'ollama', action: 'Circuit Check', message: 'ollama circuit is CLOSED', duration: 10, timestamp: 8480, circuitState: 'closed' },
    { id: '12', type: 'fallback', provider: 'ollama', action: 'Fallback', message: 'Final fallback to ollama...', duration: 200, timestamp: 8490 },
    { id: '13', type: 'execution', provider: 'ollama', action: 'Try Execute', message: 'Executing on ollama...', duration: 1500, timestamp: 8690 },
    { id: '14', type: 'success', provider: 'ollama', action: 'Success', message: 'ollama: Response received!', duration: 0, timestamp: 10190, healthChange: { before: 1.0, after: 1.0 } },
    { id: '15', type: 'trace', action: 'Trace Complete', message: 'Total: 10190ms, 2 failures, 2 fallbacks, SUCCESS', duration: 0, timestamp: 10190 },
  ],
  singleTimeout: [
    { id: '1', type: 'policy_check', action: 'Policy Check', message: 'Checking constraints...', duration: 50, timestamp: 0 },
    { id: '2', type: 'circuit_breaker', provider: 'openai', action: 'Circuit Check', message: 'openai circuit is CLOSED', duration: 10, timestamp: 50, circuitState: 'closed' },
    { id: '3', type: 'execution', provider: 'openai', action: 'Try Execute', message: 'Executing on openai...', duration: 8000, timestamp: 60 },
    { id: '4', type: 'failure', provider: 'openai', action: 'Timeout', message: 'openai: TIMEOUT after 8000ms', duration: 0, timestamp: 8060, healthChange: { before: 1.0, after: 0.7 } },
    { id: '5', type: 'retry', provider: 'openai', action: 'Retry', message: 'Retry attempt 1/3 with backoff (1000ms)', duration: 1000, timestamp: 8060 },
    { id: '6', type: 'execution', provider: 'openai', action: 'Retry Execute', message: 'Retrying on openai...', duration: 2000, timestamp: 9060 },
    { id: '7', type: 'success', provider: 'openai', action: 'Success', message: 'openai: Response received!', duration: 0, timestamp: 11060, healthChange: { before: 0.7, after: 0.85 } },
    { id: '8', type: 'trace', action: 'Trace Complete', message: 'Total: 11060ms, 1 failure, 1 retry, SUCCESS', duration: 0, timestamp: 11060 },
  ],
  rateLimit: [
    { id: '1', type: 'policy_check', action: 'Policy Check', message: 'Checking constraints...', duration: 50, timestamp: 0 },
    { id: '2', type: 'circuit_breaker', provider: 'openai', action: 'Circuit Check', message: 'openai circuit is CLOSED', duration: 10, timestamp: 50, circuitState: 'closed' },
    { id: '3', type: 'execution', provider: 'openai', action: 'Try Execute', message: 'Executing on openai...', duration: 500, timestamp: 60 },
    { id: '4', type: 'failure', provider: 'openai', action: 'Rate Limited', message: 'openai: RATE_LIMITED (429 Too Many Requests)', duration: 0, timestamp: 560, healthChange: { before: 1.0, after: 0.5 } },
    { id: '5', type: 'retry', provider: 'openai', action: 'Strategy', message: 'Rate limit → Switch provider', duration: 50, timestamp: 560 },
    { id: '6', type: 'fallback', provider: 'anthropic', action: 'Fallback', message: 'Switching to anthropic...', duration: 100, timestamp: 610 },
    { id: '7', type: 'execution', provider: 'anthropic', action: 'Try Execute', message: 'Executing on anthropic...', duration: 1200, timestamp: 710 },
    { id: '8', type: 'success', provider: 'anthropic', action: 'Success', message: 'anthropic: Response received!', duration: 0, timestamp: 1910, healthChange: { before: 1.0, after: 1.0 } },
    { id: '9', type: 'trace', action: 'Trace Complete', message: 'Total: 1910ms, 1 failure, 1 fallback, SUCCESS', duration: 0, timestamp: 1910 },
  ],
  fullOutage: [
    { id: '1', type: 'policy_check', action: 'Policy Check', message: 'Checking constraints...', duration: 50, timestamp: 0 },
    { id: '2', type: 'circuit_breaker', provider: 'openai', action: 'Circuit Check', message: 'openai circuit is OPEN', duration: 10, timestamp: 50, circuitState: 'open' },
    { id: '3', type: 'retry', action: 'Circuit Open', message: 'openai is CIRCUIT_OPEN → Skip to fallback', duration: 10, timestamp: 60 },
    { id: '4', type: 'circuit_breaker', provider: 'anthropic', action: 'Circuit Check', message: 'anthropic circuit is OPEN', duration: 10, timestamp: 70, circuitState: 'open' },
    { id: '5', type: 'retry', action: 'Circuit Open', message: 'anthropic is CIRCUIT_OPEN → Skip to fallback', duration: 10, timestamp: 80 },
    { id: '6', type: 'circuit_breaker', provider: 'ollama', action: 'Circuit Check', message: 'ollama circuit is HALF_OPEN', duration: 10, timestamp: 90, circuitState: 'half_open' },
    { id: '7', type: 'execution', provider: 'ollama', action: 'Try Execute', message: 'Executing on ollama (half-open)...', duration: 3000, timestamp: 100 },
    { id: '8', type: 'success', provider: 'ollama', action: 'Success', message: 'ollama: Response received! Circuit closing...', duration: 0, timestamp: 3100, healthChange: { before: 0.3, after: 0.6 } },
    { id: '9', type: 'trace', action: 'Trace Complete', message: 'Total: 3100ms, 2 circuits open, RECOVERED', duration: 0, timestamp: 3100 },
  ],
  instantSuccess: [
    { id: '1', type: 'policy_check', action: 'Policy Check', message: 'Checking constraints...', duration: 50, timestamp: 0 },
    { id: '2', type: 'circuit_breaker', provider: 'openai', action: 'Circuit Check', message: 'openai circuit is CLOSED', duration: 10, timestamp: 50, circuitState: 'closed' },
    { id: '3', type: 'execution', provider: 'openai', action: 'Try Execute', message: 'Executing on openai...', duration: 800, timestamp: 60 },
    { id: '4', type: 'success', provider: 'openai', action: 'Success', message: 'openai: Response received!', duration: 0, timestamp: 860, healthChange: { before: 1.0, after: 1.0 } },
    { id: '5', type: 'trace', action: 'Trace Complete', message: 'Total: 860ms, SUCCESS', duration: 0, timestamp: 860 },
  ],
  aggressiveRetry: [
    { id: '1', type: 'policy_check', action: 'Policy Check', message: 'Checking constraints...', duration: 50, timestamp: 0 },
    { id: '2', type: 'circuit_breaker', provider: 'openai', action: 'Circuit Check', message: 'openai circuit is CLOSED', duration: 10, timestamp: 50, circuitState: 'closed' },
    { id: '3', type: 'execution', provider: 'openai', action: 'Try Execute', message: 'Executing on openai...', duration: 2000, timestamp: 60 },
    { id: '4', type: 'failure', provider: 'openai', action: 'Timeout', message: 'openai: TIMEOUT', duration: 0, timestamp: 2060, healthChange: { before: 1.0, after: 0.9 } },
    { id: '5', type: 'retry', provider: 'openai', action: 'Retry 1', message: 'Retry attempt 1/3 (same provider)', duration: 500, timestamp: 2060 },
    { id: '6', type: 'execution', provider: 'openai', action: 'Retry Execute', message: 'Retrying on openai...', duration: 1500, timestamp: 2560 },
    { id: '7', type: 'failure', provider: 'openai', action: 'Timeout', message: 'openai: TIMEOUT', duration: 0, timestamp: 4060, healthChange: { before: 0.9, after: 0.75 } },
    { id: '8', type: 'retry', provider: 'openai', action: 'Retry 2', message: 'Retry attempt 2/3', duration: 750, timestamp: 4060 },
    { id: '9', type: 'execution', provider: 'openai', action: 'Retry Execute', message: 'Retrying on openai...', duration: 1000, timestamp: 4810 },
    { id: '10', type: 'success', provider: 'openai', action: 'Success', message: 'openai: Response received!', duration: 0, timestamp: 5810, healthChange: { before: 0.75, after: 0.85 } },
    { id: '11', type: 'trace', action: 'Trace Complete', message: 'Total: 5810ms, 2 failures, 2 retries, SUCCESS', duration: 0, timestamp: 5810 },
  ],
};

// Calculate metrics from steps
function calculateMetrics(steps: ReplayStep[]): ScenarioMetrics {
  const totalDuration = steps[steps.length - 1]?.timestamp || 0;
  const failureCount = steps.filter(s => s.type === 'failure').length;
  const retryCount = steps.filter(s => s.type === 'retry').length;
  const fallbackCount = steps.filter(s => s.type === 'fallback').length;
  const hasSuccess = steps.some(s => s.type === 'success');

  // Provider usage
  const providerUsage: Record<string, number> = {};
  steps.forEach(s => {
    if (s.provider) {
      providerUsage[s.provider] = (providerUsage[s.provider] || 0) + 1;
    }
  });

  // Health impact
  let totalHealthImpact = 0;
  let healthChanges = 0;
  steps.forEach(s => {
    if (s.healthChange) {
      totalHealthImpact += s.healthChange.after - s.healthChange.before;
      healthChanges++;
    }
  });
  const avgHealthImpact = healthChanges > 0 ? totalHealthImpact / healthChanges : 0;

  // Resilience score calculation
  const successRate = hasSuccess ? 100 : 0;
  const timePenalty = Math.max(0, (totalDuration / 10000) * 10); // 10 points per 10s
  const failurePenalty = failureCount * 8;
  const retryPenalty = retryCount * 3;
  const fallbackPenalty = fallbackCount * 5;
  const healthBonus = avgHealthImpact * 20;

  const resilienceScore = Math.max(0, Math.min(100,
    successRate - timePenalty - failurePenalty - retryPenalty - fallbackPenalty + healthBonus
  ));

  return {
    totalDuration,
    failureCount,
    retryCount,
    fallbackCount,
    successRate,
    resilienceScore: Math.round(resilienceScore),
    providerUsage,
    avgHealthImpact,
  };
}

// Scenario comparison column component
interface ScenarioColumnProps {
  scenario: ScenarioResult;
  currentStepIndex: number;
  isActive: boolean;
  onSkipToStep: (index: number) => void;
  compact?: boolean;
}

function ScenarioColumn({ scenario, currentStepIndex, isActive, onSkipToStep, compact = false }: ScenarioColumnProps) {
  const currentStep = currentStepIndex >= 0 && currentStepIndex < scenario.steps.length
    ? scenario.steps[currentStepIndex]
    : null;

  const getStepIcon = (type: ReplayStep['type']) => {
    switch (type) {
      case 'policy_check': return <Eye className="h-3 w-3 text-blue-400" />;
      case 'circuit_breaker': return <Zap className="h-3 w-3 text-purple-400" />;
      case 'execution': return <Play className="h-3 w-3 text-cyan-400" />;
      case 'retry': return <RetryIcon className="h-3 w-3 text-orange-400" />;
      case 'fallback': return <ArrowRight className="h-3 w-3 text-yellow-400" />;
      case 'success': return <CheckCircle2 className="h-3 w-3 text-green-400" />;
      case 'failure': return <XCircle className="h-3 w-3 text-red-400" />;
      case 'trace': return <Clock className="h-3 w-3 text-gray-400" />;
      default: return null;
    }
  };

  const getStepColor = (type: ReplayStep['type']) => {
    switch (type) {
      case 'success': return 'border-green-500/50 bg-green-500/10';
      case 'failure': return 'border-red-500/50 bg-red-500/10';
      case 'fallback': return 'border-yellow-500/50 bg-yellow-500/10';
      case 'retry': return 'border-orange-500/50 bg-orange-500/10';
      case 'circuit_breaker': return 'border-purple-500/50 bg-purple-500/10';
      case 'execution': return 'border-cyan-500/50 bg-cyan-500/10';
      default: return 'border-gray-500/50 bg-gray-500/10';
    }
  };

  const formatTime = (ms: number) => {
    if (ms < 1000) return `${ms}ms`;
    return `${(ms / 1000).toFixed(1)}s`;
  };

  const getScoreColor = (score: number) => {
    if (score >= 80) return 'text-green-500';
    if (score >= 60) return 'text-yellow-500';
    return 'text-red-500';
  };

  return (
    <div className={`h-full flex flex-col ${isActive ? 'ring-2 ring-primary/50 rounded-lg' : ''}`}>
      {/* Header */}
      <div className="p-3 border-b bg-muted/30">
        <div className="flex items-center justify-between mb-2">
          <h4 className="font-medium text-sm truncate">{scenario.name}</h4>
          <Badge variant="outline" className="text-xs">
            {scenario.steps.length} steps
          </Badge>
        </div>

        {/* Metrics */}
        <div className="grid grid-cols-2 gap-2 text-xs">
          <div>
            <span className="text-muted-foreground">Duration:</span>
            <span className="ml-1 font-medium">{formatTime(scenario.metrics.totalDuration)}</span>
          </div>
          <div>
            <span className="text-muted-foreground">Score:</span>
            <span className={`ml-1 font-bold ${getScoreColor(scenario.metrics.resilienceScore)}`}>
              {scenario.metrics.resilienceScore}%
            </span>
          </div>
        </div>

        {/* Progress bar */}
        <div className="mt-2">
          <Progress
            value={((currentStepIndex + 1) / scenario.steps.length) * 100}
            className="h-1"
          />
        </div>
      </div>

      {/* Current Step */}
      {currentStep && !compact && (
        <div className={`p-2 m-2 rounded border ${getStepColor(currentStep.type)}`}>
          <div className="flex items-center gap-2">
            {getStepIcon(currentStep.type)}
            <span className="font-medium text-xs">{currentStep.action}</span>
            {currentStep.provider && (
              <Badge variant="secondary" className="text-xs">{currentStep.provider}</Badge>
            )}
          </div>
          <p className="text-xs text-muted-foreground mt-1 truncate">{currentStep.message}</p>
        </div>
      )}

      {/* Timeline */}
      <div className="flex-1 overflow-y-auto p-2 space-y-1">
        {scenario.steps.map((step, index) => {
          const isCurrent = index === currentStepIndex;
          const isPast = index < currentStepIndex;

          return (
            <div
              key={step.id}
              className={`flex items-center gap-2 p-1.5 rounded text-xs cursor-pointer transition-all ${
                isCurrent ? `border ${getStepColor(step.type)} ring-1 ring-primary/30` :
                isPast ? 'bg-muted/30 opacity-70' : 'hover:bg-muted/50'
              }`}
              onClick={() => onSkipToStep(index)}
            >
              {getStepIcon(step.type)}
              <span className="truncate flex-1">{step.action}</span>
              {step.provider && (
                <Badge variant="outline" className="text-xs px-1">{step.provider}</Badge>
              )}
              <span className="text-muted-foreground text-xs">{formatTime(step.timestamp)}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// Metrics comparison component
interface MetricsComparisonProps {
  scenarios: ScenarioResult[];
}

function MetricsComparison({ scenarios }: MetricsComparisonProps) {
  if (scenarios.length < 2) return null;

  const bestScore = Math.max(...scenarios.map(s => s.metrics.resilienceScore));
  const bestDuration = Math.min(...scenarios.map(s => s.metrics.totalDuration));

  const getComparisonIcon = (value: number, best: number, higherIsBetter: boolean = true) => {
    if (value === best) {
      return <Trophy className="h-4 w-4 text-yellow-500" />;
    }
    const isBetter = higherIsBetter ? value > best : value < best;
    if (isBetter) {
      return <TrendingUp className="h-4 w-4 text-green-500" />;
    } else if (value === best) {
      return <Minus className="h-4 w-4 text-gray-500" />;
    }
    return <TrendingDown className="h-4 w-4 text-red-500" />;
  };

  const formatTime = (ms: number) => {
    if (ms < 1000) return `${ms}ms`;
    return `${(ms / 1000).toFixed(1)}s`;
  };

  const getScoreColor = (score: number) => {
    if (score >= 80) return 'text-green-500';
    if (score >= 60) return 'text-yellow-500';
    return 'text-red-500';
  };

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-lg flex items-center gap-2">
          <BarChart3 className="h-5 w-5 text-blue-500" />
          Metrics Comparison
        </CardTitle>
        <CardDescription>Side-by-side comparison of scenario performance</CardDescription>
      </CardHeader>
      <CardContent>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b">
                <th className="text-left p-2 font-medium">Metric</th>
                {scenarios.map(s => (
                  <th key={s.id} className="text-center p-2 font-medium">{s.name}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr className="border-b">
                <td className="p-2 font-medium">Resilience Score</td>
                {scenarios.map(s => (
                  <td key={s.id} className="text-center p-2">
                    <div className="flex items-center justify-center gap-1">
                      {s.metrics.resilienceScore === bestScore && (
                        <Trophy className="h-4 w-4 text-yellow-500" />
                      )}
                      <span className={`font-bold ${getScoreColor(s.metrics.resilienceScore)}`}>
                        {s.metrics.resilienceScore}%
                      </span>
                    </div>
                  </td>
                ))}
              </tr>
              <tr className="border-b">
                <td className="p-2 font-medium">Total Duration</td>
                {scenarios.map(s => (
                  <td key={s.id} className="text-center p-2">
                    <div className="flex items-center justify-center gap-1">
                      {s.metrics.totalDuration === bestDuration && (
                        <Trophy className="h-4 w-4 text-yellow-500" />
                      )}
                      <span>{formatTime(s.metrics.totalDuration)}</span>
                    </div>
                  </td>
                ))}
              </tr>
              <tr className="border-b">
                <td className="p-2 font-medium">Failures</td>
                {scenarios.map(s => (
                  <td key={s.id} className="text-center p-2">
                    <span className={s.metrics.failureCount > 0 ? 'text-red-500' : 'text-green-500'}>
                      {s.metrics.failureCount}
                    </span>
                  </td>
                ))}
              </tr>
              <tr className="border-b">
                <td className="p-2 font-medium">Retries</td>
                {scenarios.map(s => (
                  <td key={s.id} className="text-center p-2">
                    <span className={s.metrics.retryCount > 0 ? 'text-orange-500' : ''}>
                      {s.metrics.retryCount}
                    </span>
                  </td>
                ))}
              </tr>
              <tr className="border-b">
                <td className="p-2 font-medium">Fallbacks</td>
                {scenarios.map(s => (
                  <td key={s.id} className="text-center p-2">
                    <span className={s.metrics.fallbackCount > 0 ? 'text-yellow-500' : ''}>
                      {s.metrics.fallbackCount}
                    </span>
                  </td>
                ))}
              </tr>
              <tr>
                <td className="p-2 font-medium">Primary Provider</td>
                {scenarios.map(s => {
                  const providers = Object.entries(s.metrics.providerUsage);
                  const primary = providers.sort((a, b) => b[1] - a[1])[0];
                  return (
                    <td key={s.id} className="text-center p-2">
                      <Badge variant="outline">
                        {primary ? primary[0] : 'N/A'}
                      </Badge>
                    </td>
                  );
                })}
              </tr>
            </tbody>
          </table>
        </div>
      </CardContent>
    </Card>
  );
}

// Trophy icon component
function Trophy({ className }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6" />
      <path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18" />
      <path d="M4 22h16" />
      <path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22" />
      <path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22" />
      <path d="M18 2H6v7a6 6 0 0 0 12 0V2Z" />
    </svg>
  );
}

// Main component
export function ScenarioComparison() {
  const [selectedScenarios, setSelectedScenarios] = useState<string[]>(['cascade', 'rateLimit']);
  const [currentStepIndex, setCurrentStepIndex] = useState<number>(-1);
  const [isPlaying, setIsPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [showComparison, setShowComparison] = useState(true);

  const intervalRef = useRef<NodeJS.Timeout | null>(null);

  // Calculate scenario results from selection (derived state)
  const scenarioResults: ScenarioResult[] = selectedScenarios.map(id => {
    const steps = DEMO_SCENARIOS[id] || [];
    return {
      id,
      name: id.replace(/([A-Z])/g, ' $1').trim(),
      steps,
      metrics: calculateMetrics(steps),
      finalHealth: steps[steps.length - 1]?.healthChange?.after || 1.0,
      completed: false,
    };
  });

  // Playback control
  const maxSteps = Math.max(...scenarioResults.map(s => s.steps.length), 0);

  const togglePlay = useCallback(() => {
    if (isPlaying) {
      setIsPlaying(false);
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
      }
    } else {
      if (currentStepIndex >= maxSteps - 1) {
        setCurrentStepIndex(-1);
      }
      setIsPlaying(true);
    }
  }, [isPlaying, currentStepIndex, maxSteps]);

  const stepForward = useCallback(() => {
    if (currentStepIndex < maxSteps - 1) {
      setCurrentStepIndex(prev => prev + 1);
    } else {
      setIsPlaying(false);
    }
  }, [currentStepIndex, maxSteps]);

  const stepBackward = useCallback(() => {
    if (currentStepIndex > -1) {
      setCurrentStepIndex(prev => prev - 1);
    }
  }, [currentStepIndex]);

  const reset = useCallback(() => {
    setCurrentStepIndex(-1);
    setIsPlaying(false);
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
    }
  }, []);

  const skipToEnd = useCallback(() => {
    setCurrentStepIndex(maxSteps - 1);
    setIsPlaying(false);
  }, [maxSteps]);

  // Play effect
  useEffect(() => {
    if (isPlaying) {
      const delay = Math.max(100, 600 / speed);
      intervalRef.current = setInterval(stepForward, delay);
      return () => {
        if (intervalRef.current) {
          clearInterval(intervalRef.current);
        }
      };
    }
  }, [isPlaying, speed, stepForward]);

  // Toggle scenario selection
  const toggleScenario = (scenarioId: string) => {
    setSelectedScenarios(prev => {
      if (prev.includes(scenarioId)) {
        if (prev.length <= 2) return prev; // Minimum 2 scenarios
        return prev.filter(id => id !== scenarioId);
      } else {
        if (prev.length >= 3) return prev; // Maximum 3 scenarios
        return [...prev, scenarioId];
      }
    });
    reset();
  };

  const formatTime = (ms: number) => {
    if (ms < 1000) return `${ms}ms`;
    return `${(ms / 1000).toFixed(1)}s`;
  };

  return (
    <div className="space-y-4">
      {/* Scenario Selection */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-lg flex items-center gap-2">
            <GitCompare className="h-5 w-5 text-purple-500" />
            Scenario Selection
          </CardTitle>
          <CardDescription>
            Select 2-3 scenarios to compare (currently: {selectedScenarios.length})
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex flex-wrap gap-2">
            {Object.keys(DEMO_SCENARIOS).map(scenarioId => {
              const isSelected = selectedScenarios.includes(scenarioId);
              return (
                <Button
                  key={scenarioId}
                  size="sm"
                  variant={isSelected ? 'default' : 'outline'}
                  onClick={() => toggleScenario(scenarioId)}
                  className="capitalize"
                >
                  {scenarioId.replace(/([A-Z])/g, ' $1').trim()}
                  {isSelected && (
                    <Badge variant="secondary" className="ml-2 px-1">
                      {selectedScenarios.indexOf(scenarioId) + 1}
                    </Badge>
                  )}
                </Button>
              );
            })}
          </div>
        </CardContent>
      </Card>

      {/* Playback Controls */}
      <Card>
        <CardContent className="py-4">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-2">
              <Button size="icon" variant="outline" onClick={reset} title="Reset">
                <RotateCcw className="h-4 w-4" />
              </Button>
              <Button size="icon" variant="outline" onClick={stepBackward} title="Step Back">
                <SkipBack className="h-4 w-4" />
              </Button>
              <Button
                size="lg"
                onClick={togglePlay}
                className="w-12 h-12 rounded-full"
                title={isPlaying ? 'Pause' : 'Play'}
              >
                {isPlaying ? (
                  <Pause className="h-5 w-5" />
                ) : (
                  <Play className="h-5 w-5 ml-0.5" />
                )}
              </Button>
              <Button size="icon" variant="outline" onClick={stepForward} title="Step Forward">
                <SkipForward className="h-4 w-4" />
              </Button>
            </div>

            <div className="flex items-center gap-2">
              <span className="text-sm text-muted-foreground">Speed:</span>
              {[0.5, 1, 2, 4].map(s => (
                <Button
                  key={s}
                  size="sm"
                  variant={speed === s ? 'default' : 'outline'}
                  onClick={() => setSpeed(s)}
                  className="h-7 px-2 text-xs"
                >
                  {s}x
                </Button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <Badge variant="outline">
                Step {currentStepIndex + 1} / {maxSteps}
              </Badge>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setShowComparison(!showComparison)}
              >
                {showComparison ? 'Hide' : 'Show'} Comparison
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Side-by-Side Comparison */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {scenarioResults.map((scenario, index) => (
          <Card key={scenario.id} className="h-96 overflow-hidden">
            <ScenarioColumn
              scenario={scenario}
              currentStepIndex={currentStepIndex}
              isActive={true}
              onSkipToStep={setCurrentStepIndex}
              compact={scenarioResults.length === 3}
            />
          </Card>
        ))}

        {/* Empty slot for 3rd scenario */}
        {scenarioResults.length === 2 && (
          <Card className="h-96 flex items-center justify-center border-dashed">
            <div className="text-center text-muted-foreground">
              <Sparkles className="h-8 w-8 mx-auto mb-2 opacity-50" />
              <p className="text-sm">Add a 3rd scenario</p>
              <p className="text-xs">for comparison</p>
            </div>
          </Card>
        )}
      </div>

      {/* Metrics Comparison Table */}
      {showComparison && scenarioResults.length >= 2 && (
        <MetricsComparison scenarios={scenarioResults} />
      )}

      {/* Winner Announcement */}
      {currentStepIndex >= maxSteps - 1 && scenarioResults.length >= 2 && (
        <Card className="border-yellow-500/50 bg-yellow-500/5">
          <CardContent className="py-4">
            <div className="flex items-center justify-center gap-4">
              <Trophy className="h-8 w-8 text-yellow-500" />
              <div>
                <h4 className="font-bold text-lg">
                  Best Resilience Score: {
                    scenarioResults.reduce((best, s) =>
                      s.metrics.resilienceScore > best.metrics.resilienceScore ? s : best
                    ).name
                  }
                </h4>
                <p className="text-sm text-muted-foreground">
                  Score: {
                    Math.max(...scenarioResults.map(s => s.metrics.resilienceScore))
                  }% | Fastest: {
                    scenarioResults.reduce((fastest, s) =>
                      s.metrics.totalDuration < fastest.metrics.totalDuration ? s : fastest
                    ).name
                  } ({
                    formatTime(Math.min(...scenarioResults.map(s => s.metrics.totalDuration)))
                  })
                </p>
              </div>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
