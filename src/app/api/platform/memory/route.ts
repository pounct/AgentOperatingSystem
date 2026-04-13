import { NextResponse } from "next/server";

/**
 * Memory monitoring endpoint.
 * Provides process.memoryUsage() for UI Scheduler backpressure.
 */
export async function GET() {
  const mem = process.memoryUsage();
  const formatMB = (bytes: number) =>
    `${(bytes / 1024 / 1024).toFixed(2)} MB`;

  const utilization = mem.heapUsed / mem.heapTotal;

  return NextResponse.json({
    rss: formatMB(mem.rss),
    heapTotal: formatMB(mem.heapTotal),
    heapUsed: formatMB(mem.heapUsed),
    heapUtilization: Math.round(utilization * 100),
    external: formatMB(mem.external),
    arrayBuffers: formatMB(mem.arrayBuffers),
    timestamp: Date.now(),
  });
}
