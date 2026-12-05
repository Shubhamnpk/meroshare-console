import { useMemo, useState } from "react";
import { Brain, Check, History, MessageSquare, Pencil, Plus, Search, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { AdvisorThreadSummary } from "@/lib/ai/chat-store";
import { MEMORY_CATEGORY_LABELS, type AdvisorMemory, type MemoryCategory } from "@/lib/ai/memory-store";
import { cn } from "@/lib/utils";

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

const CATEGORY_TONES: Record<MemoryCategory, string> = {
  goal: "border-primary/30 bg-primary/10 text-primary",
  risk: "border-warning/30 bg-warning/10 text-warning",
  strategy: "border-gain/30 bg-gain/10 text-gain",
  preference: "border-info/30 bg-info/10 text-info",
  note: "border-border/70 bg-muted text-muted-foreground",
};

interface AdvisorWorkspaceRailProps {
  activeTab: "chats" | "memories";
  onTabChange: (tab: "chats" | "memories") => void;
  threads: AdvisorThreadSummary[];
  activeThreadId: string;
  onSelectThread: (id: string) => void;
  onNewChat: () => void;
  onDeleteThread: (id: string, e: React.MouseEvent) => void;
  onRenameThread: (id: string, title: string) => void;
  onClearThreads: () => void;
  memories: AdvisorMemory[];
  onAddMemory: (content: string, category: MemoryCategory) => void;
  onUpdateMemory: (id: string, content: string, category: MemoryCategory) => void;
  onDeleteMemory: (id: string) => void;
  onClearMemories: () => void;
}

export function AdvisorWorkspaceRail({
  activeTab,
  onTabChange,
  threads,
  activeThreadId,
  onSelectThread,
  onNewChat,
  onDeleteThread,
  onRenameThread,
  onClearThreads,
  memories,
  onAddMemory,
  onUpdateMemory,
  onDeleteMemory,
  onClearMemories,
}: AdvisorWorkspaceRailProps) {
  const [threadFilter, setThreadFilter] = useState("");
  const [editingThreadId, setEditingThreadId] = useState<string | null>(null);
  const [threadTitleDraft, setThreadTitleDraft] = useState("");

  const [newMemoryText, setNewMemoryText] = useState("");
  const [newMemoryCat, setNewMemoryCat] = useState<MemoryCategory>("goal");
  const [editingMemId, setEditingMemId] = useState<string | null>(null);
  const [editMemText, setEditMemText] = useState("");
  const [editMemCat, setEditMemCat] = useState<MemoryCategory>("note");

  const filteredThreads = useMemo(() => {
    const q = threadFilter.trim().toLowerCase();
    if (!q) return threads;
    return threads.filter((t) => t.title.toLowerCase().includes(q) || t.preview.toLowerCase().includes(q));
  }, [threads, threadFilter]);

  const threadGroups = useMemo(() => groupThreads(filteredThreads), [filteredThreads]);

  const submitNewMemory = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newMemoryText.trim();
    if (!cleaned) return;
    onAddMemory(cleaned, newMemoryCat);
    setNewMemoryText("");
  };

  const commitThreadRename = (id: string) => {
    const next = threadTitleDraft.trim();
    if (next) onRenameThread(id, next);
    setEditingThreadId(null);
  };

  const commitMemoryEdit = (id: string) => {
    const next = editMemText.trim();
    if (next) onUpdateMemory(id, next, editMemCat);
    setEditingMemId(null);
  };

  return (
    <Tabs
      value={activeTab}
      onValueChange={(v) => onTabChange(v === "memories" ? "memories" : "chats")}
      className="flex h-full flex-col overflow-hidden"
    >
      <div className="border-b border-border/60 py-3 pl-3.5 pr-12">
        <TabsList className="grid w-full grid-cols-2">
          <TabsTrigger value="chats" className="text-xs">
            <History className="size-3.5" aria-hidden />
            <span>Chats</span>
            <span className="num rounded-full bg-muted-foreground/15 px-1.5 text-[0.65rem] font-semibold">
              {threads.length}
            </span>
          </TabsTrigger>
          <TabsTrigger value="memories" className="text-xs">
            <Brain className="size-3.5" aria-hidden />
            <span>Memories</span>
            <span className="num rounded-full bg-primary/15 px-1.5 text-[0.65rem] font-semibold text-primary">
              {memories.length}
            </span>
          </TabsTrigger>
        </TabsList>
      </div>

      {/* Chats Tab */}
      <TabsContent value="chats" className="mt-0 flex min-h-0 flex-1 flex-col data-[state=inactive]:hidden">
        <div className="flex items-center gap-2 border-b border-border/50 px-3 py-2.5">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <input
              type="text"
              value={threadFilter}
              onChange={(e) => setThreadFilter(e.target.value)}
              placeholder="Search chats…"
              aria-label="Search saved chats"
              className="h-8 w-full rounded-lg border border-border/60 bg-background/80 pl-8 pr-2 text-xs outline-none transition-colors placeholder:text-muted-foreground/70 focus:border-primary/50"
            />
          </div>
          <Button size="sm" variant="outline" className="h-8 gap-1 px-2.5 text-xs" onClick={onNewChat}>
            <Plus className="size-3.5" />
            New
          </Button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-2.5">
          {threadGroups.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 py-10 text-center text-xs text-muted-foreground">
              <MessageSquare className="size-6 opacity-40" aria-hidden />
              <p>{threadFilter ? "No matching chats." : "No saved conversations yet."}</p>
            </div>
          ) : (
            threadGroups.map((group) => (
              <div key={group.label} className="space-y-1">
                <p className="px-2 text-[0.65rem] font-semibold uppercase tracking-[0.14em] text-muted-foreground/80">
                  {group.label}
                </p>
                <div className="space-y-0.5">
                  {group.items.map((item) => {
                    const active = item.id === activeThreadId;
                    const isEditing = editingThreadId === item.id;
                    return (
                      <div
                        key={item.id}
                        onClick={() => !isEditing && onSelectThread(item.id)}
                        className={cn(
                          "group flex cursor-pointer items-center justify-between gap-1.5 rounded-xl px-2.5 py-2 text-xs transition-colors",
                          active
                            ? "border border-primary/30 bg-primary/10 font-medium text-primary"
                            : "border border-transparent text-foreground/85 hover:bg-muted/60 hover:text-foreground",
                        )}
                      >
                        {isEditing ? (
                          <div className="flex flex-1 items-center gap-1" onClick={(e) => e.stopPropagation()}>
                            <input
                              type="text"
                              value={threadTitleDraft}
                              onChange={(e) => setThreadTitleDraft(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") commitThreadRename(item.id);
                                if (e.key === "Escape") setEditingThreadId(null);
                              }}
                              autoFocus
                              className="h-6 min-w-0 flex-1 rounded border border-primary/40 bg-background px-1.5 text-xs text-foreground outline-none"
                            />
                            <button
                              type="button"
                              onClick={() => commitThreadRename(item.id)}
                              className="rounded p-1 text-gain hover:bg-muted"
                              aria-label="Save title"
                            >
                              <Check className="size-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingThreadId(null)}
                              className="rounded p-1 text-muted-foreground hover:bg-muted"
                              aria-label="Cancel rename"
                            >
                              <X className="size-3" />
                            </button>
                          </div>
                        ) : (
                          <>
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-xs">{item.title}</p>
                              <p className="num truncate text-[0.65rem] text-muted-foreground/75">
                                {formatTimeAgo(item.updatedAt)} · {item.messageCount} msg
                                {item.messageCount === 1 ? "" : "s"}
                              </p>
                            </div>
                            <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setEditingThreadId(item.id);
                                  setThreadTitleDraft(item.title);
                                }}
                                className="rounded p-1 text-muted-foreground/60 hover:text-foreground"
                                title="Rename chat"
                                aria-label="Rename chat"
                              >
                                <Pencil className="size-3" />
                              </button>
                              <button
                                type="button"
                                onClick={(e) => onDeleteThread(item.id, e)}
                                className="rounded p-1 text-muted-foreground/60 hover:text-destructive"
                                title="Delete chat"
                                aria-label="Delete chat"
                              >
                                <Trash2 className="size-3" />
                              </button>
                            </div>
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))
          )}
        </div>

        {threads.length > 1 ? (
          <div className="border-t border-border/60 p-2.5">
            <Button
              variant="ghost"
              size="sm"
              className="h-8 w-full justify-start gap-1.5 text-xs text-muted-foreground hover:text-destructive"
              onClick={onClearThreads}
            >
              <Trash2 className="size-3.5" />
              Clear all chats
            </Button>
          </div>
        ) : null}
      </TabsContent>

      {/* Memories Tab */}
      <TabsContent value="memories" className="mt-0 flex min-h-0 flex-1 flex-col data-[state=inactive]:hidden">
        <div className="border-b border-border/50 p-3 space-y-2.5">
          <p className="text-[0.7rem] leading-relaxed text-muted-foreground">
            Main memories stay active across all chats. Sarathi also saves key goals and preferences automatically.
          </p>

          <form onSubmit={submitNewMemory} className="space-y-2">
            <textarea
              value={newMemoryText}
              onChange={(e) => setNewMemoryText(e.target.value)}
              rows={2}
              maxLength={280}
              placeholder="e.g. Long-term investor, prefer dividend banks & hydropower…"
              aria-label="Add main memory"
              className="w-full resize-none rounded-xl border border-border/60 bg-background/80 px-2.5 py-2 text-xs leading-relaxed outline-none transition-colors placeholder:text-muted-foreground/70 focus:border-primary/50"
            />
            <div className="flex items-center justify-between gap-2">
              <Select value={newMemoryCat} onValueChange={(v) => setNewMemoryCat(v as MemoryCategory)}>
                <SelectTrigger
                  aria-label="Memory category"
                  className="h-7 w-28 rounded-lg border-border/60 bg-background px-2 text-[0.7rem] font-medium shadow-none"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(MEMORY_CATEGORY_LABELS) as MemoryCategory[]).map((cat) => (
                    <SelectItem key={cat} value={cat} className="text-xs">
                      {MEMORY_CATEGORY_LABELS[cat]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button type="submit" size="sm" className="h-7 gap-1 px-2.5 text-xs" disabled={!newMemoryText.trim()}>
                <Plus className="size-3" />
                Save memory
              </Button>
            </div>
          </form>
        </div>

        <div className="flex-1 space-y-2 overflow-y-auto p-2.5">
          {memories.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 py-8 text-center text-xs text-muted-foreground">
              <Brain className="size-6 opacity-40" aria-hidden />
              <p className="max-w-[14rem] leading-relaxed">
                No main memories saved yet. Share your investment goals in chat or add one above.
              </p>
            </div>
          ) : (
            memories.map((mem) => {
              const isEditing = editingMemId === mem.id;
              return (
                <div
                  key={mem.id}
                  className="group rounded-xl border border-border/60 bg-surface/80 p-2.5 text-xs transition-colors hover:border-border"
                >
                  {isEditing ? (
                    <div className="space-y-2">
                      <textarea
                        value={editMemText}
                        onChange={(e) => setEditMemText(e.target.value)}
                        rows={2}
                        maxLength={280}
                        className="w-full resize-none rounded-lg border border-primary/40 bg-background px-2 py-1.5 text-xs outline-none"
                      />
                      <div className="flex items-center justify-between gap-2">
                        <Select value={editMemCat} onValueChange={(v) => setEditMemCat(v as MemoryCategory)}>
                          <SelectTrigger className="h-6 w-28 rounded border-border/60 bg-background px-1.5 text-[0.68rem] shadow-none">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {(Object.keys(MEMORY_CATEGORY_LABELS) as MemoryCategory[]).map((cat) => (
                              <SelectItem key={cat} value={cat} className="text-xs">
                                {MEMORY_CATEGORY_LABELS[cat]}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <div className="flex items-center gap-1">
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-6 px-2 text-[0.68rem]"
                            onClick={() => setEditingMemId(null)}
                          >
                            Cancel
                          </Button>
                          <Button
                            size="sm"
                            className="h-6 px-2 text-[0.68rem]"
                            onClick={() => commitMemoryEdit(mem.id)}
                          >
                            Save
                          </Button>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={cn(
                            "rounded-full border px-2 py-0.5 text-[0.6rem] font-semibold uppercase tracking-wider",
                            CATEGORY_TONES[mem.category],
                          )}
                        >
                          {MEMORY_CATEGORY_LABELS[mem.category]}
                        </span>
                        <div className="flex items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingMemId(mem.id);
                              setEditMemText(mem.content);
                              setEditMemCat(mem.category);
                            }}
                            className="rounded p-1 text-muted-foreground/70 hover:text-foreground"
                            title="Edit memory"
                            aria-label="Edit memory"
                          >
                            <Pencil className="size-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteMemory(mem.id)}
                            className="rounded p-1 text-muted-foreground/70 hover:text-destructive"
                            title="Forget memory"
                            aria-label="Forget memory"
                          >
                            <Trash2 className="size-3" />
                          </button>
                        </div>
                      </div>
                      <p className="mt-1.5 leading-relaxed text-foreground/90">{mem.content}</p>
                      <p className="mt-1 text-[0.62rem] text-muted-foreground/70">
                        Updated {formatTimeAgo(mem.updatedAt)}
                      </p>
                    </>
                  )}
                </div>
              );
            })
          )}
        </div>

        {memories.length > 0 ? (
          <div className="border-t border-border/60 p-2.5">
            <Button
              variant="ghost"
              size="sm"
              className="h-8 w-full justify-start gap-1.5 text-xs text-muted-foreground hover:text-destructive"
              onClick={onClearMemories}
            >
              <Trash2 className="size-3.5" />
              Clear all memories
            </Button>
          </div>
        ) : null}
      </TabsContent>
    </Tabs>
  );
}
