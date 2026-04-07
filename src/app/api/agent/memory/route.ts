/**
 * GET    /api/agent/memory          — Get memory snapshot
 * POST   /api/agent/memory          — Add a memory entry
 * DELETE /api/agent/memory          — Clear memory
 * POST   /api/agent/memory/search   — Search memories
 * POST   /api/agent/memory/compress — Force context compression
 *
 * v6 Agent Runtime
 */

import { NextRequest, NextResponse } from "next/server";
import {
  getMemorySnapshot, getMemoryStats, addMemory, searchMemory,
  searchMemoryByTags, clearMemory, compressContext, needsCompression,
} from "@/lib/agent";
import type { MemoryType } from "@/lib/agent";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const view = searchParams.get("view");

    if (view === "stats") {
      return NextResponse.json(getMemoryStats());
    }

    // Default: memory snapshot
    const snapshot = getMemorySnapshot();
    return NextResponse.json({
      working: snapshot.working.map((m) => ({
        id: m.id,
        type: m.type,
        content: m.content.slice(0, 200),
        source: m.source,
        importance: m.importance,
        tags: m.tags,
        createdAt: m.createdAt,
      })),
      shortTerm: snapshot.shortTerm.map((m) => ({
        id: m.id,
        type: m.type,
        content: m.content.slice(0, 200),
        source: m.source,
        importance: m.importance,
        tags: m.tags,
        createdAt: m.createdAt,
      })),
      longTerm: snapshot.longTerm.map((m) => ({
        id: m.id,
        type: m.type,
        content: m.content.slice(0, 200),
        source: m.source,
        importance: m.importance,
        tags: m.tags,
        createdAt: m.createdAt,
      })),
      totalEntries: snapshot.totalEntries,
      contextTokens: snapshot.contextTokens,
      maxContextTokens: snapshot.maxContextTokens,
    });
  } catch (err) {
    return NextResponse.json(
      { error: { code: "INTERNAL_ERROR", message: "Failed to get memory" } },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();

    // Search memories
    if (body.search) {
      const results = searchMemory(
        body.query || "",
        body.type as MemoryType | undefined,
        body.limit
      );
      return NextResponse.json({
        results: results.map((m) => ({
          id: m.id,
          type: m.type,
          content: m.content.slice(0, 300),
          source: m.source,
          importance: m.importance,
          tags: m.tags,
          createdAt: m.createdAt,
        })),
        total: results.length,
      });
    }

    // Compress
    if (body.compress) {
      const result = compressContext();
      return NextResponse.json(result);
    }

    // Add memory (v7: async for persistence)
    if (body.content) {
      const entry = await addMemory(
        body.type as MemoryType || "short_term",
        body.content,
        body.source || "api",
        {
          importance: body.importance,
          tags: body.tags,
          ttl: body.ttl,
        }
      );
      return NextResponse.json({
        status: "added",
        id: entry.id,
        type: entry.type,
      });
    }

    return NextResponse.json(
      { error: { code: "BAD_REQUEST", message: "Must provide 'content', 'search', or 'compress'" } },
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
    const type = searchParams.get("type") as MemoryType | undefined;

    clearMemory(type);
    return NextResponse.json({ status: "cleared", type: type || "all" });
  } catch (err) {
    return NextResponse.json(
      { error: { code: "INTERNAL_ERROR", message: "Failed to clear memory" } },
      { status: 500 }
    );
  }
}
