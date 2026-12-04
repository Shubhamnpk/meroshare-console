import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import {
  ArrowUp,
  BarChart2,
  Check,
  Compass,
  Copy,
  Cpu,
  Globe,
  History,
  KeyRound,
  Layers,
  Loader2,
  Mic,
  MicOff,
  PanelLeftClose,
  PanelLeftOpen,
  PieChart,
  Plus,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Square,
  Trash2,
  TrendingUp,
  Volume2,
  VolumeX,
} from "lucide-react";
import { AdvisorMarkdown } from "@/components/ai/advisor-markdown";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { usePrefs, useSettings } from "@/lib/prefs";
import { enrichedPortfolioQuery } from "@/lib/queries";
import type { EnrichedPortfolio } from "@/lib/nepse/types";
import { portfolioContext } from "@/lib/ai/context";
import { buildSystemPrompt } from "@/lib/ai/system-prompt";
import { ADVISOR_MODELS, AdvisorError, runAdvisorTurn } from "@/lib/ai/gemini";
import {
  isSpeechRecognitionSupported,
  isSpeechSupported,
  speakMessage,
  startSpeechToText,
  stopSpeaking,
} from "@/lib/ai/speech";
import {
  clearAllThreads,
  deleteMessage,
  deleteThread,
  listThreads,
  loadThread,
  newId,
  newThread,
  saveThread,
  type AdvisorMessage,
  type AdvisorThread,
  type AdvisorThreadSummary,
  type AdvisorToolChip,
  type ProposedAction,
} from "@/lib/ai/chat-store";
import { appendGlobalTxns, deleteGlobalTxn, loadGlobalTxns, updateGlobalTxn } from "@/lib/world/store";
import type { GlobalTxn, GlobalTxnSide } from "@/lib/world/import";
import { cn } from "@/lib/utils";

interface SuggestionItem {
  icon: typeof Sparkles;
  label: string;
  category: "Analytics & Risk" | "Technical" | "Global & Foreign" | "Market & IPO";
}

const SUGGESTIONS: SuggestionItem[] = [
  {
    icon: PieChart,
    label: "Analyze my portfolio risk & concentration",
    category: "Analytics & Risk",
  },
  {
    icon: Globe,
    label: "Show my global stocks & live valuations",
    category: "Global & Foreign",
  },
  {
    icon: Plus,
    label: "Add 10 shares of Apple (AAPL) at $230 to my global portfolio",
    category: "Global & Foreign",
  },
  {
    icon: BarChart2,
    label: "Run technical analysis on NABIL (RSI & Moving Averages)",
    category: "Technical",
  },
  {
    icon: Layers,
    label: "Compare NABIL and GBIME fundamentals and valuation",
    category: "Technical",
  },
  {
    icon: Compass,
    label: "Which sector has the highest momentum in NEPSE today?",
    category: "Market & IPO",
  },
];

function formatTimeAgo(timestamp: number): string {
  const diffMs = Date.now() - timestamp;
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(timestamp).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function groupThreads(threads: AdvisorThreadSummary[]) {
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const yesterdayStart = todayStart - 86_400_000;
  const weekStart = todayStart - 6 * 86_400_000;

  const groups: { label: string; items: AdvisorThreadSummary[] }[] = [
    { label: "Today", items: [] },
    { label: "Yesterday", items: [] },
    { label: "Previous 7 days", items: [] },
    { label: "Older", items: [] },
  ];

  for (const t of threads) {
    if (t.updatedAt >= todayStart) groups[0]!.items.push(t);
    else if (t.updatedAt >= yesterdayStart) groups[1]!.items.push(t);
    else if (t.updatedAt >= weekStart) groups[2]!.items.push(t);
    else groups[3]!.items.push(t);
  }

  return groups.filter((g) => g.items.length > 0);
}

/** Parses :::options ... ::: blocks into structured clickable choices */
function extractOptions(text: string): { cleanText: string; options: string[] } {
  const match = /:::options([\s\S]*?)(:::|$)/.exec(text);
  if (!match) return { cleanText: text, options: [] };

  const cleanText = text.replace(/:::options[\s\S]*?(:::|$)/, "").trim();
  const rawList = match[1] || "";
  const options = rawList
    .split(/\r?\n/)
    .map((line) => line.replace(/^[-*+]\s+/, "").trim())
    .filter(Boolean);

  return { cleanText, options };
}

function ToolChips({ tools, live }: { tools: AdvisorToolChip[]; live?: boolean }) {
  if (tools.length === 0) return null;
  return (
    <div className="mt-2.5 flex flex-wrap gap-1.5">
      {tools.map((tool, index) => (
        <span
          key={`${tool.name}-${index}`}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[0.68rem] font-medium transition-colors",
            live && !tool.ms
              ? "border-primary/30 bg-primary/10 text-primary"
              : tool.ok
                ? "border-border/60 bg-muted/40 text-muted-foreground"
                : "border-warning/30 bg-warning/10 text-warning",
          )}
        >
          {live && !tool.ms ? (
            <Loader2 className="size-2.5 animate-spin" aria-hidden />
          ) : tool.ok ? (
            <Check className="size-2.5 text-gain" aria-hidden />
          ) : (
            <span aria-hidden>!</span>
          )}
          <span>{tool.label}</span>
          {tool.ms ? <span className="opacity-60">· {tool.ms}ms</span> : null}
        </span>
      ))}
    </div>
  );
}

