// Transport for the advisor: one Gemini Interaction, streamed, with a
// client-side tool loop, automatic high-demand retries, and error recovery.

import type { QueryClient } from "@tanstack/react-query";
import { ADVISOR_TOOLS, runAdvisorTool, toolLabel, type AdvisorToolDeclaration, type ToolTrace } from "./tools";
import { ADVISOR_MODELS, DEFAULT_ADVISOR_MODEL, modelLabel, type AdvisorModel } from "./models";
import type { AdvisorArtifact, AdvisorWebSource, ProposedAction } from "./chat-store";
import { redactSensitiveData } from "./security";

export { ADVISOR_MODELS, DEFAULT_ADVISOR_MODEL, modelLabel, type AdvisorModel };

const ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/interactions";

/** The model can chain tools, but not forever. */
const MAX_TOOL_ROUNDS = 5;
/** Maximum automatic retries for high demand / rate limit / 503 / 429 errors. */
const MAX_AUTO_RETRIES = 3;

export class AdvisorError extends Error {
  readonly status: number;
  constructor(message: string, status = 0) {
    super(message);
    this.name = "AdvisorError";
    this.status = status;
  }
}

// ---------------------------------------------------------------------------
// Wire types
// ---------------------------------------------------------------------------

interface WireStep {
  type?: string;
  id?: string;
  name?: string;
  arguments?: unknown;
  content?: { type?: string; text?: string }[];
  text?: string;
}

interface WireInteraction {
  id?: string;
  output_text?: string;
  steps?: WireStep[];
}

interface WireEvent {
  event_type?: string;
  index?: number;
  step?: WireStep;
  delta?: { type?: string; text?: string; arguments?: string };
  interaction?: WireInteraction;
  error?: { message?: string; status?: string; code?: number };
}

interface ParsedCall {
  id: string;
  name: string;
  args: Record<string, unknown>;
}

interface StreamOutcome {
  text: string;
  interactionId: string | null;
  calls: ParsedCall[];
}

function stepText(step: WireStep | undefined): string {
  if (!step) return "";
  if (typeof step.text === "string") return step.text;
  if (Array.isArray(step.content)) {
    return step.content
      .filter((part) => part?.type === "text" && typeof part.text === "string")
      .map((part) => part.text as string)
      .join("");
  }
  return "";
}

