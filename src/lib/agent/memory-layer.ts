import {
  MemoryEntry, MemoryType, MemorySnapshot,
  MemoryStoreAdapter, MemoryPersistenceConfig,
  DEFAULT_PERSISTENCE_CONFIG,
} from "./types";
import { db } from "@/lib/db";

// ============================================================
// Memory Layer — v7 Phoenix Agent OS (Persistent)
//
// Three-tier memory system with SQLite persistence:
//  - Working memory: Active step context (volatile, not persisted)
//  - Short-term memory: Current session context (sliding window)
//  - Long-term memory: Persistent facts across sessions + SQLite
//
// Hybrid mode (default):
//  - Read path: Always from in-memory (fast)
//  - Write path: In-memory AND persist to SQLite (fire-and-forget)
//  - Recovery: On startup, load long-term memories from SQLite
//
// Features:
//  - LRU-style eviction when limits reached
//  - Importance scoring for retention
//  - Context compression when approaching token limits
//  - Tag-based retrieval
//  - Graceful degradation: works without DB
// ============================================================

// ── Global State ─────────────────────────────────────────────

interface MemoryState {
  working: MemoryEntry[];
  shortTerm: MemoryEntry[];
  longTerm: MemoryEntry[];
  config: MemoryConfig;
  persistenceConfig: MemoryPersistenceConfig;
  compressionStats: {
    totalCompressions: number;
    totalTokensSaved: number;
    lastCompressedAt: number;
  };
  persistenceStats: {
    recovered: number;
    persistedCount: number;
    lastPersistedAt: number;
    errors: number;
  };
  recovered: boolean; // Whether recovery from SQLite has run
}

interface MemoryConfig {
  workingLimit: number;
  shortTermLimit: number;
  longTermLimit: number;
  maxContextTokens: number;
  compressionThreshold: number;
  tokenEstimationRatio: number;
}

const DEFAULT_CONFIG: MemoryConfig = {
  workingLimit: 10,
  shortTermLimit: 50,
  longTermLimit: 200,
  maxContextTokens: 8000,
  compressionThreshold: 0.8,
  tokenEstimationRatio: 4,
};

// ── Persistence State ───────────────────────────────────────

let _dbAvailable: boolean | null = null;

/** Check if Prisma/SQLite is available */
async function isDbAvailable(): Promise<boolean> {
  if (_dbAvailable !== null) return _dbAvailable;
  try {
    await db.agentMemory.count();
    _dbAvailable = true;
  } catch {
    _dbAvailable = false;
    console.warn("[MEMORY] SQLite not available — running in memory-only mode");
  }
  return _dbAvailable;
}

// ── SQLite Memory Store Adapter ──────────────────────────────

/** Convert a Prisma row to a MemoryEntry */
function rowToEntry(row: {
  id: string;
  type: string;
  content: string;
  source: string;
  importance: number;
  tags: string;
  accessCount: number;
  createdAt: Date;
  expiresAt: Date | null;
}): MemoryEntry {
  let parsedTags: string[] = [];
  try {
    parsedTags = JSON.parse(row.tags) as string[];
  } catch {
    parsedTags = [];
  }

  return {
    id: row.id,
    type: row.type as MemoryType,
    content: row.content,
    source: row.source,
    importance: row.importance,
    tags: parsedTags,
    createdAt: row.createdAt.getTime(),
    accessedAt: row.createdAt.getTime(),
    accessCount: row.accessCount,
    persisted: true,
    ttl: row.expiresAt
      ? row.expiresAt.getTime() - row.createdAt.getTime()
      : undefined,
  };
}

