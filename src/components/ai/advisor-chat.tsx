import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowUp,
  BarChart2,
  Brain,
  Check,
  ChevronRight,
  Copy,
  Cpu,
  Download,
  ExternalLink,
  FileText,
  Globe,
  History,
  KeyRound,
  Layers,
  Loader2,
  Mic,
  MicOff,
  PieChart,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  Volume2,
  VolumeX,
} from "lucide-react";
import { AdvisorArtifactPane, ArtifactFormatIcon } from "@/components/ai/advisor-artifact-pane";
import { AdvisorMarkdown } from "@/components/ai/advisor-markdown";
import { AdvisorWorkspaceRail } from "@/components/ai/advisor-workspace-rail";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { usePrefs, useSettings } from "@/lib/prefs";
import { enrichedPortfolioQuery } from "@/lib/queries";
import { formatNpr, formatPercent } from "@/lib/format";
import { downloadArtifactNative } from "@/lib/ai/artifact-export";
import { buildFullAppContext } from "@/lib/ai/context";
import { extractAndSaveAutoMemories } from "@/lib/ai/auto-memory";
import { isValidSymbol, normalizeSafeDate, redactSensitiveData, sanitizeExternalUrl } from "@/lib/ai/security";
import { buildSystemPrompt } from "@/lib/ai/system-prompt";
import { ADVISOR_MODELS, AdvisorError, runAdvisorTurn } from "@/lib/ai/gemini";
import {
  clearMemories,
  deleteMemory,
  listMemories,
  saveMemory,
  updateMemory,
  type AdvisorMemory,
  type MemoryCategory,
} from "@/lib/ai/memory-store";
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
  renameThread,
  saveThread,
  type AdvisorArtifact,
  type AdvisorMessage,
  type AdvisorThread,
  type AdvisorThreadSummary,
  type AdvisorToolChip,
  type AdvisorWebSource,
  type ProposedAction,
} from "@/lib/ai/chat-store";
import { appendGlobalTxns, deleteGlobalTxn, loadGlobalTxns, updateGlobalTxn } from "@/lib/world/store";
import type { GlobalTxn, GlobalTxnSide } from "@/lib/world/import";
import { cn } from "@/lib/utils";

interface SuggestionItem {
  icon: typeof Sparkles;
  label: string;
  forceWeb?: boolean;
}

const SUGGESTIONS: SuggestionItem[] = [
  {
    icon: PieChart,
    label: "Analyze my portfolio risk & diversification",
  },
  {
    icon: Globe,
    label: "Search latest NEPSE & market news updates",
    forceWeb: true,
  },
  {
    icon: BarChart2,
    label: "Run technical analysis on NABIL (RSI & SMAs)",
  },
  {
    icon: Layers,
    label: "Compare NABIL and GBIME fundamentals",
  },
];

const CASUAL_CHAT_RE =
  /^(hi+|hello+|hey+|hii+|namaste|how are you(\s+doing)?|how r u|how's it going|what'?s up|sup|good\s+(morning|afternoon|evening|night)|thanks|thank\s+you|ty|ok|okay|cool|nice|great|bye|goodbye)[!?. ,\u{1F300}-\u{1FAFF}]*$/iu;

const WEB_SEARCH_CUE_RE =
  /\b(news|headline|headlines|latest|recent|update|updates|happening|today|this week|web|internet|google|search|nrb|sebon|rastra bank|monetary policy|budget|rumor|earnings|announcement|news about)\b/i;

function isCasualChat(text: string): boolean {
  return CASUAL_CHAT_RE.test(text.trim());
}

function requestsWebSearch(text: string): boolean {
  return WEB_SEARCH_CUE_RE.test(text);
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
    <div className="mt-2 flex flex-wrap gap-1.5">
      {tools.map((tool, index) => (
        <span
          key={`${tool.name}-${index}`}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[0.66rem] font-medium transition-colors",
            live && !tool.ms
              ? "border-primary/30 bg-primary/10 text-primary"
              : tool.ok
                ? "border-border/50 bg-muted/30 text-muted-foreground"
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
          {tool.ms ? <span className="num opacity-55">· {tool.ms}ms</span> : null}
        </span>
      ))}
    </div>
  );
}