function parseArgs(raw: string): Record<string, unknown> {
  if (!raw.trim()) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function friendlyError(status: number, raw: string): AdvisorError {
  let message = "";
  try {
    const parsed = JSON.parse(raw) as { error?: { message?: string; status?: string } };
    message = parsed.error?.message ?? "";
  } catch {
    message = raw.slice(0, 200);
  }
  const lower = `${message}`.toLowerCase();
  if (status === 400 && lower.includes("api key")) {
    return new AdvisorError("Google rejected that API key. Check it in Settings → Advanced.", status);
  }
  if (status === 401 || status === 403) {
    return new AdvisorError("This API key isn't allowed to use that model. Try another model from the header.", status);
  }
  if (status === 404) {
    return new AdvisorError("That model isn't available on this key. Pick a different model from the header.", status);
  }
  if (status === 429) {
    return new AdvisorError(
      "High demand or rate limit reached. The model was busy. Click Retry or switch to a lighter model.",
      status,
    );
  }
  if (status === 503 || lower.includes("overloaded") || lower.includes("high demand")) {
    return new AdvisorError("Google Gemini is experiencing high demand right now. Click Retry to try again.", status);
  }
  return new AdvisorError(message || `Google returned ${status}.`, status);
}

function isRetryableError(error: unknown): boolean {
  if (error instanceof DOMException && error.name === "AbortError") return false;
  if (error instanceof AdvisorError) {
    if (error.status === 429 || error.status === 503 || error.status === 502 || error.status === 504) return true;
    const msg = error.message.toLowerCase();
    return (
      msg.includes("overloaded") ||
      msg.includes("high demand") ||
      msg.includes("rate limit") ||
      msg.includes("resource exhausted") ||
      msg.includes("temporarily unavailable") ||
      msg.includes("capacity") ||
      msg.includes("503")
    );
  }
  return false;
}

function delayWithSignal(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException("Aborted", "AbortError"));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException("Aborted", "AbortError"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

// ---------------------------------------------------------------------------
// One streamed interaction
// ---------------------------------------------------------------------------

interface CreateParams {
  apiKey: string;
  model: string;
  input: unknown;
  systemInstruction?: string | undefined;
  tools?: AdvisorToolDeclaration[] | undefined;
  previousInteractionId: string | null;
  signal?: AbortSignal | undefined;
  onText?: ((delta: string) => void) | undefined;
}

async function createInteraction(params: CreateParams): Promise<StreamOutcome> {
  const body: Record<string, unknown> = {
    model: params.model,
    input: params.input,
    store: true,
    stream: true,
  };
  if (params.systemInstruction) body["system_instruction"] = params.systemInstruction;
  if (params.tools && params.tools.length > 0) body["tools"] = params.tools;
  if (params.previousInteractionId) body["previous_interaction_id"] = params.previousInteractionId;

  const init: RequestInit = {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-goog-api-key": params.apiKey,
    },
    body: JSON.stringify(body),
  };
  if (params.signal) init.signal = params.signal;

  const response = await fetch(`${ENDPOINT}?alt=sse`, init).catch((error: unknown) => {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new AdvisorError("Couldn't reach Google. Check your connection and try again.");
  });

  if (!response.ok) {
    throw friendlyError(response.status, await response.text().catch(() => ""));
  }
  if (!response.body) throw new AdvisorError("Google sent an empty response. Try again.");

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const stepTypes = new Map<number, string>();
  const calls = new Map<number, { id: string; name: string; raw: string; args: Record<string, unknown> | null }>();
  let buffer = "";
  let text = "";
  let interactionId: string | null = null;
  const finalState: { completed: WireInteraction | null } = { completed: null };

  const handle = (event: WireEvent) => {
    const type = event.event_type;
    if (type === "step.start") {
      const step = event.step;
      const index = event.index ?? 0;
      if (step?.type) stepTypes.set(index, step.type);
      if (step?.type === "function_call" && step.name) {
        // step.start always carries `arguments: {}`; real args arrive as
        // arguments_delta chunks, so treat an empty object as "none yet".
        const argsObject =
          step.arguments && typeof step.arguments === "object" ? (step.arguments as Record<string, unknown>) : null;
        const hasArgs = argsObject ? Object.keys(argsObject).length > 0 : false;
        calls.set(index, {
          id: step.id ?? `call_${index}`,
          name: step.name,
          raw: typeof step.arguments === "string" ? step.arguments : "",
          args: hasArgs ? argsObject : null,
        });
      }
      return;
    }
    if (type === "step.delta") {
      const delta = event.delta;
      const index = event.index ?? 0;
      if (delta?.type === "text") {
        const stepType = stepTypes.get(index) ?? "model_output";
        if (!/thought|reason/i.test(stepType) && delta.text) {
          text += delta.text;
          params.onText?.(delta.text);
        }
      } else if (delta?.type === "arguments_delta") {
        const call = calls.get(index);
        if (call) call.raw += delta.arguments ?? "";
      }
      return;
    }
    if (type === "interaction.completed") {
      finalState.completed = event.interaction ?? null;
      interactionId = finalState.completed?.id ?? interactionId;
      return;
    }
    if (type === "error" || event.error) {
      const status = Number(event.error?.code ?? 0);
      throw friendlyError(status, event.error?.message ?? "The model stream failed.");
    }
  };

  const drain = () => {
    for (;;) {
      const match = /\r?\n\r?\n/.exec(buffer);
      if (!match) return;
      const chunk = buffer.slice(0, match.index);
      buffer = buffer.slice(match.index + match[0].length);
      for (const line of chunk.split(/\r?\n/)) {
        if (!line.startsWith("data:")) continue;
        const payload = line.slice(5).trim();
        if (!payload || payload === "[DONE]") continue;
        let event: WireEvent;
        try {
          event = JSON.parse(payload) as WireEvent;
        } catch {
          continue;
        }
        handle(event);
      }
    }
  };

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    drain();
  }
  buffer += decoder.decode();
  drain();

  const completed = finalState.completed;
  const finalSteps = completed?.steps ?? [];
  const finalCalls: ParsedCall[] = [];
  const seen = new Set<string>();
  for (const step of finalSteps) {
    if (step.type !== "function_call" || !step.name) continue;
    const id = step.id ?? `call_${finalCalls.length}`;
    if (seen.has(id)) continue;
    seen.add(id);
    const rawArgs = step.arguments;
    finalCalls.push({
      id,
      name: step.name,
      args:
        rawArgs && typeof rawArgs === "object"
          ? (rawArgs as Record<string, unknown>)
          : typeof rawArgs === "string"
            ? parseArgs(rawArgs)
            : {},
    });
  }

  if (finalCalls.length === 0) {
    for (const call of calls.values()) {
      finalCalls.push({ id: call.id, name: call.name, args: call.args ?? parseArgs(call.raw) });
    }
  }

  if (!text) {
    const joined = finalSteps
      .filter((step) => step.type === "model_output")
      .map((step) => stepText(step))
      .join("");
    text = joined || completed?.output_text || "";
    if (text && params.onText) params.onText(text);
  }

  return { text, interactionId, calls: finalCalls };
}