const SQLiteMemoryStore: MemoryStoreAdapter = {
  name: "sqlite",

  async save(entry: MemoryEntry): Promise<void> {
    const tags = JSON.stringify(entry.tags);
    const expiresAt = entry.ttl
      ? new Date(entry.createdAt + entry.ttl)
      : null;

    await db.agentMemory.upsert({
      where: { id: entry.id },
      update: {
        content: entry.content,
        importance: entry.importance,
        tags,
        accessCount: entry.accessCount,
        expiresAt,
      },
      create: {
        id: entry.id,
        type: entry.type,
        content: entry.content,
        source: entry.source,
        importance: entry.importance,
        tags,
        accessCount: entry.accessCount,
        expiresAt,
      },
    });
  },

  async load(id: string): Promise<MemoryEntry | null> {
    const row = await db.agentMemory.findUnique({ where: { id } });
    return row ? rowToEntry(row) : null;
  },

  async loadBySession(sessionId: string): Promise<MemoryEntry[]> {
    const rows = await db.agentMemory.findMany({
      where: { sessionId },
      orderBy: { createdAt: "desc" },
    });
    return rows.map(rowToEntry);
  },

  async loadByType(type: MemoryType, limit = 200): Promise<MemoryEntry[]> {
    const rows = await db.agentMemory.findMany({
      where: { type },
      orderBy: { importance: "desc" },
      take: limit,
    });
    return rows.map(rowToEntry);
  },

  async search(
    query: string,
    options?: { type?: MemoryType; tags?: string[]; limit?: number },
  ): Promise<MemoryEntry[]> {
    const limit = options?.limit ?? 20;
    const lower = query.toLowerCase();

    // Build where clause
    const where: Record<string, unknown> = {};
    if (options?.type) where.type = options.type;

    // Prisma doesn't have full-text search on SQLite, so fetch and filter
    const rows = await db.agentMemory.findMany({
      where: Object.keys(where).length > 0 ? where : undefined,
      orderBy: { importance: "desc" },
      take: limit * 3, // Over-fetch, then filter
    });

    const filtered = rows.filter((row) => {
      const matchesContent = row.content.toLowerCase().includes(lower);
      const matchesSource = row.source.toLowerCase().includes(lower);

      let matchesTags = false;
      if (options?.tags && options.tags.length > 0) {
        try {
          const rowTags = JSON.parse(row.tags) as string[];
          matchesTags = options.tags.some((t) =>
            rowTags.some((rt) => rt.toLowerCase().includes(t.toLowerCase())),
          );
        } catch {
          // ignore malformed tags
        }
      }

      return matchesContent || matchesSource || matchesTags;
    });

    return filtered.slice(0, limit).map(rowToEntry);
  },

  async delete(id: string): Promise<boolean> {
    try {
      await db.agentMemory.delete({ where: { id } });
      return true;
    } catch {
      return false;
    }
  },

  async deleteBySession(sessionId: string): Promise<number> {
    const result = await db.agentMemory.deleteMany({ where: { sessionId } });
    return result.count;
  },

  async update(entry: MemoryEntry): Promise<void> {
    const tags = JSON.stringify(entry.tags);
    const expiresAt = entry.ttl
      ? new Date(entry.createdAt + entry.ttl)
      : null;

    await db.agentMemory.update({
      where: { id: entry.id },
      data: {
        content: entry.content,
        importance: entry.importance,
        tags,
        accessCount: entry.accessCount,
        expiresAt,
      },
    });
  },

  async count(): Promise<number> {
    return db.agentMemory.count();
  },

  async flush(): Promise<void> {
    // No-op for SQLite — data is already persisted on write
  },
};

// ── State Initialization ─────────────────────────────────────

function getMemoryState(): MemoryState {
  if (!(globalThis as Record<string, unknown>).__phoenixMemory) {
    const state: MemoryState = {
      working: [],
      shortTerm: [],
      longTerm: [],
      config: { ...DEFAULT_CONFIG },
      persistenceConfig: { ...DEFAULT_PERSISTENCE_CONFIG },
      compressionStats: {
        totalCompressions: 0,
        totalTokensSaved: 0,
        lastCompressedAt: 0,
      },
      persistenceStats: {
        recovered: 0,
        persistedCount: 0,
        lastPersistedAt: 0,
        errors: 0,
      },
      recovered: false,
    };
    (globalThis as Record<string, unknown>).__phoenixMemory = state;

    // Kick off async recovery (fire-and-forget)
    void recoverFromPersistence();
  }
  return (globalThis as unknown as Record<string, MemoryState>).__phoenixMemory;
}

let _memoryCounter = 0;

function generateMemoryId(): string {
  _memoryCounter++;
  return `mem_${Date.now().toString(36)}_${_memoryCounter.toString(36)}`;
}

// ── Persistence Helpers ──────────────────────────────────────

/**
 * Recover long-term memories from SQLite into in-memory store.
 * Called once on first access. Fire-and-forget — errors are logged but don't block.
 */
