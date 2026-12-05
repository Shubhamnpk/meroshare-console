// Multi-thread conversation persistence for Sarathi.
// Stored in browser localStorage only — never sent to any server.

import { redactSensitiveData } from "@/lib/ai/security";

export interface AdvisorToolChip {
  name: string;
  label: string;
  ok: boolean;
  ms: number;
}

export interface AdvisorWebSource {
  title: string;
  url: string;
  source?: string | undefined;
  publishedAt?: string | undefined;
}

export type ArtifactFormat = "markdown" | "csv" | "json" | "html" | "txt";

export interface AdvisorArtifact {
  id: string;
  title: string;
  filename: string;
  format: ArtifactFormat;
  content: string;
  summary?: string | undefined;
  createdAt: number;
}

export type ProposedActionType =
  "ADD_GLOBAL_TXN" | "EDIT_GLOBAL_TXN" | "DELETE_GLOBAL_TXN" | "WATCHLIST_ADD" | "WATCHLIST_REMOVE";

export interface ProposedAction {
  id: string;
  actionType: ProposedActionType;
  market: "Global" | "NEPSE";
  title: string;
  summary: string;
  symbol: string;
  name?: string;
  side?: "BUY" | "SELL";
  quantity?: number;
  price?: number;
  currency?: string;
  date?: string;
  notes?: string;
  txnId?: string;
  status: "pending" | "confirmed" | "cancelled";
  executedAt?: number;
}

export interface AdvisorMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  createdAt: number;
  tools?: AdvisorToolChip[] | undefined;
  sources?: AdvisorWebSource[] | undefined;
  savedMemories?: string[] | undefined;
  artifacts?: AdvisorArtifact[] | undefined;
  error?: boolean | undefined;
  action?: ProposedAction | undefined;
}

export interface AdvisorThread {
  id: string;
  title: string;
  interactionId: string | null;
  model?: string | undefined;
  createdAt: number;
  updatedAt: number;
  messages: AdvisorMessage[];
}

export interface AdvisorThreadSummary {
  id: string;
  title: string;
  updatedAt: number;
  messageCount: number;
  preview: string;
}

const STORAGE_KEY_V2 = "ms-sarathi.threads.v2";
const ACTIVE_THREAD_KEY = "ms-sarathi.active-thread.v2";
const LEGACY_STORAGE_KEY = "ms-advisor.v1";

const MAX_THREADS = 30;
const MAX_MESSAGES_PER_THREAD = 50;
const MAX_CHARS_PER_MESSAGE = 14_000;
const MAX_CHARS_PER_ARTIFACT = 60_000;

export function newId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `m_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function generateTitle(firstText: string): string {
  const clean = firstText.trim().replace(/^([#>\-*\s]+)/, "");
  if (!clean) return "New Conversation";
  // Trim to ~40 characters on word boundary
  if (clean.length <= 40) return clean;
  const sliced = clean.slice(0, 40);
  const lastSpace = sliced.lastIndexOf(" ");
  return `${lastSpace > 15 ? sliced.slice(0, lastSpace) : sliced}…`;
}

export function newThread(title = "New Conversation"): AdvisorThread {
  const now = Date.now();
  return {
    id: `thread_${now.toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    title,
    interactionId: null,
    createdAt: now,
    updatedAt: now,
    messages: [],
  };
}

/** Migrate legacy single-thread storage if present. */
function migrateLegacyStorage(): AdvisorThread[] {
  if (typeof window === "undefined") return [];
  try {
    const rawLegacy = window.localStorage.getItem(LEGACY_STORAGE_KEY);
    if (!rawLegacy) return [];
    const parsed = JSON.parse(rawLegacy) as {
      interactionId?: string | null;
      createdAt?: number;
      updatedAt?: number;
      messages?: AdvisorMessage[];
    };
    if (Array.isArray(parsed.messages) && parsed.messages.length > 0) {
      const firstUserMsg = parsed.messages.find((m) => m.role === "user");
      const title = firstUserMsg ? generateTitle(firstUserMsg.text) : "Saved Conversation";
      const migrated: AdvisorThread = {
        id: `thread_${Date.now().toString(36)}`,
        title,
        interactionId: parsed.interactionId ?? null,
        createdAt: parsed.createdAt ?? Date.now(),
        updatedAt: parsed.updatedAt ?? Date.now(),
        messages: parsed.messages.map((m) => ({
          ...m,
          text: (m.text || "").slice(0, MAX_CHARS_PER_MESSAGE),
        })),
      };
      // Save migrated
      window.localStorage.setItem(STORAGE_KEY_V2, JSON.stringify([migrated]));
      window.localStorage.setItem(ACTIVE_THREAD_KEY, migrated.id);
      window.localStorage.removeItem(LEGACY_STORAGE_KEY);
      return [migrated];
    }
  } catch {
    // Ignore migration error
  }
  return [];
}

