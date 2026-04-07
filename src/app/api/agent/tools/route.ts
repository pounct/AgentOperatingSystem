/**
 * GET  /api/agent/tools       — List all registered tools
 * POST /api/agent/tools       — Register a custom tool
 * DELETE /api/agent/tools     — Unregister a custom tool
 * POST /api/agent/tools/execute — Execute a tool
 *
 * v6 Agent Runtime
 */

import { NextRequest, NextResponse } from "next/server";
import {
  getAllTools, getToolRegistryStats, getToolCallHistory,
  registerTool, unregisterTool, executeBuiltinTool, getTool,
} from "@/lib/agent";
import type { ToolDefinition } from "@/lib/agent";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const view = searchParams.get("view");

    if (view === "stats") {
      return NextResponse.json(getToolRegistryStats());
    }

    if (view === "history") {
      const limit = parseInt(searchParams.get("limit") || "50", 10);
      return NextResponse.json({
        calls: getToolCallHistory(limit),
        total: getToolCallHistory(limit).length,
      });
    }

    // Default: list all tools
    const tools = getAllTools();
    return NextResponse.json({
      tools: tools.map((t) => ({
        name: t.name,
        description: t.description,
        category: t.category,
        inputSchema: t.inputSchema,
        timeoutMs: t.timeoutMs,
        isBuiltIn: t.isBuiltIn,
      })),
      total: tools.length,
    });
  } catch (err) {
    return NextResponse.json(
      { error: { code: "INTERNAL_ERROR", message: "Failed to list tools" } },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();

    // Execute tool
    if (body.execute) {
      const toolName = body.tool_name;
      const input = body.input || {};

      if (!toolName) {
        return NextResponse.json(
          { error: { code: "BAD_REQUEST", message: "tool_name is required for execution" } },
          { status: 400 }
        );
      }

      const tool = getTool(toolName);
      if (!tool) {
        return NextResponse.json(
          { error: { code: "TOOL_NOT_FOUND", message: `Tool "${toolName}" not found` } },
          { status: 404 }
        );
      }

      const result = await executeBuiltinTool(toolName, input);
      return NextResponse.json({
        success: result.success,
        output: result.output,
        error: result.error,
        duration_ms: result.durationMs,
      });
    }

    // Register tool
    if (body.tool) {
      const toolDef: ToolDefinition = body.tool;
      if (!toolDef.name || !toolDef.description) {
        return NextResponse.json(
          { error: { code: "BAD_REQUEST", message: "Tool must have name and description" } },
          { status: 400 }
        );
      }
      registerTool(toolDef);
      return NextResponse.json({ status: "registered", tool: toolDef.name });
    }

    return NextResponse.json(
      { error: { code: "BAD_REQUEST", message: "Must provide 'execute' or 'tool'" } },
      { status: 400 }
    );
  } catch (err) {
    return NextResponse.json(
      { error: { code: "INTERNAL_ERROR", message: err instanceof Error ? err.message : "Internal error" } },
      { status: 500 }
    );
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const name = searchParams.get("name");

    if (!name) {
      return NextResponse.json(
        { error: { code: "BAD_REQUEST", message: "Tool name is required" } },
        { status: 400 }
      );
    }

    const removed = unregisterTool(name);
    if (!removed) {
      return NextResponse.json(
        { error: { code: "NOT_FOUND", message: `Tool "${name}" not found or is built-in` } },
        { status: 404 }
      );
    }

    return NextResponse.json({ status: "unregistered", tool: name });
  } catch (err) {
    return NextResponse.json(
      { error: { code: "INTERNAL_ERROR", message: "Failed to unregister tool" } },
      { status: 500 }
    );
  }
}