async function recoverFromPersistence(): Promise<{ recovered: number }> {
  const state = getMemoryState();
  if (state.recovered) return { recovered: 0 };

  const dbOk = await isDbAvailable();
  if (!dbOk) {
    state.recovered = true;
    return { recovered: 0 };
  }

  try {
    const entries = await SQLiteMemoryStore.loadByType("long_term", state.config.longTermLimit);

    // Deduplicate: skip entries that already exist in-memory by id
    const existingIds = new Set(state.longTerm.map((m) => m.id));
    const newEntries = entries.filter((e) => !existingIds.has(e.id));

    for (const entry of newEntries) {
      state.longTerm.push(entry);
    }

    // Sort by importance desc
    state.longTerm.sort((a, b) => b.importance - a.importance);

    // Enforce limit
    while (state.longTerm.length > state.config.longTermLimit) {
      state.longTerm.pop();
    }

    state.persistenceStats.recovered = newEntries.length;
    state.recovered = true;

    if (newEntries.length > 0) {
      console.info(`[MEMORY] Recovered ${newEntries.length} long-term entries from SQLite`);
    }

    return { recovered: newEntries.length };
  } catch (err) {
    console.warn(`[MEMORY] Recovery failed: ${err instanceof Error ? err.message : "unknown error"}`);
    state.recovered = true; // Don't retry on every access
    state.persistenceStats.errors++;
    return { recovered: 0 };
  }
}

/**
 * Persist a single memory entry to SQLite (fire-and-forget).
 * Marks the entry as persisted on success.
 */
async function persistEntry(entry: MemoryEntry): Promise<void> {
  const dbOk = await isDbAvailable();
  if (!dbOk) return;

  try {
    await SQLiteMemoryStore.save(entry);
    entry.persisted = true;

    const state = getMemoryState();
    state.persistenceStats.persistedCount++;
    state.persistenceStats.lastPersistedAt = Date.now();
  } catch (err) {
    const state = getMemoryState();
    state.persistenceStats.errors++;
    console.warn(`[MEMORY] Failed to persist entry ${entry.id}: ${err instanceof Error ? err.message : "unknown error"}`);
  }
}

// ============================================================
// Public API — Memory Operations
// ============================================================

/**
 * Add a memory entry.
 * v7: Async to support auto-persistence to SQLite.
 */
export async function addMemory(
  type: MemoryType,
  content: string,
  source: string,
  options?: {
    importance?: number;
    tags?: string[];
    ttl?: number;
  },
): Promise<MemoryEntry> {
  const state = getMemoryState();
  const entry: MemoryEntry = {
    id: generateMemoryId(),
    type,
    content,
    source,
    importance: options?.importance ?? 0.5,
    tags: options?.tags ?? [],
    createdAt: Date.now(),
    accessedAt: Date.now(),
    accessCount: 1,
    ttl: options?.ttl,
    persisted: false,
  };

  // Add to appropriate store
  const store =
    type === "working"
      ? state.working
      : type === "short_term"
        ? state.shortTerm
        : state.longTerm;
  const limit =
    type === "working"
      ? state.config.workingLimit
      : type === "short_term"
        ? state.config.shortTermLimit
        : state.config.longTermLimit;

  store.push(entry);

  // Evict if over limit
  while (store.length > limit) {
    evictLeastImportant(store);
  }

  // v7: Auto-persist to SQLite (fire-and-forget)
  if (state.persistenceConfig.autoPersist && type !== "working") {
    persistEntry(entry).catch(() => {
      // Error already logged inside persistEntry
    });
  }

  return entry;
}

/** Get memory by ID */
export function getMemoryById(id: string): MemoryEntry | undefined {
  const state = getMemoryState();
  const entry = [
    ...state.working,
    ...state.shortTerm,
    ...state.longTerm,
  ].find((m) => m.id === id);
  if (entry) {
    entry.accessedAt = Date.now();
    entry.accessCount++;
  }
  return entry;
}

/** Search memories by content (simple substring match) */
export function searchMemory(
  query: string,
  type?: MemoryType,
  limit = 20,
): MemoryEntry[] {
  const state = getMemoryState();
  const lower = query.toLowerCase();

  let entries =
    type === "working"
      ? state.working
      : type === "short_term"
        ? state.shortTerm
        : type === "long_term"
          ? state.longTerm
          : [...state.working, ...state.shortTerm, ...state.longTerm];

  entries = entries.filter(
    (m) =>
      m.content.toLowerCase().includes(lower) ||
      m.tags.some((t) => t.toLowerCase().includes(lower)),
  );

  // Sort by importance then recency
  entries.sort(
    (a, b) => b.importance - a.importance || b.accessedAt - a.accessedAt,
  );

  return entries.slice(0, limit);
}