export function listThreads(): AdvisorThreadSummary[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_V2);
    let threads: AdvisorThread[] = [];
    if (!raw) {
      threads = migrateLegacyStorage();
    } else {
      threads = JSON.parse(raw) as AdvisorThread[];
    }
    if (!Array.isArray(threads)) return [];
    return threads
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map((t) => {
        const lastMsg = t.messages[t.messages.length - 1];
        const preview = lastMsg ? lastMsg.text.slice(0, 90).replace(/\s+/g, " ") : "";
        return {
          id: t.id,
          title: t.title || "Conversation",
          updatedAt: t.updatedAt,
          messageCount: t.messages.length,
          preview,
        };
      });
  } catch {
    return [];
  }
}

export function loadThread(threadId?: string | null): AdvisorThread {
  if (typeof window === "undefined") return newThread();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_V2);
    let threads: AdvisorThread[] = [];
    if (!raw) {
      threads = migrateLegacyStorage();
    } else {
      threads = JSON.parse(raw) as AdvisorThread[];
    }
    if (!Array.isArray(threads) || threads.length === 0) {
      const fresh = newThread();
      saveThread(fresh);
      return fresh;
    }

    const targetId = threadId || window.localStorage.getItem(ACTIVE_THREAD_KEY);
    const found = threads.find((t) => t.id === targetId);
    if (found) {
      window.localStorage.setItem(ACTIVE_THREAD_KEY, found.id);
      return {
        ...found,
        messages: (found.messages || []).map((m) => ({
          ...m,
          text: (m.text || "").slice(0, MAX_CHARS_PER_MESSAGE),
        })),
      };
    }

    // Default to newest thread
    const newest = threads.sort((a, b) => b.updatedAt - a.updatedAt)[0];
    if (newest) {
      window.localStorage.setItem(ACTIVE_THREAD_KEY, newest.id);
      return newest;
    }

    const fresh = newThread();
    saveThread(fresh);
    return fresh;
  } catch {
    return newThread();
  }
}

export function saveThread(thread: AdvisorThread) {
  if (typeof window === "undefined") return;
  try {
    let threads: AdvisorThread[] = [];
    const raw = window.localStorage.getItem(STORAGE_KEY_V2);
    if (raw) {
      try {
        threads = JSON.parse(raw) as AdvisorThread[];
      } catch {
        threads = [];
      }
    }
    if (!Array.isArray(threads)) threads = [];

    const trimmedMessages = thread.messages.slice(-MAX_MESSAGES_PER_THREAD).map((m) => ({
      ...m,
      text: redactSensitiveData(m.text).slice(0, MAX_CHARS_PER_MESSAGE),
      ...(m.artifacts
        ? {
            artifacts: m.artifacts.slice(0, 6).map((art) => ({
              ...art,
              content: redactSensitiveData(art.content).slice(0, MAX_CHARS_PER_ARTIFACT),
            })),
          }
        : {}),
    }));

    // Auto title if still default and we have messages
    let title = thread.title;
    if ((!title || title === "New Conversation") && trimmedMessages.length > 0) {
      const firstUserMsg = trimmedMessages.find((m) => m.role === "user");
      if (firstUserMsg) {
        title = generateTitle(firstUserMsg.text);
      }
    }

    const updatedThread: AdvisorThread = {
      ...thread,
      title,
      messages: trimmedMessages,
      updatedAt: Date.now(),
    };

    const existingIndex = threads.findIndex((t) => t.id === thread.id);
    if (existingIndex >= 0) {
      threads[existingIndex] = updatedThread;
    } else {
      threads.unshift(updatedThread);
    }

    // Limit stored threads to avoid localStorage overflow
    const pruned = threads.sort((a, b) => b.updatedAt - a.updatedAt).slice(0, MAX_THREADS);
    window.localStorage.setItem(STORAGE_KEY_V2, JSON.stringify(pruned));
    window.localStorage.setItem(ACTIVE_THREAD_KEY, updatedThread.id);
  } catch {
    // Quota or private browsing fallback
  }
}

export function deleteThread(id: string): AdvisorThread {
  if (typeof window === "undefined") return newThread();
  try {
    let threads: AdvisorThread[] = [];
    const raw = window.localStorage.getItem(STORAGE_KEY_V2);
    if (raw) {
      threads = JSON.parse(raw) as AdvisorThread[];
    }
    const remaining = threads.filter((t) => t.id !== id);
    window.localStorage.setItem(STORAGE_KEY_V2, JSON.stringify(remaining));

    if (remaining.length > 0) {
      const next = remaining.sort((a, b) => b.updatedAt - a.updatedAt)[0]!;
      window.localStorage.setItem(ACTIVE_THREAD_KEY, next.id);
      return next;
    }
  } catch {
    // ignore
  }
  const fresh = newThread();
  saveThread(fresh);
  return fresh;
}

export function deleteMessage(threadId: string, messageId: string): AdvisorThread | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_V2);
    if (!raw) return null;
    const threads = JSON.parse(raw) as AdvisorThread[];
    const target = threads.find((t) => t.id === threadId);
    if (target) {
      target.messages = target.messages.filter((m) => m.id !== messageId);
      target.updatedAt = Date.now();
      window.localStorage.setItem(STORAGE_KEY_V2, JSON.stringify(threads));
      return target;
    }
  } catch {
    // ignore
  }
  return null;
}

