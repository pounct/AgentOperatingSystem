import { NextResponse } from "next/server";

/**
 * UI Scheduler status endpoint.
 * Exposes scheduler metrics for observability.
 * Note: This endpoint returns mock metrics on server since the scheduler
 * runs client-side. Use the client-side hook for real metrics.
 */
export async function GET() {
  const mem = process.memoryUsage();
  const utilization = mem.heapUsed / mem.heapTotal;

  return NextResponse.json({
    // Server-side memory info
    memory: {
      rss: `${(mem.rss / 1024 / 1024).toFixed(2)} MB`,
      heapUsed: `${(mem.heapUsed / 1024 / 1024).toFixed(2)} MB`,
      heapTotal: `${(mem.heapTotal / 1024 / 1024).toFixed(2)} MB`,
      heapUtilization: Math.round(utilization * 100),
    },
    // Client-side scheduler metrics (will be populated by client)
    note: "Full scheduler metrics available via client-side useSchedulerMetrics() hook",
    timestamp: Date.now(),
  });
}