function WebSourcesStrip({ sources }: { sources: AdvisorWebSource[] }) {
  const safeSources = sources
    .map((src) => ({ ...src, safeUrl: sanitizeExternalUrl(src.url) }))
    .filter((src): src is AdvisorWebSource & { safeUrl: string } => src.safeUrl !== null);

  if (safeSources.length === 0) return null;
  return (
    <div className="mt-3 flex flex-wrap items-center gap-1.5 pt-1">
      <span className="inline-flex items-center gap-1 text-[0.65rem] font-medium text-muted-foreground">
        <Globe className="size-3 text-primary" aria-hidden />
        Sources:
      </span>
      {safeSources.slice(0, 5).map((src, idx) => (
        <a
          key={`${src.safeUrl}-${idx}`}
          href={src.safeUrl}
          target="_blank"
          rel="noreferrer noopener"
          className="inline-flex max-w-full items-center gap-1 rounded-full border border-border/60 bg-surface/70 px-2.5 py-0.5 text-[0.68rem] text-foreground/85 transition-colors hover:border-primary/45 hover:text-primary"
        >
          <span className="max-w-[13rem] truncate">{src.source || src.title}</span>
          <ExternalLink className="size-2.5 shrink-0 opacity-60" aria-hidden />
        </a>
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

  return (
    <div
      className={cn(
        "mt-3.5 overflow-hidden rounded-xl border p-3.5 transition-all",
        isPending
          ? "border-primary/35 bg-primary/5"
          : isConfirmed
            ? "border-gain/35 bg-gain/5"
            : "border-border/50 bg-muted/20 opacity-70",
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span
            className={cn(
              "flex size-7 items-center justify-center rounded-lg text-xs font-bold",
              isPending
                ? "bg-primary/15 text-primary"
                : isConfirmed
                  ? "bg-gain/15 text-gain"
                  : "bg-muted text-muted-foreground",
            )}
          >
            {action.market === "Global" ? <Globe className="size-4" /> : <Layers className="size-4" />}
          </span>
          <div>
            <p className="text-xs font-semibold text-foreground">{action.title}</p>
            <p className="text-[0.65rem] text-muted-foreground">{action.market} Portfolio Action</p>
          </div>
        </div>

        <span
          className={cn(
            "rounded-full px-2 py-0.5 text-[0.62rem] font-semibold uppercase tracking-wider",
            isPending
              ? "bg-warning/15 text-warning"
              : isConfirmed
                ? "bg-gain/15 text-gain"
                : "bg-muted text-muted-foreground",
          )}
        >
          {isPending ? "Confirmation required" : isConfirmed ? "Applied" : "Cancelled"}
        </span>
      </div>

      <p className="mt-2 text-xs leading-relaxed text-foreground/90">{action.summary}</p>

      <div className="mt-2.5 grid grid-cols-2 gap-2 rounded-lg border border-border/50 bg-background/60 p-2.5 text-xs sm:grid-cols-4">
        <div>
          <span className="text-[0.62rem] uppercase text-muted-foreground">Symbol</span>
          <p className="font-mono font-semibold">{action.symbol}</p>
        </div>
        {action.quantity != null ? (
          <div>
            <span className="text-[0.62rem] uppercase text-muted-foreground">Quantity</span>
            <p className="num font-mono font-semibold">{action.quantity}</p>
          </div>
        ) : null}
        {action.price != null ? (
          <div>
            <span className="text-[0.62rem] uppercase text-muted-foreground">Price</span>
            <p className="num font-mono font-semibold">
              {action.currency || "USD"} {action.price}
            </p>
          </div>
        ) : null}
        {action.date ? (
          <div>
            <span className="text-[0.62rem] uppercase text-muted-foreground">Date</span>
            <p className="num font-mono text-[0.7rem]">{action.date}</p>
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
            className="h-7 gap-1.5 bg-gain text-xs font-semibold text-gain-foreground hover:bg-gain/90"
            onClick={onConfirm}
          >
            <Check className="size-3.5" />
            Confirm & Apply
          </Button>
        </div>
      ) : isConfirmed ? (
        <div className="mt-2.5 flex items-center gap-1.5 text-[0.68rem] font-medium text-gain">
          <Check className="size-3" />
          <span>Applied to your portfolio on this device.</span>
        </div>
      ) : null}
    </div>
  );
}

function ArtifactCardsStrip({
  artifacts,
  activeArtifactId,
  onOpenArtifact,
}: {
  artifacts: AdvisorArtifact[];
  activeArtifactId?: string | undefined;
  onOpenArtifact: (artifact: AdvisorArtifact) => void;
}) {
  if (artifacts.length === 0) return null;
  return (
    <div className="mt-3 space-y-2">
      {artifacts.map((art) => {
        const isActive = art.id === activeArtifactId;
        return (
          <div
            key={art.id}
            onClick={() => onOpenArtifact(art)}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onOpenArtifact(art);
              }
            }}
            className={cn(
              "group/art flex cursor-pointer items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 transition-all",
              isActive
                ? "border-primary/50 bg-primary/10 shadow-xs"
                : "border-border/70 bg-card/80 hover:border-primary/40 hover:bg-card",
            )}
          >
            <div className="flex min-w-0 items-center gap-3">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-primary/20 bg-primary/10 text-primary">
                <ArtifactFormatIcon format={art.format} className="size-4" />
              </span>
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold text-foreground">{art.title}</p>
                <p className="truncate text-[0.68rem] text-muted-foreground">
                  <span className="font-mono">{art.filename}</span>
                  {art.summary ? ` · ${art.summary}` : ""}
                </p>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1" onClick={(e) => e.stopPropagation()}>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-7 rounded-lg text-muted-foreground hover:text-foreground"
                onClick={() => downloadArtifactNative(art)}
                title={`Download ${art.filename}`}
                aria-label={`Download ${art.filename}`}
              >
                <Download className="size-3.5" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 gap-1 rounded-lg px-2 text-[0.7rem] text-primary"
                onClick={() => onOpenArtifact(art)}
              >
                <span>{isActive ? "Viewing" : "Open"}</span>
                <ChevronRight className="size-3" />
              </Button>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function MessageBubble({
  message,
  isSpeaking,
  activeArtifactId,
  onToggleSpeak,
  onRetry,
  onDelete,
  onSelectOption,
  onOpenMemories,
  onOpenArtifact,
  onConfirmAction,
  onCancelAction,
}: {
  message: AdvisorMessage;
  isSpeaking: boolean;
  activeArtifactId?: string | undefined;
  onToggleSpeak: () => void;
  onRetry: () => void;
  onDelete: () => void;
  onSelectOption: (option: string) => void;
  onOpenMemories: () => void;
  onOpenArtifact: (artifact: AdvisorArtifact) => void;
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
      <div className="group flex items-center justify-end gap-1.5">
        <button
          type="button"
          onClick={onDelete}
          className="rounded p-1 text-muted-foreground/40 opacity-0 transition-opacity hover:text-destructive group-hover:opacity-100"
          title="Delete message"
          aria-label="Delete message"
        >
          <Trash2 className="size-3.5" />
        </button>
        <div className="max-w-[82%] whitespace-pre-wrap rounded-2xl rounded-br-sm bg-primary px-4 py-2.5 text-sm leading-relaxed text-primary-foreground shadow-xs">
          {message.text}
        </div>
      </div>
    );
  }

  return (
    <div className="group flex items-start gap-3">
      <span
        className={cn(
          "mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-xl border",
          message.error
            ? "border-warning/30 bg-warning/10 text-warning"
            : "border-primary/20 bg-primary/10 text-primary",
        )}
        aria-hidden
      >
        <Sparkles className="size-3.5" />
      </span>

      <div className="min-w-0 flex-1 space-y-1">
        <div
          className={cn(
            "transition-colors",
            message.error && "rounded-2xl border border-warning/35 bg-warning/5 px-4 py-3",
          )}
        >
          <AdvisorMarkdown text={cleanText} />

          {message.savedMemories?.length ? (
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {message.savedMemories.map((mem, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={onOpenMemories}
                  className="inline-flex items-center gap-1.5 rounded-full border border-primary/25 bg-primary/10 px-2.5 py-0.5 text-[0.68rem] font-medium text-primary transition-colors hover:bg-primary/15"
                >
                  <Brain className="size-3 shrink-0" aria-hidden />
                  <span className="max-w-[18rem] truncate">Remembered: {mem}</span>
                </button>
              ))}
            </div>
          ) : null}

          {message.sources?.length ? <WebSourcesStrip sources={message.sources} /> : null}

          {message.artifacts?.length ? (
            <ArtifactCardsStrip
              artifacts={message.artifacts}
              activeArtifactId={activeArtifactId}
              onOpenArtifact={onOpenArtifact}
            />
          ) : null}

          {message.action ? (
            <ActionConfirmationCard action={message.action} onConfirm={onConfirmAction} onCancel={onCancelAction} />
          ) : null}

          {options.length > 0 ? (
            <div className="mt-3 flex flex-wrap gap-1.5 pt-1">
              {options.map((option, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => onSelectOption(option)}
                  className="inline-flex items-center gap-1.5 rounded-full border border-primary/25 bg-primary/5 px-3 py-1.5 text-xs font-medium text-foreground transition-all hover:border-primary/55 hover:bg-primary/10 active:scale-[0.98]"
                >
                  <span className="text-[0.65rem] font-bold text-primary">{String.fromCharCode(65 + idx)}</span>
                  <span>{option}</span>
                </button>
              ))}
            </div>
          ) : null}
        </div>

        {message.tools?.length ? <ToolChips tools={message.tools} /> : null}

        {/* Minimal hover-revealed actions */}
        <div
          className={cn(
            "flex items-center gap-1 pt-0.5 text-[0.68rem] text-muted-foreground transition-opacity",
            message.error || isSpeaking ? "opacity-100" : "opacity-0 group-hover:opacity-100 focus-within:opacity-100",
          )}
        >
          <span className="num mr-1 font-mono text-[0.64rem] opacity-70">
            {new Date(message.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
          </span>

          {message.error ? (
            <button
              type="button"
              onClick={onRetry}
              className="inline-flex items-center gap-1 rounded-md bg-warning/15 px-2 py-0.5 font-semibold text-warning transition-colors hover:bg-warning/25"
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
                "inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 transition-colors hover:bg-muted hover:text-foreground",
                isSpeaking && "bg-primary/10 font-medium text-primary",
              )}
              title={isSpeaking ? "Stop listening" : "Read aloud"}
            >
              {isSpeaking ? <VolumeX className="size-3 animate-pulse" /> : <Volume2 className="size-3" />}
              <span>{isSpeaking ? "Stop" : "Listen"}</span>
            </button>
          ) : null}

          <button
            type="button"
            onClick={copyText}
            className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 transition-colors hover:bg-muted hover:text-foreground"
            title="Copy message"
          >
            {copied ? <Check className="size-3 text-gain" /> : <Copy className="size-3" />}
            <span>{copied ? "Copied" : "Copy"}</span>
          </button>

          <button
            type="button"
            onClick={onDelete}
            className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-muted-foreground/60 transition-colors hover:bg-muted hover:text-destructive"
            title="Delete message"
            aria-label="Delete message"
          >
            <Trash2 className="size-3" />
          </button>
        </div>
      </div>
    </div>
  );
}

export function AdvisorChat({ userName }: { userName: string }) {
  const { aiApiKey, aiModel, setAiModel } = useSettings();
  const { watchlist, toggleWatchlist, removeFromWatchlist } = usePrefs();
  const queryClient = useQueryClient();

  const portfolioQuery = useQuery(enrichedPortfolioQuery());
  const portfolioData = portfolioQuery.data;

  const [thread, setThread] = useState<AdvisorThread>(() => loadThread());
  const [threads, setThreads] = useState<AdvisorThreadSummary[]>(() => listThreads());
  const [memories, setMemories] = useState<AdvisorMemory[]>(() => listMemories());

  // On-demand drawer, security dialog, and side-by-side artifact preview pane
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState<"chats" | "memories">("chats");
  const [securityOpen, setSecurityOpen] = useState(false);
  const [activeArtifact, setActiveArtifact] = useState<AdvisorArtifact | null>(null);
  const [artifactExpanded, setArtifactExpanded] = useState(false);
  const [mobileArtifactOpen, setMobileArtifactOpen] = useState(false);

  const [input, setInput] = useState("");
  const [webSearchOn, setWebSearchOn] = useState(false);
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

  const refreshMemories = useCallback(() => {
    setMemories(listMemories());
  }, []);

  useEffect(() => {
    saveThread(thread);
    refreshThreads();
  }, [thread, refreshThreads]);

  useEffect(() => {
    return () => {
      stopSpeaking();
      stopListeningRef.current?.();
    };
  }, []);

  const streaming = streamText !== null;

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

  const openDrawer = (tab: "chats" | "memories") => {
    setDrawerTab(tab);
    setDrawerOpen(true);
  };

  const openArtifact = useCallback((artifact: AdvisorArtifact) => {
    setActiveArtifact(artifact);
    setArtifactExpanded(false);
    if (typeof window !== "undefined" && window.innerWidth < 1024) {
      setMobileArtifactOpen(true);
    }
  }, []);

  const allThreadArtifacts = useMemo(() => thread.messages.flatMap((m) => m.artifacts ?? []), [thread.messages]);

  const switchThread = (id: string) => {
    if (streaming) return;
    stopSpeaking();
    stopListeningRef.current?.();
    setIsListening(false);
    setSpeakingMessageId(null);
    const loaded = loadThread(id);
    setThread(loaded);
    setActiveArtifact(null);
    setMobileArtifactOpen(false);
    setArtifactExpanded(false);
    setStreamText(null);
    setStreamTools([]);
    setRetryNotice(null);
    setError(null);
    setInput("");
    setDrawerOpen(false);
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
    setActiveArtifact(null);
    setMobileArtifactOpen(false);
    setArtifactExpanded(false);
    refreshThreads();
    setStreamText(null);
    setStreamTools([]);
    setRetryNotice(null);
    setError(null);
    setInput("");
    setDrawerOpen(false);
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

  const handleRenameThread = (id: string, title: string) => {
    renameThread(id, title);
    if (thread.id === id) {
      setThread((prev) => ({ ...prev, title }));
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
      const cleanSymbol = action.symbol.trim().toUpperCase();
      if (!isValidSymbol(cleanSymbol)) {
        throw new Error("Invalid ticker symbol.");
      }
      if (action.actionType === "ADD_GLOBAL_TXN") {
        const qty = Number(action.quantity ?? 0);
        const price = Number(action.price ?? -1);
        if (!Number.isFinite(qty) || qty <= 0 || !Number.isFinite(price) || price < 0) {
          throw new Error("Invalid quantity or price.");
        }
        const newTxn: GlobalTxn = {
          id: `sarathi_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          date: normalizeSafeDate(action.date),
          symbol: cleanSymbol,
          name: redactSensitiveData(action.name || cleanSymbol).slice(0, 80),
          isin: "",
          side: action.side === "SELL" ? "SELL" : "BUY",
          qty,
          price,
          currency:
            (action.currency || "USD")
              .toUpperCase()
              .replace(/[^A-Z]/g, "")
              .slice(0, 5) || "USD",
          costNative: qty * price,
          costGbp: null,
          feesGbp: 0,
          resultGbp: null,
          notes: redactSensitiveData(action.notes || "Added via Sarathi").slice(0, 180),
          source: "standard",
        };
        appendGlobalTxns([newTxn]);
      } else if (action.actionType === "EDIT_GLOBAL_TXN") {
        if (action.txnId) {
          const patch: Partial<Pick<GlobalTxn, "qty" | "price" | "date" | "notes">> = {};
          if (action.quantity != null && Number.isFinite(Number(action.quantity)) && Number(action.quantity) > 0) {
            patch.qty = Number(action.quantity);
          }
          if (action.price != null && Number.isFinite(Number(action.price)) && Number(action.price) >= 0) {
            patch.price = Number(action.price);
          }
          if (action.date) patch.date = normalizeSafeDate(action.date);
          if (action.notes) patch.notes = redactSensitiveData(action.notes).slice(0, 180);
          updateGlobalTxn(action.txnId, patch);
        }
      } else if (action.actionType === "DELETE_GLOBAL_TXN") {
        if (action.txnId) {
          deleteGlobalTxn(action.txnId);
        } else {
          const all = loadGlobalTxns();
          const target = all.find((t) => t.symbol.toUpperCase() === cleanSymbol);
          if (target) deleteGlobalTxn(target.id);
        }
      } else if (action.actionType === "WATCHLIST_ADD") {
        toggleWatchlist(cleanSymbol);
      } else if (action.actionType === "WATCHLIST_REMOVE") {
        removeFromWatchlist(cleanSymbol);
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
    setDrawerOpen(false);
  };

  const handleAddMemory = (content: string, category: MemoryCategory) => {
    const res = saveMemory(content, category, thread.id);
    setMemories(res.all);
  };

  const handleUpdateMemory = (id: string, content: string, category: MemoryCategory) => {
    setMemories(updateMemory(id, { content, category }));
  };

  const handleDeleteMemory = (id: string) => {
    setMemories(deleteMemory(id));
  };

  const handleClearMemories = () => {
    setMemories(clearMemories());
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
    async (raw: string, options?: { forceWeb?: boolean }) => {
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

      const priorMessages = thread.messages.filter((m) => !m.error).map((m) => ({ role: m.role, text: m.text }));
      const effectiveInteractionId = thread.model && thread.model !== aiModel ? null : thread.interactionId;

      const userMessage: AdvisorMessage = { id: newId(), role: "user", text, createdAt: Date.now() };
      const base: AdvisorThread = {
        ...thread,
        model: aiModel,
        interactionId: effectiveInteractionId,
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

      const latestMemories = listMemories();
      const casual = isCasualChat(text);
      const useWeb = !casual && Boolean(options?.forceWeb ?? webSearchOn);
      const allowWebSearch = !casual && (useWeb || requestsWebSearch(text));
      if (webSearchOn) setWebSearchOn(false);
      const systemInstruction = buildSystemPrompt({
        userName,
        portfolioContext: buildFullAppContext(queryClient, { watchlist, currentThreadId: thread.id }),
        memories: latestMemories,
        webSearchRequested: useWeb,
      });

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
        setThread((previous) => ({
          ...previous,
          model: aiModel,
          interactionId,
          updatedAt: Date.now(),
          messages: [...previous.messages, message],
        }));
      };

      try {
        const result = await runAdvisorTurn({
          apiKey: aiApiKey,
          model: aiModel,
          client: queryClient,
          input: text,
          systemInstruction,
          previousInteractionId: effectiveInteractionId,
          threadId: thread.id,
          threadHistory: priorMessages,
          allowWebSearch,
          disableTools: casual,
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
        if (result.memoriesChanged) {
          refreshMemories();
        }
        const finalText = result.text || buffer;
        const assistantMessageId = newId();
        commit(
          {
            id: assistantMessageId,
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
            sources: result.webSources,
            savedMemories: result.savedMemories,
            artifacts: result.artifacts,
            action: result.proposedAction,
          },
          result.interactionId,
        );

        if (result.artifacts && result.artifacts.length > 0) {
          openArtifact(result.artifacts[0]!);
        }

        // Background automatic memory extraction when the main turn didn't explicitly save one
        if (!result.savedMemories?.length && finalText) {
          void extractAndSaveAutoMemories({
            apiKey: aiApiKey,
            model: aiModel,
            userText: text,
            assistantText: finalText,
            threadId: thread.id,
            existingMemories: latestMemories,
          }).then((autoSaved) => {
            if (autoSaved.length === 0) return;
            refreshMemories();
            setThread((prev) => ({
              ...prev,
              messages: prev.messages.map((m) =>
                m.id === assistantMessageId ? { ...m, savedMemories: [...(m.savedMemories ?? []), ...autoSaved] } : m,
              ),
            }));
          });
        }
      } catch (caught) {
        if (frame) cancelAnimationFrame(frame);
        const aborted = caught instanceof DOMException && caught.name === "AbortError";
        if (aborted) {
          if (buffer.trim()) {
            commit({ id: newId(), role: "assistant", text: buffer, createdAt: Date.now() }, effectiveInteractionId);
          }
        } else {
          const message =
            caught instanceof AdvisorError
              ? caught.message
              : "Connection to Google Gemini was interrupted. Please check your network and retry.";
          setError(message);
          commit(
            { id: newId(), role: "assistant", text: message, createdAt: Date.now(), error: true },
            effectiveInteractionId,
          );
        }
      } finally {
        setStreamText(null);
        setStreamTools([]);
        setRetryNotice(null);
        abortRef.current = null;
      }
    },
    [
      aiApiKey,
      aiModel,
      isListening,
      openArtifact,
      queryClient,
      refreshMemories,
      streaming,
      thread,
      userName,
      watchlist,
      webSearchOn,
    ],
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
  const activeRunningTool = [...streamTools].reverse().find((t) => !t.ms);
  const firstName = userName ? userName.split(" ")[0] : "";

  const statusLine = useMemo(() => {
    const parts: string[] = [];
    if (portfolioData && portfolioData.holdings.length > 0) {
      parts.push(`${portfolioData.holdings.length} holdings`);
      parts.push(formatNpr(portfolioData.totalValue, { compact: true }));
      parts.push(`${formatPercent(portfolioData.dayChangePercent)} today`);
    } else {
      parts.push("Connected to MeroShare Console");
    }
    if (memories.length > 0) {
      parts.push(`${memories.length} ${memories.length === 1 ? "memory" : "memories"}`);
    }
    return parts.join(" · ");
  }, [portfolioData, memories.length]);

  const splitOpen = activeArtifact !== null;

  return (
    <div
      className={cn(
        "mx-auto flex h-[calc(100dvh-11rem)] min-h-[520px] flex-col transition-[max-width] duration-200 lg:h-[calc(100dvh-8.25rem)]",
        splitOpen ? "max-w-7xl" : "max-w-4xl",
      )}
    >
      {/* Minimal Single Top Bar */}
      <div className="flex items-center justify-between gap-3 pb-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <h1 className="font-display text-xl font-bold tracking-tight">Sarathi</h1>
          {!empty && thread.title && thread.title !== "New Conversation" ? (
            <span className="hidden truncate text-xs text-muted-foreground sm:inline">· {thread.title}</span>
          ) : null}
        </div>

        <div className="flex items-center gap-1.5">
          {allThreadArtifacts.length > 0 && !splitOpen ? (
            <Button
              variant="ghost"
              size="sm"
              className="h-8 gap-1.5 rounded-full px-3 text-xs text-primary hover:bg-primary/10"
              onClick={() => openArtifact(allThreadArtifacts[allThreadArtifacts.length - 1]!)}
            >
              <FileText className="size-3.5" aria-hidden />
              <span>Docs</span>
              <span className="num rounded-full bg-primary/15 px-1.5 py-0.2 text-[0.65rem] font-semibold">
                {allThreadArtifacts.length}
              </span>
            </Button>
          ) : null}

          <Button
            variant="ghost"
            size="icon"
            className="size-8 rounded-full text-muted-foreground hover:text-gain"
            onClick={() => setSecurityOpen(true)}
            title="AI Security & Privacy"
            aria-label="AI Security and Privacy"
          >
            <ShieldCheck className="size-4 text-gain" aria-hidden />
          </Button>

          <Button
            variant="ghost"
            size="sm"
            className="h-8 gap-1.5 rounded-full px-3 text-xs text-muted-foreground hover:text-foreground"
            onClick={() => openDrawer("chats")}
          >
            <History className="size-3.5" aria-hidden />
            <span>History</span>
          </Button>

          <Button
            variant="ghost"
            size="sm"
            className="h-8 gap-1.5 rounded-full px-3 text-xs text-muted-foreground hover:text-foreground"
            onClick={() => openDrawer("memories")}
          >
            <Brain className="size-3.5 text-primary" aria-hidden />
            <span>Memories</span>
            {memories.length > 0 ? (
              <span className="num rounded-full bg-primary/15 px-1.5 py-0.2 text-[0.65rem] font-semibold text-primary">
                {memories.length}
              </span>
            ) : null}
          </Button>

          {!empty ? (
            <Button variant="outline" size="sm" className="h-8 gap-1 rounded-full px-3 text-xs" onClick={handleNewChat}>
              <Plus className="size-3.5" aria-hidden />
              <span>New</span>
            </Button>
          ) : null}
        </div>
      </div>

      {/* Main Content Area: Single Column or Side-by-Side Split with Document Artifact */}
      <div className="flex min-h-0 flex-1 gap-4">
        <div className={cn("flex min-w-0 flex-1 flex-col", splitOpen && artifactExpanded && "lg:hidden")}>
          {/* Airy, Uncluttered Conversation Canvas */}
          <div
            ref={listRef}
            onScroll={onScroll}
            className="flex-1 overflow-y-auto overscroll-contain px-1 pb-6 pt-2 sm:px-2"
          >
            {empty ? (
              <div className="mx-auto flex h-full max-w-2xl flex-col items-center justify-center gap-7 text-center">
                <div className="space-y-2.5">
                  <span className="mx-auto flex size-11 items-center justify-center rounded-2xl border border-primary/20 bg-primary/10 text-primary shadow-sm">
                    <Sparkles className="size-5" aria-hidden />
                  </span>
                  <h2 className="font-display text-2xl font-bold tracking-tight sm:text-3xl">
                    {firstName ? `How can I help, ${firstName}?` : "How can I help today?"}
                  </h2>
                  <p className="num text-xs text-muted-foreground">{statusLine}</p>
                </div>

                <div className="grid w-full gap-2.5 text-left sm:grid-cols-2">
                  {SUGGESTIONS.map((suggestion) => {
                    const Icon = suggestion.icon;
                    return (
                      <button
                        key={suggestion.label}
                        type="button"
                        onClick={() => void send(suggestion.label, { forceWeb: Boolean(suggestion.forceWeb) })}
                        className="group flex items-center gap-3 rounded-2xl border border-border/60 bg-card/70 px-4 py-3.5 text-left transition-all hover:border-primary/40 hover:bg-card hover:shadow-sm"
                      >
                        <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary transition-transform group-hover:scale-105">
                          <Icon className="size-4" aria-hidden />
                        </span>
                        <span className="text-xs font-medium leading-snug text-foreground/90 sm:text-[0.8125rem]">
                          {suggestion.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="mx-auto max-w-3xl space-y-6">
                {thread.messages.map((message) => (
                  <MessageBubble
                    key={message.id}
                    message={message}
                    isSpeaking={speakingMessageId === message.id}
                    activeArtifactId={activeArtifact?.id}
                    onToggleSpeak={() => handleToggleSpeak(message.id, message.text)}
                    onRetry={() => handleRetryLast()}
                    onDelete={() => handleDeleteMessage(message.id)}
                    onSelectOption={(option) => void send(option)}
                    onOpenMemories={() => openDrawer("memories")}
                    onOpenArtifact={openArtifact}
                    onConfirmAction={() => message.action && handleConfirmAction(message.id, message.action)}
                    onCancelAction={() => handleCancelAction(message.id)}
                  />
                ))}

                {streaming ? (
                  <div className="flex items-start gap-3">
                    <span
                      className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-xl border border-primary/20 bg-primary/10 text-primary"
                      aria-hidden
                    >
                      <Sparkles className="size-3.5" />
                    </span>
                    <div className="min-w-0 flex-1 space-y-1">
                      {streamText ? (
                        <AdvisorMarkdown text={streamText} />
                      ) : (
                        <span className="inline-flex items-center gap-2 pt-1 text-xs text-muted-foreground">
                          {retryNotice ? (
                            <>
                              <RefreshCw className="size-3.5 animate-spin text-warning" aria-hidden />
                              <span className="font-medium text-warning">{retryNotice}</span>
                            </>
                          ) : (
                            <>
                              <Loader2 className="size-3.5 animate-spin text-primary" aria-hidden />
                              {activeRunningTool ? `${activeRunningTool.label}…` : "Thinking…"}
                            </>
                          )}
                        </span>
                      )}
                      <ToolChips tools={streamTools} live />
                    </div>
                  </div>
                ) : null}
              </div>
            )}
          </div>

          {/* Floating Modern Composer */}
          <div className="mx-auto w-full max-w-3xl pt-2">
            {error ? (
              <div className="mb-2.5 flex items-center justify-between gap-2 rounded-xl border border-warning/30 bg-warning/10 px-3 py-2 text-xs text-warning">
                <div className="flex min-w-0 flex-1 items-start gap-2">
                  <KeyRound className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                  <span className="truncate">{error}</span>
                </div>
                <div className="flex shrink-0 items-center gap-2">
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

            <div className="rounded-2xl border border-border/75 bg-card/95 shadow-lg shadow-black/10 backdrop-blur-md transition-all focus-within:border-primary/50 focus-within:ring-2 focus-within:ring-primary/15">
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
                    ? "Listening…"
                    : webSearchOn
                      ? "Search latest news or market updates…"
                      : aiApiKey
                        ? "Ask anything about your portfolio, stocks, or news…"
                        : "Add your Gemini API key in Settings first"
                }
                aria-label="Message Sarathi"
                className={cn(
                  "max-h-40 w-full resize-none bg-transparent px-4 pt-3.5 pb-2 text-sm leading-relaxed outline-none placeholder:text-muted-foreground/65",
                  isListening && "animate-pulse font-medium placeholder:text-primary",
                )}
              />

              <div className="flex items-center justify-between gap-2 px-3 pb-2.5 pt-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Select value={aiModel} onValueChange={setAiModel}>
                    <SelectTrigger
                      id="chat-bottom-model-select"
                      aria-label="Switch AI model"
                      className="h-7 w-auto gap-1.5 rounded-full border-transparent bg-transparent px-2.5 py-0 text-[0.72rem] font-medium text-foreground shadow-none transition-colors hover:bg-muted/60 focus:ring-0"
                    >
                      <Cpu className="size-3 shrink-0 text-primary" aria-hidden />
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent align="start" side="top" className="min-w-[14rem]">
                      {ADVISOR_MODELS.map((model) => (
                        <SelectItem key={model.id} value={model.id} className="text-xs">
                          <span className="font-medium">{model.label}</span>
                          <span className="ml-2 text-[0.68rem] text-muted-foreground">{model.note}</span>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>

                  <button
                    type="button"
                    onClick={() => setWebSearchOn((v) => !v)}
                    aria-pressed={webSearchOn}
                    className={cn(
                      "inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-[0.7rem] font-medium transition-colors",
                      webSearchOn
                        ? "border-primary/40 bg-primary/15 text-primary"
                        : "border-transparent text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                    )}
                    title={
                      webSearchOn
                        ? "Web search is ON for your next message"
                        : "Toggle live internet search for news & updates"
                    }
                  >
                    <Globe className="size-3.5" aria-hidden />
                    <span>Web</span>
                  </button>

                  {speechRecognitionSupported ? (
                    <button
                      type="button"
                      onClick={toggleSpeechToText}
                      className={cn(
                        "flex size-7 items-center justify-center rounded-full text-muted-foreground transition-all hover:bg-muted/60 hover:text-foreground",
                        isListening && "animate-pulse bg-destructive/15 text-destructive ring-2 ring-destructive/30",
                      )}
                      title={isListening ? "Stop listening" : "Voice input"}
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
                      className="size-8 rounded-full"
                    >
                      <Square className="size-3 fill-current" aria-hidden />
                    </Button>
                  ) : (
                    <Button
                      size="icon"
                      onClick={() => void send(input)}
                      disabled={!input.trim() || !aiApiKey}
                      aria-label="Send message"
                      className="size-8 rounded-full"
                    >
                      <ArrowUp className="size-4" aria-hidden />
                    </Button>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Desktop Side-by-Side Artifact Preview Pane */}
        {activeArtifact ? (
          <div
            className={cn(
              "hidden min-h-0 flex-col lg:flex",
              artifactExpanded ? "flex-1" : "w-[48%] min-w-[380px] max-w-[640px] shrink-0",
            )}
          >
            <AdvisorArtifactPane
              artifact={activeArtifact}
              allArtifacts={allThreadArtifacts}
              onSelectArtifact={setActiveArtifact}
              expanded={artifactExpanded}
              onToggleExpand={() => setArtifactExpanded((v) => !v)}
              onClose={() => {
                setActiveArtifact(null);
                setArtifactExpanded(false);
              }}
            />
          </div>
        ) : null}
      </div>

      {/* Mobile / Tablet Slide-Over Sheet for Artifact Preview */}
      <Sheet open={mobileArtifactOpen && activeArtifact !== null} onOpenChange={setMobileArtifactOpen}>
        <SheetContent side="right" className="w-[95vw] max-w-xl p-0 lg:hidden">
          <SheetHeader className="sr-only">
            <SheetTitle>{activeArtifact?.title ?? "Document Preview"}</SheetTitle>
            <SheetDescription>Preview and download generated document or file</SheetDescription>
          </SheetHeader>
          {activeArtifact ? (
            <AdvisorArtifactPane
              artifact={activeArtifact}
              allArtifacts={allThreadArtifacts}
              onSelectArtifact={setActiveArtifact}
              hideClose
              onClose={() => setMobileArtifactOpen(false)}
            />
          ) : null}
        </SheetContent>
      </Sheet>

      {/* On-Demand Slide-Over Sheet for Chats & Main Memories */}
      <Sheet open={drawerOpen} onOpenChange={setDrawerOpen}>
        <SheetContent side="right" className="w-[90vw] max-w-md p-0">
          <SheetHeader className="sr-only">
            <SheetTitle>Chats and Memories</SheetTitle>
            <SheetDescription>Browse past conversations and manage main memories</SheetDescription>
          </SheetHeader>
          <AdvisorWorkspaceRail
            activeTab={drawerTab}
            onTabChange={setDrawerTab}
            threads={threads}
            activeThreadId={thread.id}
            onSelectThread={switchThread}
            onNewChat={handleNewChat}
            onDeleteThread={handleDeleteThread}
            onRenameThread={handleRenameThread}
            onClearThreads={handleClearAll}
            memories={memories}
            onAddMemory={handleAddMemory}
            onUpdateMemory={handleUpdateMemory}
            onDeleteMemory={handleDeleteMemory}
            onClearMemories={handleClearMemories}
          />
        </SheetContent>
      </Sheet>

      {/* On-Demand Security & Privacy Dialog */}
      <Dialog open={securityOpen} onOpenChange={setSecurityOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 font-display text-base">
              <ShieldCheck className="size-4 text-gain" aria-hidden />
              Sarathi Security & Privacy
            </DialogTitle>
            <DialogDescription className="text-xs">
              Built-in protections active across every conversation, memory, and web lookup.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-xs leading-relaxed text-muted-foreground">
            <div className="rounded-xl border border-border/60 bg-surface/60 p-3">
              <p className="font-semibold text-foreground">On-Device Storage & Automatic Redaction</p>
              <p className="mt-1">
                Chats, main memories, and your Gemini API key stay in this browser. Sensitive credentials (BOIDs, PINs,
                passwords, CRNs, and API keys) are automatically masked before sending prompts or saving memories.
              </p>
            </div>
            <div className="rounded-xl border border-border/60 bg-surface/60 p-3">
              <p className="font-semibold text-foreground">Strict Action Guardrails</p>
              <p className="mt-1">
                Sarathi cannot place NEPSE orders, execute EDIS transfers, apply for IPOs, or touch bank accounts.
                Global portfolio or watchlist updates always require your explicit confirmation.
              </p>
            </div>
            <div className="rounded-xl border border-border/60 bg-surface/60 p-3">
              <p className="font-semibold text-foreground">Isolated Web Search</p>
              <p className="mt-1">
                Internet news queries run server-side for authenticated sessions only, verify HTTPS links, and sanitize
                external snippets to guard against prompt injection.
              </p>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