/** Search by tags */
export function searchMemoryByTags(
  tags: string[],
  type?: MemoryType,
  limit = 20,
): MemoryEntry[] {
  const state = getMemoryState();
  const tagSet = new Set(tags.map((t) => t.toLowerCase()));

  let entries =
    type === "working"
      ? state.working
      : type === "short_term"
        ? state.shortTerm
        : type === "long_term"
          ? state.longTerm
          : [...state.working, ...state.shortTerm, ...state.longTerm];

  entries = entries.filter((m) =>
    m.tags.some((t) => tagSet.has(t.toLowerCase())),
  );
  entries.sort((a, b) => b.importance - a.importance);

  return entries.slice(0, limit);
}

/** Get current memory snapshot */
export function getMemorySnapshot(): MemorySnapshot {
  const state = getMemoryState();
  const allEntries = [...state.working, ...state.shortTerm, ...state.longTerm];
  const totalChars = allEntries.reduce((sum, m) => sum + m.content.length, 0);
  const contextTokens = Math.round(totalChars / state.config.tokenEstimationRatio);

  return {
    shortTerm: [...state.shortTerm],
    longTerm: [...state.longTerm],
    working: [...state.working],
    totalEntries: allEntries.length,
    contextTokens,
    maxContextTokens: state.config.maxContextTokens,
  };
}

/** Clear all memories of a specific type */
export function clearMemory(type?: MemoryType): void {
  const state = getMemoryState();
  if (!type) {
    state.working = [];
    state.shortTerm = [];
    state.longTerm = [];
  } else if (type === "working") {
    state.working = [];
  } else if (type === "short_term") {
    state.shortTerm = [];
  } else {
    state.longTerm = [];
  }
}

/** Clear expired entries (entries with TTL that have expired) */
export function clearExpiredMemory(): number {
  const state = getMemoryState();
  const now = Date.now();
  let cleared = 0;

  for (const store of [state.working, state.shortTerm, state.longTerm]) {
    const before = store.length;
    const filtered = store.filter(
      (m) => !m.ttl || now - m.createdAt < m.ttl,
    );
    cleared += before - filtered.length;
    store.length = 0;
    store.push(...filtered);
  }

  return cleared;
}

/**
 * Promote short-term memory to long-term (for important findings).
 * v7: Async to support persisting promoted entries to SQLite.
 */
export async function promoteToLongTerm(memoryId: string): Promise<boolean> {
  const state = getMemoryState();
  const idx = state.shortTerm.findIndex((m) => m.id === memoryId);
  if (idx === -1) return false;

  const entry = state.shortTerm.splice(idx, 1)[0];
  entry.type = "long_term";
  entry.importance = Math.min(1, entry.importance + 0.2);
  state.longTerm.push(entry);

  // Evict if over long-term limit
  while (state.longTerm.length > state.config.longTermLimit) {
    evictLeastImportant(state.longTerm);
  }

  // v7: Persist promoted entry to SQLite
  if (state.persistenceConfig.persistOnPromotion) {
    persistEntry(entry).catch(() => {
      // Error already logged inside persistEntry
    });
  }

  return true;
}

/** Check if context compression is needed */
export function needsCompression(): boolean {
  const snapshot = getMemorySnapshot();
  return (
    snapshot.contextTokens >
    snapshot.maxContextTokens * getMemoryState().config.compressionThreshold
  );
}

/** Compress context — summarize old short-term memories */
export function compressContext(): {
  compressed: number;
  tokensBefore: number;
  tokensAfter: number;
} {
  const state = getMemoryState();
  const tokensBefore = getMemorySnapshot().contextTokens;

  let compressed = 0;
  const toCompress = Math.floor(state.config.shortTermLimit * 0.3);

  if (state.shortTerm.length > toCompress) {
    state.shortTerm.sort((a, b) => {
      const importanceDiff = b.importance - a.importance;
      if (Math.abs(importanceDiff) > 0.2) return importanceDiff;
      return b.accessedAt - a.accessedAt;
    });

    const removed = state.shortTerm.splice(toCompress);
    compressed = removed.length;

    if (removed.length > 0) {
      const summaryContent = removed
        .map((m) => `[${m.source}] ${m.content.slice(0, 100)}`)
        .join("\n");

      // Fire-and-forget: addMemory is now async
      void addMemory(
        "long_term",
        `[Compressed ${removed.length} memories] ${summaryContent}`,
        "compression",
        { importance: 0.3, tags: ["compressed", "summary"] },
      );
    }
  }

  const tokensAfter = getMemorySnapshot().contextTokens;
  state.compressionStats.totalCompressions++;
  state.compressionStats.totalTokensSaved += tokensBefore - tokensAfter;
  state.compressionStats.lastCompressedAt = Date.now();

  return { compressed, tokensBefore, tokensAfter };
}

/**
 * Get memory statistics including persistence info.
 */
