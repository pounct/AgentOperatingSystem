"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import {
  Play,
  Pause,
  SkipForward,
  SkipBack,
  RotateCcw,
  FastForward,
  Rewind,
  CheckCircle2,
  XCircle,
  ArrowRight,
  Clock,
  AlertTriangle,
  Zap,
  Eye,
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

interface TraceReplayProps {
  onReplayComplete?: () => void;
}

// Demo scenario data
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
};

export function TraceReplay({ onReplayComplete }: TraceReplayProps) {
  const [selectedScenario, setSelectedScenario] = useState<string>('cascade');
  const [steps, setSteps] = useState<ReplayStep[]>(DEMO_SCENARIOS['cascade']);
  const [currentStepIndex, setCurrentStepIndex] = useState<number>(-1);
  const [isPlaying, setIsPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [breakpoints, setBreakpoints] = useState<Set<string>>(new Set());
  const [elapsedTime, setElapsedTime] = useState(0);
  
  const intervalRef = useRef<NodeJS.Timeout | null>(null);
  const startTimeRef = useRef<number>(0);

  // Get current step
  const currentStep = currentStepIndex >= 0 && currentStepIndex < steps.length 
    ? steps[currentStepIndex] 
    : null;

  // Calculate progress
  const progress = steps.length > 0 ? ((currentStepIndex + 1) / steps.length) * 100 : 0;

  // Get step icon
  const getStepIcon = (type: ReplayStep['type']) => {
    switch (type) {
      case 'policy_check': return <Eye className="h-4 w-4 text-blue-400" />;
      case 'circuit_breaker': return <Zap className="h-4 w-4 text-purple-400" />;
      case 'execution': return <Play className="h-4 w-4 text-cyan-400" />;
      case 'retry': return <RotateCcw className="h-4 w-4 text-orange-400" />;
      case 'fallback': return <ArrowRight className="h-4 w-4 text-yellow-400" />;
      case 'success': return <CheckCircle2 className="h-4 w-4 text-green-400" />;
      case 'failure': return <XCircle className="h-4 w-4 text-red-400" />;
      case 'trace': return <Clock className="h-4 w-4 text-gray-400" />;
      default: return null;
    }
  };

  // Get step color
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

  // Play/Pause
  const togglePlay = useCallback(() => {
    if (isPlaying) {
      setIsPlaying(false);
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
      }
    } else {
      if (currentStepIndex >= steps.length - 1) {
        // Restart if at end
        setCurrentStepIndex(0);
        setElapsedTime(0);
        startTimeRef.current = Date.now();
      }
      setIsPlaying(true);
      startTimeRef.current = Date.now() - (elapsedTime / speed);
    }
  }, [isPlaying, currentStepIndex, steps.length, speed, elapsedTime]);

  // Step forward
  const stepForward = useCallback(() => {
    if (currentStepIndex < steps.length - 1) {
      const nextIndex = currentStepIndex + 1;
      setCurrentStepIndex(nextIndex);
      
      // Check for breakpoint
      if (breakpoints.has(steps[nextIndex].id)) {
        setIsPlaying(false);
      }
    } else {
      setIsPlaying(false);
      onReplayComplete?.();
    }
  }, [currentStepIndex, steps, breakpoints, onReplayComplete]);

  // Step backward
  const stepBackward = useCallback(() => {
    if (currentStepIndex > 0) {
      setCurrentStepIndex(currentStepIndex - 1);
    }
  }, [currentStepIndex]);

  // Reset
  const reset = useCallback(() => {
    setCurrentStepIndex(-1);
    setIsPlaying(false);
    setElapsedTime(0);
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
    }
  }, []);

  // Skip to step
  const skipToStep = useCallback((index: number) => {
    setCurrentStepIndex(index);
    setIsPlaying(false);
  }, []);

  // Toggle breakpoint
  const toggleBreakpoint = useCallback((stepId: string) => {
    setBreakpoints(prev => {
      const newSet = new Set(prev);
      if (newSet.has(stepId)) {
        newSet.delete(stepId);
      } else {
        newSet.add(stepId);
      }
      return newSet;
    });
  }, []);

  // Change scenario
  const changeScenario = useCallback((scenario: string) => {
    setSelectedScenario(scenario);
    setSteps(DEMO_SCENARIOS[scenario] || []);
    reset();
  }, [reset]);

  // Play effect
  useEffect(() => {
    if (isPlaying) {
      const baseDelay = 800 / speed;
      const delay = Math.max(100, baseDelay);

      intervalRef.current = setInterval(() => {
        setElapsedTime(Date.now() - startTimeRef.current);
        stepForward();
      }, delay);

      return () => {
        if (intervalRef.current) {
          clearInterval(intervalRef.current);
        }
      };
    }
  }, [isPlaying, speed, stepForward]);

  // Format time
  const formatTime = (ms: number) => {
    if (ms < 1000) return `${ms}ms`;
    return `${(ms / 1000).toFixed(1)}s`;
  };

  return (
    <div className="space-y-4">
      {/* Controls Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-2">
          <Badge variant="outline" className="text-sm">
            {steps.length} steps
          </Badge>
          <Badge variant="outline" className="text-sm">
            {formatTime(steps[steps.length - 1]?.timestamp || 0)} total
          </Badge>
        </div>

        {/* Speed Control */}
        <div className="flex items-center gap-1">
          <span className="text-xs text-muted-foreground mr-2">Speed:</span>
          {[0.5, 1, 2, 4].map((s) => (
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
      </div>

      {/* Scenario Selector */}
      <div className="flex flex-wrap gap-2">
        {Object.keys(DEMO_SCENARIOS).map((scenario) => (
          <Button
            key={scenario}
            size="sm"
            variant={selectedScenario === scenario ? 'default' : 'outline'}
            onClick={() => changeScenario(scenario)}
            className="capitalize"
          >
            {scenario.replace(/([A-Z])/g, ' $1').trim()}
          </Button>
        ))}
      </div>

      {/* Progress Bar */}
      <div className="space-y-2">
        <div className="flex justify-between text-sm">
          <span className="text-muted-foreground">
            Step {currentStepIndex + 1} of {steps.length}
          </span>
          <span className="text-muted-foreground">
            Elapsed: {formatTime(elapsedTime * speed)}
          </span>
        </div>
        <Progress value={progress} className="h-2" />
      </div>

      {/* Playback Controls */}
      <div className="flex items-center justify-center gap-2">
        <Button size="icon" variant="outline" onClick={reset} title="Reset">
          <RotateCcw className="h-4 w-4" />
        </Button>
        <Button size="icon" variant="outline" onClick={stepBackward} title="Step Back">
          <SkipBack className="h-4 w-4" />
        </Button>
        <Button 
          size="lg" 
          onClick={togglePlay} 
          className="w-16 h-16 rounded-full"
          title={isPlaying ? 'Pause' : 'Play'}
        >
          {isPlaying ? (
            <Pause className="h-6 w-6" />
          ) : (
            <Play className="h-6 w-6 ml-1" />
          )}
        </Button>
        <Button size="icon" variant="outline" onClick={stepForward} title="Step Forward">
          <SkipForward className="h-4 w-4" />
        </Button>
        <Button 
          size="icon" 
          variant="outline" 
          onClick={() => setCurrentStepIndex(steps.length - 1)}
          title="Skip to End"
        >
          <FastForward className="h-4 w-4" />
        </Button>
      </div>

      {/* Current Step Detail */}
      {currentStep && (
        <Card className={`border-2 ${getStepColor(currentStep.type)}`}>
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                {getStepIcon(currentStep.type)}
                <CardTitle className="text-lg">{currentStep.action}</CardTitle>
              </div>
              {currentStep.provider && (
                <Badge variant="secondary">{currentStep.provider}</Badge>
              )}
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-sm">{currentStep.message}</p>
            
            {/* Additional Details */}
            <div className="grid grid-cols-2 gap-4 text-sm">
              <div>
                <span className="text-muted-foreground">Duration:</span>
                <span className="ml-2 font-medium">{formatTime(currentStep.duration)}</span>
              </div>
              <div>
                <span className="text-muted-foreground">Timestamp:</span>
                <span className="ml-2 font-medium">{formatTime(currentStep.timestamp)}</span>
              </div>
              
              {currentStep.circuitState && (
                <div>
                  <span className="text-muted-foreground">Circuit State:</span>
                  <Badge 
                    variant={
                      currentStep.circuitState === 'closed' ? 'default' :
                      currentStep.circuitState === 'half_open' ? 'secondary' : 'destructive'
                    }
                    className="ml-2"
                  >
                    {currentStep.circuitState.toUpperCase()}
                  </Badge>
                </div>
              )}
              
              {currentStep.healthChange && (
                <div>
                  <span className="text-muted-foreground">Health:</span>
                  <span className="ml-2">
                    {(currentStep.healthChange.before * 100).toFixed(0)}% → 
                    <span className={`ml-1 font-medium ${
                      currentStep.healthChange.after > currentStep.healthChange.before 
                        ? 'text-green-500' 
                        : 'text-red-500'
                    }`}>
                      {(currentStep.healthChange.after * 100).toFixed(0)}%
                    </span>
                  </span>
                </div>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Timeline */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm">Timeline</CardTitle>
          <CardDescription>Click to set breakpoints (red dots)</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="space-y-1 max-h-64 overflow-y-auto">
            {steps.map((step, index) => {
              const isCurrent = index === currentStepIndex;
              const isPast = index < currentStepIndex;
              const hasBreakpoint = breakpoints.has(step.id);

              return (
                <div
                  key={step.id}
                  className={`flex items-center gap-3 p-2 rounded-lg cursor-pointer transition-all ${
                    isCurrent 
                      ? `border ${getStepColor(step.type)} ring-2 ring-primary/50` 
                      : isPast 
                        ? 'bg-muted/30' 
                        : 'hover:bg-muted/50'
                  }`}
                  onClick={() => skipToStep(index)}
                >
                  {/* Breakpoint indicator */}
                  <div 
                    className={`w-2 h-2 rounded-full cursor-pointer ${
                      hasBreakpoint ? 'bg-red-500' : 'bg-transparent border border-muted-foreground/30'
                    }`}
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleBreakpoint(step.id);
                    }}
                  />
                  
                  {/* Step icon */}
                  {getStepIcon(step.type)}
                  
                  {/* Step info */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-sm truncate">{step.action}</span>
                      {step.provider && (
                        <Badge variant="outline" className="text-xs">{step.provider}</Badge>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground truncate">{step.message}</p>
                  </div>
                  
                  {/* Timestamp */}
                  <span className="text-xs text-muted-foreground shrink-0">
                    {formatTime(step.timestamp)}
                  </span>
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>

      {/* Legend */}
      <div className="flex flex-wrap gap-4 text-xs text-muted-foreground">
        <div className="flex items-center gap-1">
          <Eye className="h-3 w-3 text-blue-400" />
          <span>Policy Check</span>
        </div>
        <div className="flex items-center gap-1">
          <Zap className="h-3 w-3 text-purple-400" />
          <span>Circuit Breaker</span>
        </div>
        <div className="flex items-center gap-1">
          <Play className="h-3 w-3 text-cyan-400" />
          <span>Execution</span>
        </div>
        <div className="flex items-center gap-1">
          <RotateCcw className="h-3 w-3 text-orange-400" />
          <span>Retry</span>
        </div>
        <div className="flex items-center gap-1">
          <ArrowRight className="h-3 w-3 text-yellow-400" />
          <span>Fallback</span>
        </div>
        <div className="flex items-center gap-1">
          <CheckCircle2 className="h-3 w-3 text-green-400" />
          <span>Success</span>
        </div>
        <div className="flex items-center gap-1">
          <XCircle className="h-3 w-3 text-red-400" />
          <span>Failure</span>
        </div>
      </div>
    </div>
  );
}