export function renameThread(id: string, newTitle: string) {
  if (typeof window === "undefined") return;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_V2);
    if (!raw) return;
    const threads = JSON.parse(raw) as AdvisorThread[];
    const target = threads.find((t) => t.id === id);
    if (target) {
      target.title = newTitle.trim() || target.title;
      target.updatedAt = Date.now();
      window.localStorage.setItem(STORAGE_KEY_V2, JSON.stringify(threads));
    }
  } catch {
    // ignore
  }
}

export function clearAllThreads(): AdvisorThread {
  if (typeof window === "undefined") return newThread();
  try {
    window.localStorage.removeItem(STORAGE_KEY_V2);
    window.localStorage.removeItem(ACTIVE_THREAD_KEY);
    window.localStorage.removeItem(LEGACY_STORAGE_KEY);
  } catch {
    // ignore
  }
  const fresh = newThread();
  saveThread(fresh);
  return fresh;
}

export function loadAllThreads(): AdvisorThread[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_V2);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as AdvisorThread[];
    if (!Array.isArray(parsed)) return [];
    return parsed.sort((a, b) => b.updatedAt - a.updatedAt);
  } catch {
    return [];
  }
}

export interface PastThreadDigest {
  id: string;
  title: string;
  updatedAt: string;
  messageCount: number;
  lastUserTopic: string | null;
  lastAssistantConclusion: string | null;
}

export function getRecentThreadDigests(excludeThreadId?: string, limit = 6): PastThreadDigest[] {
  return loadAllThreads()
    .filter((t) => t.id !== excludeThreadId && t.messages.length > 0)
    .slice(0, limit)
    .map((t) => {
      const lastUser = [...t.messages].reverse().find((m) => m.role === "user");
      const lastAssistant = [...t.messages].reverse().find((m) => m.role === "assistant" && !m.error);
      return {
        id: t.id,
        title: t.title || "Conversation",
        updatedAt: new Date(t.updatedAt).toISOString().slice(0, 10),
        messageCount: t.messages.length,
        lastUserTopic: lastUser ? redactSensitiveData(lastUser.text).replace(/\s+/g, " ").slice(0, 120) : null,
        lastAssistantConclusion: lastAssistant
          ? redactSensitiveData(lastAssistant.text).replace(/\s+/g, " ").slice(0, 160)
          : null,
      };
    });
}

export interface PastActionRecord {
  date: string;
  threadTitle: string;
  actionType: ProposedActionType;
  market: "Global" | "NEPSE";
  title: string;
  symbol: string;
  status: ProposedAction["status"];
  quantity?: number | undefined;
  price?: number | undefined;
  currency?: string | undefined;
}

export function getPastActionsSummary(limit = 10): PastActionRecord[] {
  const records: Array<PastActionRecord & { ts: number }> = [];
  for (const t of loadAllThreads()) {
    for (const m of t.messages) {
      if (!m.action) continue;
      const ts = m.action.executedAt ?? m.createdAt;
      records.push({
        ts,
        date: new Date(ts).toISOString().slice(0, 10),
        threadTitle: t.title || "Conversation",
        actionType: m.action.actionType,
        market: m.action.market,
        title: m.action.title,
        symbol: m.action.symbol,
        status: m.action.status,
        quantity: m.action.quantity,
        price: m.action.price,
        currency: m.action.currency,
      });
    }
  }
  return records
    .sort((a, b) => b.ts - a.ts)
    .slice(0, limit)
    .map(({ ts: _ts, ...rest }) => rest);
}

export function searchPastConversations(query: string, limit = 8) {
  const needle = query.trim().toLowerCase();
  if (!needle) return { threads: getRecentThreadDigests(undefined, limit), actions: getPastActionsSummary(limit) };

  const matchedMessages: Array<{
    threadId: string;
    threadTitle: string;
    date: string;
    role: "user" | "assistant";
    excerpt: string;
  }> = [];

  for (const t of loadAllThreads()) {
    for (const m of t.messages) {
      if (m.error) continue;
      const text = redactSensitiveData(m.text);
      if (text.toLowerCase().includes(needle) || t.title.toLowerCase().includes(needle)) {
        matchedMessages.push({
          threadId: t.id,
          threadTitle: t.title || "Conversation",
          date: new Date(m.createdAt).toISOString().slice(0, 10),
          role: m.role,
          excerpt: text.replace(/\s+/g, " ").slice(0, 260),
        });
      }
      if (matchedMessages.length >= limit) break;
    }
    if (matchedMessages.length >= limit) break;
  }

  const matchedActions = getPastActionsSummary(25).filter(
    (a) =>
      a.symbol.toLowerCase().includes(needle) ||
      a.title.toLowerCase().includes(needle) ||
      a.actionType.toLowerCase().includes(needle),
  );

  return {
    query,
    matchedMessages,
    matchedActions: matchedActions.slice(0, limit),
  };
}