// ---------------------------------------------------------------------------
// A full turn: user message in, answer out, tools executed along the way
// ---------------------------------------------------------------------------

export interface AdvisorTurnResult {
  text: string;
  interactionId: string | null;
  traces: ToolTrace[];
  /** True when the stored conversation had expired and we started over. */
  restarted: boolean;
  proposedAction?: ProposedAction | undefined;
  webSources?: AdvisorWebSource[] | undefined;
  savedMemories?: string[] | undefined;
  memoriesChanged?: boolean | undefined;
  artifacts?: AdvisorArtifact[] | undefined;
}

export interface RetryNotice {
  attempt: number;
  maxAttempts: number;
  delayMs: number;
  message: string;
}

export interface ThreadHistoryMessage {
  role: "user" | "assistant";
  text: string;
}

export interface AdvisorTurnOptions {
  apiKey: string;
  model: string;
  client: QueryClient;
  input: string;
  systemInstruction: string;
  previousInteractionId: string | null;
  threadId?: string | undefined;
  threadHistory?: ThreadHistoryMessage[] | undefined;
  allowWebSearch?: boolean | undefined;
  disableTools?: boolean | undefined;
  signal?: AbortSignal | undefined;
  onText?: ((delta: string) => void) | undefined;
  onToolStart?: ((trace: ToolTrace) => void) | undefined;
  onToolEnd?: ((trace: ToolTrace) => void) | undefined;
  onRetry?: ((notice: RetryNotice) => void) | undefined;
}

function buildInputWithHistory(latestInput: string, history?: ThreadHistoryMessage[]): string {
  const safeLatest = redactSensitiveData(latestInput);
  if (!history || history.length === 0) return safeLatest;
  const recent = history
    .filter((m) => m.text.trim().length > 0)
    .slice(-12)
    .map((m) => `${m.role === "user" ? "User" : "Sarathi"}: ${redactSensitiveData(m.text).trim().slice(0, 900)}`);
  if (recent.length === 0) return safeLatest;
  return [
    "Previous conversation context in this thread (continuing after reload/session reset):",
    ...recent,
    "",
    `Latest user message: ${safeLatest}`,
  ].join("\n");
}

