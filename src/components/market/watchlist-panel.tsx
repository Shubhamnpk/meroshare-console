import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CalendarDays, Search, Star, Trash2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { EmptyBlock } from "@/components/states";
import { DeltaPill } from "@/components/stat-card";
import { brokerWatchlistsQuery, marketSnapshotQuery } from "@/lib/queries";
import { saveBrokerWatchlist } from "@/lib/brokers/brokers.functions";
import { errorMessage } from "@/lib/format";
import { formatNpr, formatPercent } from "@/lib/format";
import { useWatchlist } from "@/lib/watchlist";
import { useWatchlist as usePrefsWatchlist } from "@/lib/prefs";
import { deriveHoldings, useGlobalTxns } from "@/lib/world/store";
import { normalizeWorldSymbol } from "@/lib/world/symbols";
import { useWorldQuotes } from "@/lib/world/quotes";
import { native } from "@/components/world/global-position-sheet";

/**
 * Watchlist as a side panel, shared by Market, Dashboard and Terminal.
 * Same data everywhere: search-to-add plus live cards, tap a row to open it.
 */
export function WatchlistPanel({
  open,
  onOpenChange,
  onPick,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPick: (symbol: string) => void;
}) {
  const watchlist = useWatchlist();
  // Also read prefs-watchlist for union (both hooks point to same store, but keep both for compat)
  const prefsWatchlist = usePrefsWatchlist();
  const queryClient = useQueryClient();
  const snapshot = useQuery(marketSnapshotQuery());
  const [term, setTerm] = useState("");

  // Broker watchlist sync: reuses existing watchlist, no new panel.
  // If a broker is linked, its symbols merge into local on open (and can be pushed back).
  const brokerConns = useQuery({
    queryKey: ["broker-connections"],
    queryFn: async () => {
      const { listBrokerConnections } = await import("@/lib/brokers/brokers.functions");
      return listBrokerConnections();
    },
    staleTime: 30_000,
    retry: false,
  });
  const brokerId = (brokerConns.data?.[0]?.brokerId ?? null) as import("@/lib/brokers/types").BrokerId | null;
  const brokerWatchlists = useQuery({
    ...brokerWatchlistsQuery(brokerId),
    enabled: Boolean(brokerId) && open,
  });
  const brokerSymbols = useMemo(() => {
    const templates = Array.isArray(brokerWatchlists.data) ? brokerWatchlists.data : [];
    return [...new Set(templates.flatMap((t) => t.symbols))];
  }, [brokerWatchlists.data]);
  const brokerSet = useMemo(() => new Set(brokerSymbols), [brokerSymbols]);
  const onlyBroker = useMemo(
    () => brokerSymbols.filter((s) => !prefsWatchlist.symbols.includes(s)),
    [brokerSymbols, prefsWatchlist.symbols],
  );
  const onlyLocal = useMemo(
    () => prefsWatchlist.symbols.filter((s) => !brokerSet.has(s)),
    [prefsWatchlist.symbols, brokerSet],
  );

  const pushLocalToBroker = useMutation({
    mutationFn: async () => {
      const templates = Array.isArray(brokerWatchlists.data) ? brokerWatchlists.data : [];
      const target = templates.find((t) => /default/i.test(t.name)) ?? templates[0];
      const template = target?.name ?? "Default";
      const merged = [...new Set([...(target?.symbols ?? []), ...prefsWatchlist.symbols].map((s) => s.toUpperCase()))];
      const res = await saveBrokerWatchlist({
        data: { brokerId: brokerId!, template, symbols: merged },
      });
      if (!res.ok) throw new Error(res.message);
      return res.message;
    },
    // Silent on success: this push runs automatically on every open, so
    // toasting the broker's raw reply ("Market Watch Default saved
    // successfully") surprises users who asked for nothing. Failures still
    // surface — a dead sync needs attention.
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["broker-watchlists"] });
    },
    onError: (err) => toast.error(errorMessage(err, "Push failed.")),
  });

  // Fully automatic two-way sync, once per open: pull broker-only scrips
  // into local and push local-only scrips back (union both ways, no buttons).
  const autoSynced = useRef(false);
  const brokerKey = brokerSymbols.join(",");
  const localKey = prefsWatchlist.symbols.join(",");
  useEffect(() => {
    if (!open) {
      autoSynced.current = false;
      return;
    }
    if (!brokerId || brokerWatchlists.isPending || autoSynced.current) return;
    autoSynced.current = true;
    let added = 0;
    for (const s of onlyBroker) {
      if (!prefsWatchlist.has(s)) {
        prefsWatchlist.toggle(s);
        added++;
      }
    }
    if (added > 0) toast.success(`Synced ${added} stock${added === 1 ? "" : "s"} from broker watchlist.`);
    if (onlyLocal.length > 0 && !pushLocalToBroker.isPending) pushLocalToBroker.mutate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, brokerId, brokerWatchlists.isPending, brokerKey, localKey]);

  const prices = snapshot.data?.prices ?? [];
  const nepseSet = useMemo(() => new Set(prices.map((p) => p.symbol)), [prices]);
  const globalTxns = useGlobalTxns();
  const globalHoldings = useMemo(() => deriveHoldings(globalTxns), [globalTxns]);
  const rows = useMemo(
    () =>
      watchlist.symbols.map((symbol) => ({
        symbol,
        price: prices.find((p) => p.symbol === symbol) ?? null,
        global: !nepseSet.has(symbol),
      })),
    [watchlist.symbols, prices, nepseSet],
  );
  // Live world quotes for the non-feed rows (Yahoo-backed, cached 60s).
  const globalSymbols = useMemo(
    () => rows.filter((r) => r.global && normalizeWorldSymbol(r.symbol)).map((r) => r.symbol),
    [rows],
  );
  const worldQuotes = useWorldQuotes(globalSymbols);

  const suggestions = useMemo(() => {
    const q = term.trim().toLowerCase();
    if (!q) return [];
    const nepse = prices
      .filter((p) => !watchlist.has(p.symbol))
      .filter((p) => p.symbol.toLowerCase().includes(q) || p.name.toLowerCase().includes(q))
      .map((p) => ({ symbol: p.symbol, name: p.name, global: false }))
      .slice(0, 6);
    const held = globalHoldings
      .filter((h) => !watchlist.has(h.symbol))
      .filter((h) => h.symbol.toLowerCase().includes(q))
      .map((h) => ({ symbol: h.symbol, name: `Global holding · ${h.currency}`, global: true }))
      .slice(0, 3);
    return [...nepse, ...held].slice(0, 6);
  }, [term, prices, watchlist, globalHoldings]);

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="flex w-full flex-col p-0 sm:max-w-md">
        <SheetHeader className="border-b border-border/60 py-3 pl-4 pr-12 text-left">
          <div className="flex items-center justify-between gap-2">
            <SheetTitle className="flex items-center gap-2 font-display text-base font-semibold">
              <Star className="size-4 fill-warning text-warning" aria-hidden />
              Watchlist
              {rows.length > 0 ? (
                <span className="num rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
                  {rows.length}
                </span>
              ) : null}
            </SheetTitle>
            <Link
              to="/calendar"
              aria-label="Open dividend calendar"
              title="Open dividend calendar"
              className="inline-flex size-8 items-center justify-center rounded-xl border border-border/70 text-muted-foreground transition-colors hover:border-primary/40 hover:text-primary"
            >
              <CalendarDays className="size-4" />
            </Link>
          </div>
          <SheetDescription className="text-xs">Stored privately on this device only.</SheetDescription>
        </SheetHeader>

        <div className="border-b border-border/60 px-4 py-3">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={term}
              onChange={(e) => setTerm(e.target.value)}
              placeholder="Add a stock by symbol or name…"
              className="h-9 rounded-xl pl-9"
            />
          </div>
          {suggestions.length > 0 ? (
            <ul className="mt-2 overflow-hidden rounded-xl border border-border/60">
              {suggestions.map((s) => (
                <li key={s.symbol}>
                  <button
                    type="button"
                    onClick={() => {
                      const wasIn = watchlist.symbols.includes(s.symbol);
                      watchlist.toggle(s.symbol);
                      toast.success(wasIn ? "Removed from watchlist" : "Added to watchlist");
                      setTerm("");
                    }}
                    className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm transition-colors hover:bg-accent/10"
                  >
                    <span className="min-w-0">
                      <span className="font-semibold">{s.symbol}</span>{" "}
                      <span className="truncate text-xs text-muted-foreground">{s.name}</span>
                      {s.global ? (
                        <span className="ml-1 rounded bg-info/10 px-1 py-0.5 text-[0.62rem] font-semibold text-info">
                          Global
                        </span>
                      ) : null}
                    </span>
                    <Star className="size-4 shrink-0 text-muted-foreground" />
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>

        <div className="flex-1 overflow-y-auto px-4 py-3">
          {rows.length === 0 ? (
            <EmptyBlock
              title="Nothing on your watchlist yet"
              description="Search above, or tap the star next to any stock."
              icon={<Star className="size-6" />}
            />
          ) : (
            <ul className="space-y-2">
              {rows.map(({ symbol, price, global }) => {
                const wq = price ? null : (worldQuotes.get(symbol.toUpperCase()) ?? null);
                return (
                  <li
                    key={symbol}
                    className="flex items-center gap-2 rounded-xl border border-border/60 bg-surface px-3 py-2.5 transition-colors hover:border-primary/30 hover:bg-accent/5"
                  >
                    <button type="button" onClick={() => onPick(symbol)} className="min-w-0 flex-1 text-left">
                      <span className="flex items-baseline justify-between gap-2">
                        <span className="truncate text-sm font-semibold">
                          {symbol}
                          {global ? (
                            <span className="ml-1.5 rounded bg-info/10 px-1 py-0.5 align-middle text-[0.62rem] font-semibold text-info">
                              Global
                            </span>
                          ) : null}
                        </span>
                        <span className="num shrink-0 text-sm font-semibold">
                          {price ? formatNpr(price.ltp) : wq ? native(wq.ltp, wq.currency ?? "") : "-"}
                        </span>
                      </span>
                      <span className="mt-0.5 flex items-center justify-between gap-2">
                        <span className="truncate text-xs text-muted-foreground">
                          {price?.name ??
                            wq?.name ??
                            (global ? "Opens in the global terminal" : "Not in the live feed")}
                        </span>
                        {price ? (
                          <DeltaPill value={price.percentChange}>{formatPercent(price.percentChange)}</DeltaPill>
                        ) : wq ? (
                          <DeltaPill value={wq.percentChange}>{formatPercent(wq.percentChange)}</DeltaPill>
                        ) : null}
                      </span>
                    </button>
                    <button
                      type="button"
                      aria-label={`Remove ${symbol}`}
                      onClick={() => {
                        watchlist.remove(symbol);
                        toast.success("Removed from watchlist");
                      }}
                      className="shrink-0 rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
