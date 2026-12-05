// Persistent cross-thread "Main Memories" for Sarathi.
// Stored in browser localStorage only — never sent to any third-party server
// other than the user's own Gemini API calls.

import { containsSensitiveSecret, redactSensitiveData } from "@/lib/ai/security";

export type MemoryCategory = "goal" | "risk" | "strategy" | "preference" | "note";

export interface AdvisorMemory {
  id: string;
  content: string;
  category: MemoryCategory;
  createdAt: number;
  updatedAt: number;
  sourceThreadId?: string | undefined;
}

const MEMORY_STORAGE_KEY = "ms-sarathi.memories.v1";
const MAX_MEMORIES = 50;
const MAX_MEMORY_CHARS = 280;

export const MEMORY_CATEGORY_LABELS: Record<MemoryCategory, string> = {
  goal: "Goal",
  risk: "Risk",
  strategy: "Strategy",
  preference: "Preference",
  note: "Note",
};

function makeId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return `mem_${crypto.randomUUID().slice(0, 8)}`;
  return `mem_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

function normalizeText(value: string): string {
  return redactSensitiveData(value).trim().replace(/\s+/g, " ").slice(0, MAX_MEMORY_CHARS);
}

function validCategory(value: unknown): MemoryCategory {
  if (value === "goal" || value === "risk" || value === "strategy" || value === "preference" || value === "note") {
    return value;
  }
  return "note";
}

function writeMemories(memories: AdvisorMemory[]) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(MEMORY_STORAGE_KEY, JSON.stringify(memories.slice(0, MAX_MEMORIES)));
  } catch {
    // ignore storage quota errors
  }
}

export function listMemories(): AdvisorMemory[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(MEMORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is AdvisorMemory => Boolean(item && typeof item === "object" && "content" in item))
      .map((item) => ({
        id: String(item.id || makeId()),
        content: normalizeText(String(item.content || "")),
        category: validCategory(item.category),
        createdAt: Number(item.createdAt) || Date.now(),
        updatedAt: Number(item.updatedAt) || Date.now(),
        sourceThreadId: typeof item.sourceThreadId === "string" ? item.sourceThreadId : undefined,
      }))
      .filter((item) => item.content.length > 0)
      .sort((a, b) => b.updatedAt - a.updatedAt);
  } catch {
    return [];
  }
}

export function saveMemory(
  rawContent: string,
  rawCategory: MemoryCategory | string = "note",
  sourceThreadId?: string,
): { memory: AdvisorMemory; updated: boolean; all: AdvisorMemory[] } {
  if (containsSensitiveSecret(rawContent)) {
    throw new Error("Sensitive credentials, BOIDs, PINs, or API keys cannot be saved to memory.");
  }
  const content = normalizeText(rawContent);
  const category = validCategory(rawCategory);
  if (!content) {
    throw new Error("Memory content cannot be empty.");
  }

  const current = listMemories();
  const needle = content.toLowerCase();
  const now = Date.now();

  // Deduplicate exact or very close matches so memories stay crisp.
  const existingIndex = current.findIndex((m) => {
    const existing = m.content.toLowerCase();
    return (
      existing === needle ||
      (existing.length > 18 && needle.includes(existing)) ||
      (needle.length > 18 && existing.includes(needle))
    );
  });

  if (existingIndex >= 0) {
    const existing = current[existingIndex]!;
    const nextMemory: AdvisorMemory = {
      ...existing,
      content,
      category,
      updatedAt: now,
      sourceThreadId: sourceThreadId ?? existing.sourceThreadId,
    };
    const next = [nextMemory, ...current.filter((_, idx) => idx !== existingIndex)];
    writeMemories(next);
    return { memory: nextMemory, updated: true, all: next };
  }

  const created: AdvisorMemory = {
    id: makeId(),
    content,
    category,
    createdAt: now,
    updatedAt: now,
    sourceThreadId,
  };
  const next = [created, ...current].slice(0, MAX_MEMORIES);
  writeMemories(next);
  return { memory: created, updated: false, all: next };
}

export function updateMemory(id: string, patch: { content?: string; category?: MemoryCategory }): AdvisorMemory[] {
  const current = listMemories();
  const next = current
    .map((m) => {
      if (m.id !== id) return m;
      const content = patch.content !== undefined ? normalizeText(patch.content) : m.content;
      if (!content) return null;
      return {
        ...m,
        content,
        category: patch.category ? validCategory(patch.category) : m.category,
        updatedAt: Date.now(),
      };
    })
    .filter((m): m is AdvisorMemory => m !== null);
  writeMemories(next);
  return next;
}

export function deleteMemory(id: string): AdvisorMemory[] {
  const next = listMemories().filter((m) => m.id !== id);
  writeMemories(next);
  return next;
}

export function deleteMemoryByQuery(query: string): { removed: AdvisorMemory | null; all: AdvisorMemory[] } {
  const needle = query.trim().toLowerCase();
  const current = listMemories();
  if (!needle) return { removed: null, all: current };

  const match =
    current.find((m) => m.id.toLowerCase() === needle) ?? current.find((m) => m.content.toLowerCase().includes(needle));

  if (!match) return { removed: null, all: current };
  const next = current.filter((m) => m.id !== match.id);
  writeMemories(next);
  return { removed: match, all: next };
}

export function clearMemories(): AdvisorMemory[] {
  if (typeof window !== "undefined") {
    try {
      window.localStorage.removeItem(MEMORY_STORAGE_KEY);
    } catch {
      // ignore
    }
  }
  return [];
}
