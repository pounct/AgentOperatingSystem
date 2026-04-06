import { MemoryEntry, MemoryType, MemorySnapshot } from "./types";

// ============================================================
// Memory Layer — v6 Agent Runtime
//
// Three-tier memory system:
//  - Working memory: Active step context (volatile)
//  - Short-term memory: Current session context (sliding window)
//  - Long-term memory: Persistent facts across sessions
//
// Features:
//  - LRU-style eviction when limits reached
//  - Importance scoring for retention
//  - Context compression when approaching token limits
//  - Tag-based retrieval
// ============================================================

// Global state
interface MemoryState {
  working: MemoryEntry[];
  shortTerm: MemoryEntry[];
  longTerm: MemoryEntry[];
  config: MemoryConfig;
  compressionStats: {
    totalCompressions: number;
    totalTokensSaved: number;
    lastCompressedAt: number;
  };
}

interface MemoryConfig {
  workingLimit: number;
  shortTermLimit: number;
  longTermLimit: number;
  maxContextTokens: number;
  compressionThreshold: number; // Trigger compression at this % of max tokens
  tokenEstimationRatio: number; // chars per token (approx)
}

const DEFAULT_CONFIG: MemoryConfig = {
  workingLimit: 10,
  shortTermLimit: 50,
  longTermLimit: 200,
  maxContextTokens: 8000,
  compressionThreshold: 0.8,
  tokenEstimationRatio: 4, // ~4 chars per token
};

function getMemoryState(): MemoryState {
  if (!(globalThis as Record<string, unknown>).__phoenixMemory) {
    (globalThis as Record<string, unknown>).__phoenixMemory = {
      working: [],
      shortTerm: [],
      longTerm: [],
      config: { ...DEFAULT_CONFIG },
      compressionStats: {
        totalCompressions: 0,
        totalTokensSaved: 0,
        lastCompressedAt: 0,
      },
    };
  }
  return (globalThis as unknown as Record<string, MemoryState>).__phoenixMemory;
}

let _memoryCounter = 0;

function generateMemoryId(): string {
  _memoryCounter++;
  return `mem_${Date.now().toString(36)}_${_memoryCounter.toString(36)}`;
}

// ============================================================
// Public API — Memory Operations
// ============================================================

/** Add a memory entry */
export function addMemory(
  type: MemoryType,
  content: string,
  source: string,
  options?: {
    importance?: number;
    tags?: string[];
    ttl?: number;
  }
): MemoryEntry {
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
  };
  
  // Add to appropriate store
  const store = type === "working" ? state.working : type === "short_term" ? state.shortTerm : state.longTerm;
  const limit = type === "working" ? state.config.workingLimit : type === "short_term" ? state.config.shortTermLimit : state.config.longTermLimit;
  
  store.push(entry);
  
  // Evict if over limit
  while (store.length > limit) {
    evictLeastImportant(store);
  }
  
  return entry;
}

/** Get memory by ID */
export function getMemoryById(id: string): MemoryEntry | undefined {
  const state = getMemoryState();
  const entry = [...state.working, ...state.shortTerm, ...state.longTerm].find((m) => m.id === id);
  if (entry) {
    entry.accessedAt = Date.now();
    entry.accessCount++;
  }
  return entry;
}

/** Search memories by content (simple substring match) */
export function searchMemory(query: string, type?: MemoryType, limit = 20): MemoryEntry[] {
  const state = getMemoryState();
  const lower = query.toLowerCase();
  
  let entries = type === "working" ? state.working : type === "short_term" ? state.shortTerm : type === "long_term" ? state.longTerm : [...state.working, ...state.shortTerm, ...state.longTerm];
  
  entries = entries.filter((m) => m.content.toLowerCase().includes(lower) || m.tags.some((t) => t.toLowerCase().includes(lower)));
  
  // Sort by importance then recency
  entries.sort((a, b) => b.importance - a.importance || b.accessedAt - a.accessedAt);
  
  return entries.slice(0, limit);
}

/** Search by tags */
export function searchMemoryByTags(tags: string[], type?: MemoryType, limit = 20): MemoryEntry[] {
  const state = getMemoryState();
  const tagSet = new Set(tags.map((t) => t.toLowerCase()));
  
  let entries = type === "working" ? state.working : type === "short_term" ? state.shortTerm : type === "long_term" ? state.longTerm : [...state.working, ...state.shortTerm, ...state.longTerm];
  
  entries = entries.filter((m) => m.tags.some((t) => tagSet.has(t.toLowerCase())));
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
    const filtered = store.filter((m) => !m.ttl || now - m.createdAt < m.ttl);
    cleared += before - filtered.length;
    store.length = 0;
    store.push(...filtered);
  }
  
  return cleared;
}

/** Promote short-term memory to long-term (for important findings) */
export function promoteToLongTerm(memoryId: string): boolean {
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
  
  return true;
}

/** Check if context compression is needed */
export function needsCompression(): boolean {
  const snapshot = getMemorySnapshot();
  return snapshot.contextTokens > snapshot.maxContextTokens * getMemoryState().config.compressionThreshold;
}

/** Compress context — summarize old short-term memories */
export function compressContext(): {
  compressed: number;
  tokensBefore: number;
  tokensAfter: number;
} {
  const state = getMemoryState();
  const tokensBefore = getMemorySnapshot().contextTokens;
  
  // Remove oldest, least important short-term entries
  let compressed = 0;
  const toCompress = Math.floor(state.config.shortTermLimit * 0.3);
  
  if (state.shortTerm.length > toCompress) {
    // Keep recent important entries, compress old ones
    state.shortTerm.sort((a, b) => {
      const importanceDiff = b.importance - a.importance;
      if (Math.abs(importanceDiff) > 0.2) return importanceDiff;
      return b.accessedAt - a.accessedAt;
    });
    
    const removed = state.shortTerm.splice(toCompress);
    compressed = removed.length;
    
    // Create a summary memory of what was removed
    if (removed.length > 0) {
      const summaryContent = removed.map((m) => `[${m.source}] ${m.content.slice(0, 100)}`).join("\n");
      addMemory("long_term", `[Compressed ${removed.length} memories] ${summaryContent}`, "compression", {
        importance: 0.3,
        tags: ["compressed", "summary"],
      });
    }
  }
  
  const tokensAfter = getMemorySnapshot().contextTokens;
  state.compressionStats.totalCompressions++;
  state.compressionStats.totalTokensSaved += tokensBefore - tokensAfter;
  state.compressionStats.lastCompressedAt = Date.now();
  
  return { compressed, tokensBefore, tokensAfter };
}

/** Get memory statistics */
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
} {
  const snapshot = getMemorySnapshot();
  return {
    workingCount: snapshot.working.length,
    shortTermCount: snapshot.shortTerm.length,
    longTermCount: snapshot.longTerm.length,
    totalCount: snapshot.totalEntries,
    contextTokens: snapshot.contextTokens,
    maxContextTokens: snapshot.maxContextTokens,
    compressionStats: { ...getMemoryState().compressionStats },
    needsCompression: needsCompression(),
  };
}

/** Evict least important entry from a store */
function evictLeastImportant(store: MemoryEntry[]): void {
  if (store.length === 0) return;
  
  // Find least important (oldest access + lowest importance)
  let minIdx = 0;
  let minScore = Infinity;
  
  for (let i = 0; i < store.length; i++) {
    const score = store[i].importance * 1000 + (Date.now() - store[i].accessedAt) * 0.001;
    if (score < minScore) {
      minScore = score;
      minIdx = i;
    }
  }
  
  store.splice(minIdx, 1);
}
