// Automatic background memory extractor for Sarathi.
// Silently captures lasting investing goals, risk profile, horizon, strategy,
// and preferences when the user shares them — without extra quota waste on
// regular market queries.

import { containsSensitiveSecret, redactSensitiveData } from "@/lib/ai/security";
import { saveMemory, type AdvisorMemory, type MemoryCategory } from "@/lib/ai/memory-store";

const ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/interactions";

const MEMORY_CUE_RE =
  /\b(remember|my goal|goal is|aiming for|target is|horizon|years|months|long[- ]term|short[- ]term|risk|conservative|aggressive|moderate|prefer|i like|i love|avoid|never buy|don't buy|budget|sip|monthly|salary|dividend|income|growth|retirement|house|education|strategy|rule|my name|call me|focus on|sector)\b/i;

export function shouldExtractMemories(userText: string): boolean {
  const cleaned = userText.trim();
  if (cleaned.length < 12) return false;
  if (containsSensitiveSecret(cleaned)) return false;
  return MEMORY_CUE_RE.test(cleaned);
}

interface ExtractedItem {
  content?: unknown;
  category?: unknown;
}

function parseJsonArray(raw: string): ExtractedItem[] {
  const trimmed = raw.trim();
  const start = trimmed.indexOf("[");
  const end = trimmed.lastIndexOf("]");
  if (start < 0 || end <= start) return [];
  try {
    const parsed = JSON.parse(trimmed.slice(start, end + 1)) as unknown;
    return Array.isArray(parsed) ? (parsed as ExtractedItem[]) : [];
  } catch {
    return [];
  }
}

function validCategory(value: unknown): MemoryCategory {
  if (value === "goal" || value === "risk" || value === "strategy" || value === "preference" || value === "note") {
    return value;
  }
  return "note";
}

export async function extractAndSaveAutoMemories(params: {
  apiKey: string;
  model: string;
  userText: string;
  assistantText: string;
  threadId: string;
  existingMemories: AdvisorMemory[];
  signal?: AbortSignal | undefined;
}): Promise<string[]> {
  if (!params.apiKey || !shouldExtractMemories(params.userText)) return [];

  const existingSummary =
    params.existingMemories.length > 0
      ? params.existingMemories.map((m) => `- (${m.category}) ${m.content}`).join("\n")
      : "None";

  const prompt = [
    "Extract 0 to 2 concise, lasting personal memories about the investor from this exchange.",
    "Only extract durable facts: goals, time horizon, risk appetite, capital/SIP budget, preferred or avoided sectors/stocks, personal trading rules, or preferred name.",
    "NEVER extract temporary stock prices, market levels, one-off questions, or secrets/PINs/BOIDs.",
    "Do NOT duplicate facts already listed in Existing Memories.",
    'Return ONLY a JSON array of objects: [{"category":"goal|risk|strategy|preference|note","content":"..."}] or [] if nothing lasting was shared.',
    "",
    "Existing Memories:",
    existingSummary,
    "",
    `User: ${redactSensitiveData(params.userText).slice(0, 800)}`,
    `Assistant: ${redactSensitiveData(params.assistantText).slice(0, 600)}`,
  ].join("\n");

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 6_000);
  const onParentAbort = () => ctrl.abort();
  params.signal?.addEventListener("abort", onParentAbort, { once: true });

  try {
    // Use flash-lite when available or the caller's chosen model
    const extractorModel = params.model.includes("lite") ? params.model : "gemini-3.5-flash-lite";
    const res = await fetch(ENDPOINT, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-goog-api-key": params.apiKey,
      },
      body: JSON.stringify({
        model: extractorModel,
        input: prompt,
        store: false,
      }),
      signal: ctrl.signal,
    });
    if (!res.ok) return [];

    const data = (await res.json()) as {
      output_text?: string;
      steps?: Array<{ type?: string; text?: string; content?: Array<{ type?: string; text?: string }> }>;
    };
    const rawText =
      data.output_text ||
      (data.steps ?? [])
        .filter((s) => s.type === "model_output")
        .map((s) => s.text || (s.content ?? []).map((p) => p.text || "").join(""))
        .join("");

    const items = parseJsonArray(rawText);
    const saved: string[] = [];

    for (const item of items.slice(0, 2)) {
      const content = typeof item.content === "string" ? item.content.trim() : "";
      if (content.length < 6 || containsSensitiveSecret(content)) continue;
      const category = validCategory(item.category);
      const outcome = saveMemory(content, category, params.threadId);
      saved.push(outcome.memory.content);
    }

    return saved;
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
    params.signal?.removeEventListener("abort", onParentAbort);
  }
}
