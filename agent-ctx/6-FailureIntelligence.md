# Task 6 — FailureIntelligence Dashboard Component

## Summary
Created `/home/z/my-project/src/components/dashboard/FailureIntelligence/index.tsx` — a comprehensive, production-ready dashboard view for the Failure Intelligence Engine.

## What was built
A **1400-line** React component with the following features:

### Section 1: Overview Stats Grid (4 cards)
- **Total Failures** — count + resolved count subtitle
- **Active Patterns** — count with animated pulse on critical alerts
- **Strategy Adaptations** — disabled/total ratio with active/probing breakdown
- **Decision Audit Trail** — total decisions with oscillation lock badge

### Section 2: Strategy Effectiveness Tab (main analytics)
- Cards for each strategy showing:
  - Strategy name + status badge (ACTIVE/PROBE/DISABLED/COOLING DOWN)
  - Color-coded success rate progress bar (green ≥60%, amber ≥30%, rose <30%)
  - Success/failure counts, avg latency, P95 latency
  - Trend indicator (TrendingUp/TrendingDown/Minus based on numeric trend -1 to 1)
  - Disabled reason, cooldown remaining timer, probe progress
  - Expandable sparkline history (last 10 effectiveness data points)

### Section 3: Decision Trace Tab
- Chronological feed with:
  - Decision type icon (Ban, CheckCircle, Timer, ArrowUpDown, Shuffle, etc.)
  - Impact badge (low/medium/high), source badge (automatic/manual)
  - Pulse animation on high-impact decisions
  - Component name, truncated reason
  - Collapsible evidence JSON

### Section 4: Pattern Detection Tab
- Pattern cards with:
  - Type-specific color scheme (violet, rose, orange, amber, red)
  - Pattern type icon, confidence badge, confidence bar
  - Component badges, relative detection time
  - Active pulse indicator
  - Collapsible evidence

### Section 5: Structural Issues Tab
- **Topology Change Proposals** — type, description, affected components, reason, decision trace, review button
- **Structural Issues** — severity badge, affected components, suggestion block

### Section 6: Failure History Tab
- Table with: time, component, type badge, severity badge, root cause, strategy, outcome badge, latency

## Technical details
- **API integration**: Uses real API endpoint `GET /api/platform/intelligence?section=...` with correct section names (`stats`, `strategies`, `decisions`, `patterns`, `structural`, `topology`, `failures`)
- **Types**: Matches real backend types from `failureIntelligence.ts` (StrategyEffectiveness, DecisionTrace, FailurePattern, StructuralIssue, TopologyChange, FailureRecord)
- **Auto-refresh**: 8-second polling interval with `lastRefresh` timestamp display
- **Loading skeletons**: Custom skeleton for each section type
- **Error state**: Full-screen error with retry button, graceful partial loading via `Promise.allSettled`
- **Animations**: framer-motion fade-in on tab switch, staggered card entrance, pulse on critical alerts, animated progress bars and sparkline bars
- **Color scheme**: emerald (success/active), amber (warning/probe), rose (danger/disabled), slate (neutral), violet (patterns), orange (cooling/cascade)
- **Components used**: Card, Badge, Progress, Tabs, ScrollArea, Collapsible, Table, Button, Skeleton
- **Zero lint errors** verified via `bun run lint`