/** Human-in-the-loop task confirmation card */
function ActionConfirmationCard({
  action,
  onConfirm,
  onCancel,
}: {
  action: ProposedAction;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const isPending = action.status === "pending";
  const isConfirmed = action.status === "confirmed";
  const isCancelled = action.status === "cancelled";

  return (
    <div
      className={cn(
        "mt-3.5 overflow-hidden rounded-2xl border p-4 shadow-xs transition-all",
        isPending
          ? "border-primary/40 bg-primary/5"
          : isConfirmed
            ? "border-gain/40 bg-gain/5"
            : "border-border/60 bg-muted/20 opacity-70",
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span
            className={cn(
              "flex size-7 items-center justify-center rounded-lg text-xs font-bold",
              isPending
                ? "bg-primary/20 text-primary"
                : isConfirmed
                  ? "bg-gain/20 text-gain"
                  : "bg-muted text-muted-foreground",
            )}
          >
            {action.market === "Global" ? <Globe className="size-4" /> : <Layers className="size-4" />}
          </span>
          <div>
            <p className="text-xs font-semibold text-foreground">{action.title}</p>
            <p className="text-[0.66rem] text-muted-foreground">{action.market} Portfolio Action</p>
          </div>
        </div>

        <span
          className={cn(
            "rounded-full px-2 py-0.5 text-[0.62rem] font-semibold uppercase tracking-wider",
            isPending
              ? "bg-amber-500/15 text-amber-600 dark:text-amber-400"
              : isConfirmed
                ? "bg-gain/15 text-gain"
                : "bg-muted text-muted-foreground",
          )}
        >
          {isPending ? "Requires Confirmation" : isConfirmed ? "✓ Confirmed" : "✕ Cancelled"}
        </span>
      </div>

      <p className="mt-2 text-xs leading-relaxed text-foreground/90">{action.summary}</p>

      {/* Structured details */}
      <div className="mt-2.5 grid grid-cols-2 gap-2 rounded-xl border border-border/50 bg-background/60 p-2.5 text-xs sm:grid-cols-4">
        <div>
          <span className="text-[0.65rem] text-muted-foreground uppercase">Symbol</span>
          <p className="font-mono font-semibold">{action.symbol}</p>
        </div>
        {action.quantity != null ? (
          <div>
            <span className="text-[0.65rem] text-muted-foreground uppercase">Quantity</span>
            <p className="font-mono font-semibold">{action.quantity}</p>
          </div>
        ) : null}
        {action.price != null ? (
          <div>
            <span className="text-[0.65rem] text-muted-foreground uppercase">Price</span>
            <p className="font-mono font-semibold">
              {action.currency || "USD"} {action.price}
            </p>
          </div>
        ) : null}
        {action.date ? (
          <div>
            <span className="text-[0.65rem] text-muted-foreground uppercase">Date</span>
            <p className="font-mono text-[0.7rem]">{action.date}</p>
          </div>
        ) : null}
      </div>

      {isPending ? (
        <div className="mt-3 flex items-center justify-end gap-2 border-t border-border/40 pt-2.5">
          <Button size="sm" variant="outline" className="h-7 text-xs" onClick={onCancel}>
            Cancel
          </Button>
          <Button
            size="sm"
            className="h-7 gap-1.5 bg-gain text-gain-foreground hover:bg-gain/90 text-xs font-semibold"
            onClick={onConfirm}
          >
            <Check className="size-3.5" />
            Confirm & Apply
          </Button>
        </div>
      ) : isConfirmed ? (
        <div className="mt-2.5 flex items-center gap-1.5 text-[0.68rem] text-gain font-medium">
          <Check className="size-3" />
          <span>Applied to your portfolio on this device.</span>
        </div>
      ) : null}
    </div>
  );
}

function MessageBubble({
  message,
  isSpeaking,
  onToggleSpeak,
  onRetry,
  onDelete,
  onSelectOption,
  onConfirmAction,
  onCancelAction,
}: {
  message: AdvisorMessage;
  isSpeaking: boolean;
  onToggleSpeak: () => void;
  onRetry: () => void;
  onDelete: () => void;
  onSelectOption: (option: string) => void;
  onConfirmAction: () => void;
  onCancelAction: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const speechSupported = useMemo(() => isSpeechSupported(), []);
  const { cleanText, options } = useMemo(() => extractOptions(message.text), [message.text]);

  const copyText = () => {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      void navigator.clipboard.writeText(cleanText || message.text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  if (message.role === "user") {
    return (
      <div className="group flex justify-end items-center gap-1.5">
        <button
          type="button"
          onClick={onDelete}
          className="rounded p-1 text-muted-foreground/40 opacity-0 transition-opacity hover:text-destructive group-hover:opacity-100"
          title="Delete message"
          aria-label="Delete message"
        >
          <Trash2 className="size-3.5" />
        </button>
        <div className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-sm bg-primary px-4 py-2.5 text-sm leading-relaxed text-primary-foreground shadow-sm">
          {message.text}
        </div>
      </div>
    );
  }

  return (
    <div className="group relative space-y-1">
      <div
        className={cn(
          "relative rounded-2xl rounded-bl-sm border px-4 py-3.5 shadow-sm transition-colors",
          message.error ? "border-warning/40 bg-warning/5" : "border-border/60 bg-card/90",
        )}
      >
        <AdvisorMarkdown text={cleanText} />

        {/* Action Confirmation Card if task was proposed */}
        {message.action ? (
          <ActionConfirmationCard action={message.action} onConfirm={onConfirmAction} onCancel={onCancelAction} />
        ) : null}

        {/* Interactive Options for Questions */}
        {options.length > 0 ? (
          <div className="mt-3.5 space-y-2 border-t border-border/40 pt-3">
            <p className="text-[0.68rem] font-semibold uppercase tracking-wider text-muted-foreground/80">
              Suggested Answers (tap to choose or type custom below):
            </p>
            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              {options.map((option, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => onSelectOption(option)}
                  className="flex items-center gap-2 rounded-xl border border-primary/25 bg-primary/5 px-3 py-2 text-left text-xs font-medium text-foreground transition-all hover:border-primary/60 hover:bg-primary/10 active:scale-[0.98]"
                >
                  <span className="flex size-4.5 shrink-0 items-center justify-center rounded-full bg-primary/20 text-[0.62rem] font-bold text-primary">
                    {String.fromCharCode(65 + idx)}
                  </span>
                  <span className="flex-1 leading-snug">{option}</span>
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {/* Action Toolbar */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border/40 pt-2 text-[0.68rem] text-muted-foreground">
          <span className="font-mono">
            {new Date(message.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
          </span>

          <div className="flex items-center gap-1.5">
            {message.error ? (
              <button
                type="button"
                onClick={onRetry}
                className="inline-flex items-center gap-1 rounded bg-warning/15 px-2 py-0.5 font-semibold text-warning transition-colors hover:bg-warning/25"
                title="Retry this prompt"
              >
                <RotateCcw className="size-3" />
                <span>Retry</span>
              </button>
            ) : null}

            {speechSupported && !message.error ? (
              <button
                type="button"
                onClick={onToggleSpeak}
                className={cn(
                  "inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-medium transition-colors hover:bg-muted hover:text-foreground",
                  isSpeaking && "bg-primary/10 text-primary font-semibold",
                )}
                title={isSpeaking ? "Stop listening" : "Read aloud (Text to speech)"}
              >
                {isSpeaking ? (
                  <>
                    <VolumeX className="size-3 text-primary animate-pulse" />
                    <span>Stop</span>
                  </>
                ) : (
                  <>
                    <Volume2 className="size-3" />
                    <span>Listen</span>
                  </>
                )}
              </button>
            ) : null}

            <button
              type="button"
              onClick={copyText}
              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-medium transition-colors hover:bg-muted hover:text-foreground"
              title="Copy message"
            >
              {copied ? <Check className="size-3 text-gain" /> : <Copy className="size-3" />}
              <span>{copied ? "Copied" : "Copy"}</span>
            </button>

            <button
              type="button"
              onClick={onDelete}
              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-medium text-muted-foreground/60 transition-colors hover:bg-muted hover:text-destructive"
              title="Delete message"
              aria-label="Delete message"
            >
              <Trash2 className="size-3" />
            </button>
          </div>
        </div>
      </div>
      {message.tools?.length ? <ToolChips tools={message.tools} /> : null}
    </div>
  );
}

export function AdvisorChat({ userName }: { userName: string }) {
  const { aiApiKey, aiModel, setAiModel } = useSettings();
  const { toggleWatchlist, removeFromWatchlist } = usePrefs();
  const queryClient = useQueryClient();

  const [thread, setThread] = useState<AdvisorThread>(() => loadThread());
  const [threads, setThreads] = useState<AdvisorThreadSummary[]>(() => listThreads());
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);

  const [input, setInput] = useState("");
  const [isListening, setIsListening] = useState(false);
  const [streamText, setStreamText] = useState<string | null>(null);
  const [streamTools, setStreamTools] = useState<AdvisorToolChip[]>([]);
  const [retryNotice, setRetryNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lastUserPrompt, setLastUserPrompt] = useState<string>("");
  const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const stopListeningRef = useRef<(() => void) | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const stickToBottom = useRef(true);

  const speechRecognitionSupported = useMemo(() => isSpeechRecognitionSupported(), []);

  const refreshThreads = useCallback(() => {
    setThreads(listThreads());
  }, []);

  // Save changes to current thread
  useEffect(() => {
    saveThread(thread);
    refreshThreads();
  }, [thread, refreshThreads]);

  // Stop speaking and listening on unmount
  useEffect(() => {
    return () => {
      stopSpeaking();
      stopListeningRef.current?.();
    };
  }, []);

  const streaming = streamText !== null;

  // Auto-scroll to bottom if user is already near bottom
  useEffect(() => {
    const element = listRef.current;
    if (!element || !stickToBottom.current) return;
    element.scrollTop = element.scrollHeight;
  }, [thread.messages.length, streamText, streamTools.length, retryNotice]);

  const onScroll = () => {
    const element = listRef.current;
    if (!element) return;
    stickToBottom.current = element.scrollHeight - element.scrollTop - element.clientHeight < 120;
  };

  const resize = () => {
    const element = textareaRef.current;
    if (!element) return;
    element.style.height = "auto";
    element.style.height = `${Math.min(element.scrollHeight, 160)}px`;
  };

  const switchThread = (id: string) => {
    if (streaming) return;
    stopSpeaking();
    stopListeningRef.current?.();
    setIsListening(false);
    setSpeakingMessageId(null);
    const loaded = loadThread(id);
    setThread(loaded);
    setStreamText(null);
    setStreamTools([]);
    setRetryNotice(null);
    setError(null);
    setInput("");
    setMobileDrawerOpen(false);
  };

  const handleNewChat = () => {
    if (streaming) abortRef.current?.abort();
    stopSpeaking();
    stopListeningRef.current?.();
    setIsListening(false);
    setSpeakingMessageId(null);
    const fresh = newThread();
    saveThread(fresh);
    setThread(fresh);
    refreshThreads();
    setStreamText(null);
    setStreamTools([]);
    setRetryNotice(null);
    setError(null);
    setInput("");
    setMobileDrawerOpen(false);
  };

  const handleDeleteThread = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    stopSpeaking();
    setSpeakingMessageId(null);
    const nextThread = deleteThread(id);
    if (thread.id === id) {
      setThread(nextThread);
    }
    refreshThreads();
  };

  const handleDeleteMessage = (messageId: string) => {
    stopSpeaking();
    setSpeakingMessageId(null);
    const updated = deleteMessage(thread.id, messageId);
    if (updated) {
      setThread({ ...updated });
    } else {
      setThread((prev) => ({
        ...prev,
        messages: prev.messages.filter((m) => m.id !== messageId),
      }));
    }
    refreshThreads();
  };

  const handleConfirmAction = (messageId: string, action: ProposedAction) => {
    try {
      const isGlobalTxn = action.actionType.endsWith("_GLOBAL_TXN");
      if (isGlobalTxn !== (action.market === "Global")) {
        throw new Error("Action does not match its market.");
      }
      if (action.actionType === "ADD_GLOBAL_TXN") {
        const newTxn: GlobalTxn = {
          id: `sarathi_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          date: action.date || new Date().toISOString().split("T")[0]!,
          symbol: action.symbol.toUpperCase(),
          name: action.name || action.symbol.toUpperCase(),
          isin: "",
          side: (action.side as GlobalTxnSide) || "BUY",
          qty: Number(action.quantity || 1),
          price: Number(action.price || 0),
          currency: (action.currency || "USD").toUpperCase(),
          costNative: Number(action.quantity || 1) * Number(action.price || 0),
          costGbp: null,
          feesGbp: 0,
          resultGbp: null,
          notes: action.notes || "Added via Sarathi",
          source: "standard",
        };
        appendGlobalTxns([newTxn]);
      } else if (action.actionType === "EDIT_GLOBAL_TXN") {
        if (action.txnId) {
          const patch: Partial<Pick<GlobalTxn, "qty" | "price" | "date" | "notes">> = {};
          if (action.quantity != null) patch.qty = Number(action.quantity);
          if (action.price != null) patch.price = Number(action.price);
          if (action.date) patch.date = action.date;
          if (action.notes) patch.notes = action.notes;
          updateGlobalTxn(action.txnId, patch);
        }
      } else if (action.actionType === "DELETE_GLOBAL_TXN") {
        if (action.txnId) {
          deleteGlobalTxn(action.txnId);
        } else if (action.symbol) {
          const all = loadGlobalTxns();
          const target = all.find((t) => t.symbol.toUpperCase() === action.symbol.toUpperCase());
          if (target) deleteGlobalTxn(target.id);
        }
      } else if (action.actionType === "WATCHLIST_ADD") {
        toggleWatchlist(action.symbol.toUpperCase());
      } else if (action.actionType === "WATCHLIST_REMOVE") {
        removeFromWatchlist(action.symbol.toUpperCase());
      }

      void queryClient.invalidateQueries({ queryKey: ["global-valuation"] });

      setThread((prev) => ({
        ...prev,
        messages: prev.messages.map((m) =>
          m.id === messageId && m.action
            ? { ...m, action: { ...m.action, status: "confirmed", executedAt: Date.now() } }
            : m,
        ),
      }));
    } catch {
      // ignore
    }
  };

  const handleCancelAction = (messageId: string) => {
    setThread((prev) => ({
      ...prev,
      messages: prev.messages.map((m) =>
        m.id === messageId && m.action ? { ...m, action: { ...m.action, status: "cancelled" } } : m,
      ),
    }));
  };

  const handleClearAll = () => {
    if (streaming) abortRef.current?.abort();
    stopSpeaking();
    setSpeakingMessageId(null);
    const fresh = clearAllThreads();
    setThread(fresh);
    refreshThreads();
    setMobileDrawerOpen(false);
  };

  const handleToggleSpeak = (messageId: string, text: string) => {
    if (speakingMessageId === messageId) {
      stopSpeaking();
      setSpeakingMessageId(null);
    } else {
      speakMessage(
        text,
        () => setSpeakingMessageId(messageId),
        () => setSpeakingMessageId(null),
        () => setSpeakingMessageId(null),
      );
    }
  };

  // Speech to text toggle
  const toggleSpeechToText = () => {
    if (isListening) {
      stopListeningRef.current?.();
      stopListeningRef.current = null;
      setIsListening(false);
      return;
    }

    const cancel = startSpeechToText({
      onResult: (transcript) => {
        setInput((prev) => {
          const trimmed = prev.trim();
          return trimmed ? `${trimmed} ${transcript}` : transcript;
        });
        resize();
      },
      onError: (err) => {
        setError(err);
        setIsListening(false);
        stopListeningRef.current = null;
      },
      onEnd: () => {
        setIsListening(false);
        stopListeningRef.current = null;
      },
    });

    stopListeningRef.current = cancel;
    setIsListening(true);
  };

  const send = useCallback(
    async (raw: string) => {
      const text = raw.trim();
      if (!text || streaming) return;
      if (!aiApiKey) {
        setError("Add your Google Gemini API key in Settings → Advanced to start.");
        return;
      }

      stopSpeaking();
      if (isListening) {
        stopListeningRef.current?.();
        stopListeningRef.current = null;
        setIsListening(false);
      }
      setSpeakingMessageId(null);
      setLastUserPrompt(text);

      const userMessage: AdvisorMessage = { id: newId(), role: "user", text, createdAt: Date.now() };
      const base: AdvisorThread = {
        ...thread,
        messages: [...thread.messages, userMessage],
        updatedAt: Date.now(),
      };
      setThread(base);
      setInput("");
      setError(null);
      setRetryNotice(null);
      setStreamText("");
      setStreamTools([]);
      stickToBottom.current = true;
      requestAnimationFrame(() => {
        if (textareaRef.current) textareaRef.current.style.height = "auto";
      });

      const controller = new AbortController();
      abortRef.current = controller;

      const cached = queryClient.getQueryData<EnrichedPortfolio>(enrichedPortfolioQuery().queryKey);
      const systemInstruction = buildSystemPrompt({ userName, portfolioContext: portfolioContext(cached) });

      let buffer = "";
      let frame = 0;
      const push = (delta: string) => {
        buffer += delta;
        if (frame) return;
        frame = requestAnimationFrame(() => {
          frame = 0;
          setStreamText(buffer);
        });
      };

      const commit = (message: AdvisorMessage, interactionId: string | null) => {
        setThread((previous) => {
          const next: AdvisorThread = {
            ...previous,
            interactionId,
            updatedAt: Date.now(),
            messages: [...previous.messages, message],
          };
          return next;
        });
      };

      try {
        const result = await runAdvisorTurn({
          apiKey: aiApiKey,
          model: aiModel,
          client: queryClient,
          input: text,
          systemInstruction,
          previousInteractionId: thread.interactionId,
          signal: controller.signal,
          onText: push,
          onRetry: (notice) => {
            setRetryNotice(notice.message);
          },
          onToolStart: (trace) => {
            setStreamTools((previous) => [...previous, { name: trace.name, label: trace.label, ok: true, ms: 0 }]);
          },
          onToolEnd: (trace) => {
            setStreamTools((previous) => {
              const index = previous.map((tool) => tool.name).lastIndexOf(trace.name);
              if (index < 0) return [...previous, { name: trace.name, label: trace.label, ok: trace.ok, ms: trace.ms }];
              const next = [...previous];
              next[index] = { name: trace.name, label: trace.label, ok: trace.ok, ms: trace.ms };
              return next;
            });
          },
        });

        if (frame) cancelAnimationFrame(frame);
        const finalText = result.text || buffer;
        commit(
          {
            id: newId(),
            role: "assistant",
            text: finalText || "I could not formulate an answer. Please try again or rephrase.",
            createdAt: Date.now(),
            tools: result.traces.length
              ? result.traces.map((trace) => ({
                  name: trace.name,
                  label: trace.label,
                  ok: trace.ok,
                  ms: trace.ms,
                }))
              : undefined,
            action: result.proposedAction,
          },
          result.interactionId,
        );
      } catch (caught) {
        if (frame) cancelAnimationFrame(frame);
        const aborted = caught instanceof DOMException && caught.name === "AbortError";
        if (aborted) {
          if (buffer.trim()) {
            commit({ id: newId(), role: "assistant", text: buffer, createdAt: Date.now() }, thread.interactionId);
          }
        } else {
          const message =
            caught instanceof AdvisorError
              ? caught.message
              : "Connection to Google Gemini was interrupted. Please check your network and retry.";
          setError(message);
          commit(
            { id: newId(), role: "assistant", text: message, createdAt: Date.now(), error: true },
            thread.interactionId,
          );
        }
      } finally {
        setStreamText(null);
        setStreamTools([]);
        setRetryNotice(null);
        abortRef.current = null;
      }
    },
    [aiApiKey, aiModel, isListening, queryClient, streaming, thread, userName],
  );

  const stop = () => {
    abortRef.current?.abort();
  };

  const handleRetryLast = (promptToRetry?: string) => {
    if (streaming) return;
    const targetPrompt =
      promptToRetry || lastUserPrompt || [...thread.messages].reverse().find((m) => m.role === "user")?.text;

    if (!targetPrompt) return;

    setThread((prev) => {
      const msgs = [...prev.messages];
      if (msgs.length > 0 && msgs[msgs.length - 1]?.error) {
        msgs.pop();
        if (msgs.length > 0 && msgs[msgs.length - 1]?.role === "user") {
          msgs.pop();
        }
      }
      return { ...prev, messages: msgs };
    });

    setError(null);
    setRetryNotice(null);
    void send(targetPrompt);
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void send(input);
    }
  };

  const empty = thread.messages.length === 0 && !streaming;
  const threadGroups = useMemo(() => groupThreads(threads), [threads]);

  // Render the History List
  const renderHistoryList = () => (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b border-border/60 p-3">
        <div className="flex items-center gap-2">
          <History className="size-4 text-primary" />
          <span className="font-display text-sm font-semibold">Conversations</span>
          <span className="rounded-full bg-muted px-1.5 py-0.2 text-[0.68rem] font-medium text-muted-foreground">
            {threads.length}
          </span>
        </div>
        <Button size="sm" variant="outline" className="h-7 gap-1 px-2 text-xs" onClick={handleNewChat}>
          <Plus className="size-3" />
          New
        </Button>
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto p-2">
        {threadGroups.length === 0 ? (
          <div className="py-8 text-center text-xs text-muted-foreground">No saved conversations yet.</div>
        ) : (
          threadGroups.map((group) => (
            <div key={group.label} className="space-y-1">
              <p className="px-2 text-[0.68rem] font-semibold uppercase tracking-wider text-muted-foreground/70">
                {group.label}
              </p>
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const active = item.id === thread.id;
                  return (
                    <div
                      key={item.id}
                      onClick={() => switchThread(item.id)}
                      className={cn(
                        "group flex cursor-pointer items-center justify-between rounded-xl px-2.5 py-2 text-xs transition-colors",
                        active
                          ? "border border-primary/30 bg-primary/10 font-medium text-primary"
                          : "text-foreground/80 hover:bg-muted/60 hover:text-foreground",
                      )}
                    >
                      <div className="min-w-0 flex-1 pr-2">
                        <p className="truncate text-xs">{item.title}</p>
                        <p className="truncate text-[0.66rem] text-muted-foreground/70">
                          {formatTimeAgo(item.updatedAt)} · {item.messageCount} msg{item.messageCount === 1 ? "" : "s"}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => handleDeleteThread(item.id, e)}
                        className="rounded p-1 text-muted-foreground/40 opacity-0 transition-opacity hover:text-destructive group-hover:opacity-100"
                        title="Delete chat"
                        aria-label="Delete chat"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          ))
        )}
      </div>

      {threads.length > 1 ? (
        <div className="border-t border-border/60 p-2">
          <Button
            variant="ghost"
            size="sm"
            className="w-full justify-start gap-1.5 text-xs text-muted-foreground hover:text-destructive"
            onClick={handleClearAll}
          >
            <Trash2 className="size-3.5" />
            Clear all chats
          </Button>
        </div>
      ) : null}
    </div>
  );

  return (
    <div className="flex h-[calc(100dvh-9.5rem)] gap-4 lg:h-[calc(100dvh-7rem)]">
      {/* Desktop History Sidebar (collapsible) */}
      {sidebarOpen ? (
        <aside className="hidden w-64 shrink-0 flex-col rounded-2xl border border-border/60 bg-card/60 shadow-sm md:flex">
          {renderHistoryList()}
        </aside>
      ) : null}

      {/* Mobile Drawer for Conversation History */}
      <Sheet open={mobileDrawerOpen} onOpenChange={setMobileDrawerOpen}>
        <SheetContent side="left" className="w-[85vw] max-w-sm p-0">
          <SheetHeader className="sr-only">
            <SheetTitle>Conversations History</SheetTitle>
            <SheetDescription>Switch or manage past chat sessions</SheetDescription>
          </SheetHeader>
          {renderHistoryList()}
        </SheetContent>
      </Sheet>

      {/* Main Chat Pane */}
      <div className="flex flex-1 flex-col overflow-hidden">
        {/* Clean Header Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3">
          <div className="flex items-center gap-2.5">
            {/* Toggle history sidebar on desktop, open drawer on mobile */}
            <Button
              variant="outline"
              size="icon"
              className="size-9 rounded-xl md:hidden"
              onClick={() => setMobileDrawerOpen(true)}
              title="Chat history"
              aria-label="Open chat history"
            >
              <History className="size-4" />
            </Button>
            <Button
              variant="outline"
              size="icon"
              className="hidden size-9 rounded-xl md:inline-flex"
              onClick={() => setSidebarOpen((v) => !v)}
              title={sidebarOpen ? "Hide history" : "Show history"}
              aria-label="Toggle history sidebar"
            >
              {sidebarOpen ? <PanelLeftClose className="size-4" /> : <PanelLeftOpen className="size-4" />}
            </Button>

            <span className="flex size-9 items-center justify-center rounded-xl border border-primary/20 bg-primary/10 text-primary">
              <Sparkles className="size-4" aria-hidden />
            </span>
            <div>
              <h1 className="flex items-center gap-2 font-display text-lg font-bold tracking-tight">
                Sarathi
                <span className="font-normal text-muted-foreground/80">सारथी</span>
                <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[0.62rem] font-semibold uppercase tracking-wider text-primary">
                  AI Advisor
                </span>
              </h1>
              <p className="text-[0.7rem] text-muted-foreground">NEPSE & Global Stocks Navigator</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" className="gap-1.5 rounded-xl" onClick={handleNewChat}>
              <Plus className="size-3.5" aria-hidden />
              New chat
            </Button>
          </div>
        </div>

        {/* Message Thread Container */}
        <div
          ref={listRef}
          onScroll={onScroll}
          className="flex-1 overflow-y-auto overscroll-contain rounded-2xl border border-border/60 bg-card/40 px-3 py-4 sm:px-5"
        >
          {empty ? (
            <div className="mx-auto flex h-full max-w-2xl flex-col items-center justify-center gap-5 text-center">
              <span className="flex size-14 items-center justify-center rounded-2xl border border-primary/20 bg-primary/10 text-primary shadow-sm">
                <Sparkles className="size-6" aria-hidden />
              </span>
              <div className="space-y-1.5">
                <p className="font-display text-xl font-bold tracking-tight">
                  Namaste{userName ? `, ${userName.split(" ")[0]}` : ""} 🙏
                </p>
                <p className="mx-auto max-w-lg text-xs leading-relaxed text-muted-foreground">
                  I am <strong>Sarathi (सारथी)</strong>, your financial navigator for NEPSE & Global Stocks. I analyze
                  your holdings, assess risk, track live foreign valuations, and can perform portfolio updates with your
                  confirmation.
                </p>
              </div>

              <div className="grid w-full gap-2 text-left sm:grid-cols-2">
                {SUGGESTIONS.map((suggestion) => {
                  const Icon = suggestion.icon;
                  return (
                    <button
                      key={suggestion.label}
                      type="button"
                      onClick={() => void send(suggestion.label)}
                      className="group flex flex-col items-start gap-1 rounded-xl border border-border/70 bg-card p-3 text-left transition-all hover:border-primary/50 hover:bg-primary/5 hover:shadow-sm"
                    >
                      <div className="flex w-full items-center justify-between text-[0.66rem] font-semibold uppercase tracking-wider text-muted-foreground">
                        <span>{suggestion.category}</span>
                        <Icon className="size-3.5 text-primary opacity-70 group-hover:opacity-100" />
                      </div>
                      <p className="text-xs font-medium text-foreground/90">{suggestion.label}</p>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="mx-auto max-w-3xl space-y-4">
              {thread.messages.map((message) => (
                <MessageBubble
                  key={message.id}
                  message={message}
                  isSpeaking={speakingMessageId === message.id}
                  onToggleSpeak={() => handleToggleSpeak(message.id, message.text)}
                  onRetry={() => handleRetryLast()}
                  onDelete={() => handleDeleteMessage(message.id)}
                  onSelectOption={(option) => void send(option)}
                  onConfirmAction={() => message.action && handleConfirmAction(message.id, message.action)}
                  onCancelAction={() => handleCancelAction(message.id)}
                />
              ))}

              {streaming ? (
                <div className="space-y-1">
                  <div className="rounded-2xl rounded-bl-sm border border-border/60 bg-card/90 px-4 py-3.5 shadow-sm">
                    {streamText ? (
                      <AdvisorMarkdown text={streamText} />
                    ) : (
                      <span className="flex items-center gap-2 text-xs text-muted-foreground">
                        {retryNotice ? (
                          <>
                            <RefreshCw className="size-3.5 animate-spin text-warning" aria-hidden />
                            <span className="font-medium text-warning">{retryNotice}</span>
                          </>
                        ) : (
                          <>
                            <Loader2 className="size-3.5 animate-spin text-primary" aria-hidden />
                            Consulting market data & analyzing…
                          </>
                        )}
                      </span>
                    )}
                  </div>
                  <ToolChips tools={streamTools} live />
                </div>
              ) : null}
            </div>
          )}
        </div>

        {/* Input Composer & Error Bar */}
        <div className="pt-3">
          {error ? (
            <div className="mb-2 flex items-center justify-between gap-2 rounded-xl border border-warning/30 bg-warning/10 px-3 py-2 text-xs text-warning">
              <div className="flex items-start gap-2 min-w-0 flex-1">
                <KeyRound className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                <span className="truncate">{error}</span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => handleRetryLast()}
                  className="h-6 gap-1 border-warning/40 bg-warning/15 px-2 text-[0.7rem] font-semibold text-warning hover:bg-warning/25"
                >
                  <RotateCcw className="size-3" />
                  Retry
                </Button>
                <Link to="/settings" search={{ tab: "advanced" }} className="font-semibold underline">
                  Settings
                </Link>
              </div>
            </div>
          ) : null}

          {/* Composer Card with integrated Bottom Toolbar */}
          <div className="flex flex-col rounded-2xl border border-border/70 bg-background transition-all focus-within:border-primary/50 focus-within:ring-1 focus-within:ring-primary/20 shadow-sm">
            <textarea
              ref={textareaRef}
              value={input}
              onChange={(event) => {
                setInput(event.target.value);
                resize();
              }}
              onKeyDown={onKeyDown}
              rows={1}
              placeholder={
                isListening
                  ? "Listening to voice input... speak clearly"
                  : aiApiKey
                    ? "Ask Sarathi, analyze NEPSE/Global stocks, or request portfolio updates…"
                    : "Add your Gemini API key in Settings first"
              }
              aria-label="Message Sarathi"
              className={cn(
                "max-h-40 resize-none bg-transparent px-3 py-2.5 text-sm leading-relaxed outline-none placeholder:text-muted-foreground/70",
                isListening && "placeholder:text-primary placeholder:animate-pulse font-medium",
              )}
            />

            {/* Bottom Toolbar inside Composer */}
            <div className="flex items-center justify-between border-t border-border/40 px-2.5 py-1.5 bg-muted/20 rounded-b-2xl">
              <div className="flex items-center gap-2">
                {/* Sleek Model Selector at bottom */}
                <div className="flex items-center gap-1.5 rounded-lg border border-border/60 bg-background/80 px-2 py-0.5 text-xs text-muted-foreground transition-colors hover:text-foreground">
                  <Cpu className="size-3 text-primary shrink-0" aria-hidden />
                  <label htmlFor="chat-bottom-model-select" className="sr-only">
                    Change Model
                  </label>
                  <select
                    id="chat-bottom-model-select"
                    value={aiModel}
                    onChange={(e) => setAiModel(e.target.value)}
                    aria-label="Switch AI model"
                    className="cursor-pointer bg-transparent text-[0.72rem] font-medium text-foreground outline-none"
                  >
                    {ADVISOR_MODELS.map((model) => (
                      <option key={model.id} value={model.id}>
                        {model.label}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Speech to text (Microphone) button */}
                {speechRecognitionSupported ? (
                  <button
                    type="button"
                    onClick={toggleSpeechToText}
                    className={cn(
                      "flex size-7 items-center justify-center rounded-lg text-muted-foreground transition-all hover:bg-muted hover:text-foreground",
                      isListening && "bg-destructive/15 text-destructive animate-pulse ring-2 ring-destructive/30",
                    )}
                    title={isListening ? "Stop listening" : "Speech to text (Voice input)"}
                    aria-label={isListening ? "Stop voice input" : "Start voice input"}
                  >
                    {isListening ? <MicOff className="size-3.5" /> : <Mic className="size-3.5" />}
                  </button>
                ) : null}
              </div>

              <div className="flex items-center gap-2">
                {streaming ? (
                  <Button
                    size="icon"
                    variant="outline"
                    onClick={stop}
                    aria-label="Stop generation"
                    className="size-7 rounded-lg"
                  >
                    <Square className="size-3 fill-current" aria-hidden />
                  </Button>
                ) : (
                  <Button
                    size="icon"
                    onClick={() => void send(input)}
                    disabled={!input.trim() || !aiApiKey}
                    aria-label="Send message"
                    className="size-7 rounded-lg"
                  >
                    <ArrowUp className="size-3.5" aria-hidden />
                  </Button>
                )}
              </div>
            </div>
          </div>

          <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1 px-1 text-[0.66rem] text-muted-foreground/70">
            <span>
              Sarathi reads your real portfolio locally. Tasks require explicit confirmation. Educational only.
            </span>
            <span>Enter to send · Shift+Enter for new line</span>
          </div>
        </div>
      </div>
    </div>
  );
}