export function getMemoryStats(): {
  workingCount: number;
  shortTermCount: number;
  longTermCount: number;
  totalCount: number;
  contextTokens: number;
  maxContextTokens: number;
  compressionStats: {
    totalCompressions: number;
    totalTokensSaved: number;
    lastCompressedAt: number;
  };
  needsCompression: boolean;
  persistence: {
    adapter: string;
    persisted: number;
    recovered: number;
    autoPersist: boolean;
    lastPersistedAt: number;
    errors: number;
  };
} {
  const snapshot = getMemorySnapshot();
  const state = getMemoryState();

  return {
    workingCount: snapshot.working.length,
    shortTermCount: snapshot.shortTerm.length,
    longTermCount: snapshot.longTerm.length,
    totalCount: snapshot.totalEntries,
    contextTokens: snapshot.contextTokens,
    maxContextTokens: snapshot.maxContextTokens,
    compressionStats: { ...state.compressionStats },
    needsCompression: needsCompression(),
    persistence: {
      adapter: state.persistenceConfig.adapter,
      persisted: state.persistenceStats.persistedCount,
      recovered: state.persistenceStats.recovered,
      autoPersist: state.persistenceConfig.autoPersist,
      lastPersistedAt: state.persistenceStats.lastPersistedAt,
      errors: state.persistenceStats.errors,
    },
  };
}

// ============================================================
// v7 Public API — Persistence Operations
// ============================================================

/**
 * Flush all unpersisted in-memory entries to SQLite.
 * Returns the number of entries saved.
 */
export async function flushToPersistence(): Promise<{ saved: number }> {
  const state = getMemoryState();
  const dbOk = await isDbAvailable();
  if (!dbOk) return { saved: 0 };

  let saved = 0;

  // Collect all non-working, non-persisted entries
  const toPersist = [
    ...state.shortTerm.filter((m) => !m.persisted),
    ...state.longTerm.filter((m) => !m.persisted),
  ];

  // Persist in batches (SQLite handles concurrent writes poorly)
  for (const entry of toPersist) {
    try {
      await SQLiteMemoryStore.save(entry);
      entry.persisted = true;
      saved++;
    } catch (err) {
      state.persistenceStats.errors++;
      console.warn(
        `[MEMORY] Flush failed for ${entry.id}: ${err instanceof Error ? err.message : "unknown error"}`,
      );
    }
  }

  state.persistenceStats.persistedCount += saved;
  state.persistenceStats.lastPersistedAt = Date.now();

  if (saved > 0) {
    console.info(`[MEMORY] Flushed ${saved} entries to SQLite`);
  }

  return { saved };
}

/**
 * Configure persistence settings at runtime.
 */
export function configurePersistence(
  config: Partial<MemoryPersistenceConfig>,
): void {
  const state = getMemoryState();
  state.persistenceConfig = { ...state.persistenceConfig, ...config };
}

/**
 * Delete a memory entry by ID (from both in-memory and SQLite).
 */
export async function deleteMemory(id: string): Promise<boolean> {
  const state = getMemoryState();

  // Remove from in-memory stores
  let found = false;
  for (const store of [state.working, state.shortTerm, state.longTerm]) {
    const idx = store.findIndex((m) => m.id === id);
    if (idx !== -1) {
      store.splice(idx, 1);
      found = true;
      break;
    }
  }

  // Also remove from SQLite
  const dbOk = await isDbAvailable();
  if (dbOk) {
    try {
      await SQLiteMemoryStore.delete(id);
    } catch {
      // Non-critical — in-memory removal succeeded
    }
  }

  return found;
}

/**
 * Search memories using SQLite full store (includes persisted entries
 * that may not be in the current in-memory window).
 */
export async function searchPersistentMemory(
  query: string,
  options?: { type?: MemoryType; tags?: string[]; limit?: number },
): Promise<MemoryEntry[]> {
  const dbOk = await isDbAvailable();
  if (!dbOk) return [];

  try {
    return SQLiteMemoryStore.search(query, options);
  } catch {
    return [];
  }
}

// ============================================================
// Internal Helpers
// ============================================================

/** Evict least important entry from a store */
function evictLeastImportant(store: MemoryEntry[]): void {
  if (store.length === 0) return;

  let minIdx = 0;
  let minScore = Infinity;

  for (let i = 0; i < store.length; i++) {
    const score =
      store[i].importance * 1000 +
      (Date.now() - store[i].accessedAt) * 0.001;
    if (score < minScore) {
      minScore = score;
      minIdx = i;
    }
  }

  store.splice(minIdx, 1);
}