export async function runAdvisorTurn(options: AdvisorTurnOptions): Promise<AdvisorTurnResult> {
  const traces: ToolTrace[] = [];
  const safeInput = redactSensitiveData(options.input);
  const safeSystemInstruction = redactSensitiveData(options.systemInstruction);
  const activeTools: AdvisorToolDeclaration[] = options.disableTools
    ? []
    : options.allowWebSearch
      ? ADVISOR_TOOLS
      : ADVISOR_TOOLS.filter((t) => t.name !== "search_web");
  let interactionId = options.previousInteractionId;
  let input: unknown = interactionId ? safeInput : buildInputWithHistory(safeInput, options.threadHistory);
  let text = "";
  let restarted = false;
  let proposedAction: ProposedAction | undefined = undefined;
  const webSources: AdvisorWebSource[] = [];
  const savedMemories: string[] = [];
  const artifacts: AdvisorArtifact[] = [];
  let memoriesChanged = false;

  const sendWithRetry = async (round: number, attempt = 0): Promise<StreamOutcome> => {
    // Only send full systemInstruction on round 0 or when interactionId is null
    const systemForRound = round === 0 || !interactionId ? safeSystemInstruction : undefined;
    try {
      return await createInteraction({
        apiKey: options.apiKey,
        model: options.model,
        input,
        systemInstruction: systemForRound,
        tools: activeTools,
        previousInteractionId: interactionId,
        signal: options.signal,
        onText: options.onText,
      });
    } catch (error) {
      if (options.signal?.aborted) throw error;

      // Session expiration fallback: drop expired interaction ID and replay local thread history
      if (interactionId && error instanceof AdvisorError && (error.status === 400 || error.status === 404)) {
        interactionId = null;
        restarted = true;
        text = "";
        const fallbackInput = buildInputWithHistory(safeInput, options.threadHistory);
        input = fallbackInput;
        return await createInteraction({
          apiKey: options.apiKey,
          model: options.model,
          input: fallbackInput,
          systemInstruction: safeSystemInstruction,
          tools: activeTools,
          previousInteractionId: null,
          signal: options.signal,
          onText: options.onText,
        });
      }

      // High demand / rate limit auto-retry
      if (attempt < MAX_AUTO_RETRIES && isRetryableError(error)) {
        const delayMs = 1500 * Math.pow(2, attempt) + Math.floor(Math.random() * 500);
        const reason =
          error instanceof AdvisorError && error.status === 429
            ? "Rate limit or high traffic detected"
            : "Google Gemini is experiencing high demand";
        const message = `${reason}. Auto-retrying (${attempt + 1}/${MAX_AUTO_RETRIES}) in ${Math.round(delayMs / 1000)}s…`;

        options.onRetry?.({
          attempt: attempt + 1,
          maxAttempts: MAX_AUTO_RETRIES,
          delayMs,
          message,
        });

        await delayWithSignal(delayMs, options.signal);
        return await sendWithRetry(round, attempt + 1);
      }

      throw error;
    }
  };

  for (let round = 0; round < MAX_TOOL_ROUNDS; round += 1) {
    const outcome = await sendWithRetry(round);
    text = outcome.text;
    if (outcome.interactionId) interactionId = outcome.interactionId;

    if (outcome.calls.length === 0) {
      return {
        text,
        interactionId,
        traces,
        restarted,
        proposedAction,
        webSources: webSources.length > 0 ? webSources : undefined,
        savedMemories: savedMemories.length > 0 ? savedMemories : undefined,
        memoriesChanged,
        artifacts: artifacts.length > 0 ? artifacts : undefined,
      };
    }

    for (const call of outcome.calls) {
      options.onToolStart?.({ name: call.name, label: toolLabel(call.name), args: call.args, ok: true, ms: 0 });
    }

    const results = await Promise.all(
      outcome.calls.map(async (call) => {
        const { trace, result } = await runAdvisorTool(options.client, call.name, call.args, {
          threadId: options.threadId,
        });
        traces.push(trace);
        options.onToolEnd?.(trace);
        if (result && typeof result === "object") {
          if (
            call.name === "propose_task" &&
            "staged" in result &&
            (result as { staged?: boolean }).staged &&
            "action" in result
          ) {
            proposedAction = (result as { action: ProposedAction }).action;
          }
          if (
            call.name === "search_web" &&
            "sources" in result &&
            Array.isArray((result as { sources?: unknown }).sources)
          ) {
            const items = (result as { sources: AdvisorWebSource[] }).sources;
            for (const s of items) {
              if (s.url && !webSources.some((existing) => existing.url === s.url)) {
                webSources.push(s);
              }
            }
          }
          if (call.name === "save_memory" && "saved" in result && (result as { saved?: boolean }).saved) {
            memoriesChanged = true;
            const mem = (result as { memory?: { content?: string } }).memory;
            if (mem?.content) savedMemories.push(mem.content);
          }
          if (call.name === "forget_memory" && "removed" in result && (result as { removed?: boolean }).removed) {
            memoriesChanged = true;
          }
          if (
            call.name === "create_document" &&
            "created" in result &&
            (result as { created?: boolean }).created &&
            "artifact" in result
          ) {
            const art = (result as { artifact?: AdvisorArtifact }).artifact;
            if (art) artifacts.push(art);
          }
        }
        return {
          type: "function_result" as const,
          name: call.name,
          call_id: call.id,
          result: [{ type: "text" as const, text: JSON.stringify(result) }],
        };
      }),
    );

    input = results;
  }

  return {
    text: text || "I went a few rounds deep on data and ran out of room. Ask me something narrower?",
    interactionId,
    traces,
    restarted,
    proposedAction,
    webSources: webSources.length > 0 ? webSources : undefined,
    savedMemories: savedMemories.length > 0 ? savedMemories : undefined,
    memoriesChanged,
    artifacts: artifacts.length > 0 ? artifacts : undefined,
  };
}

/** Cheap key check: one tiny interaction, no tools. */
export async function verifyApiKey(apiKey: string, model: string): Promise<void> {
  const response = await fetch(ENDPOINT, {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
    body: JSON.stringify({ model, input: "Reply with the single word: ready" }),
  });
  if (!response.ok) throw friendlyError(response.status, await response.text().catch(() => ""));
}
