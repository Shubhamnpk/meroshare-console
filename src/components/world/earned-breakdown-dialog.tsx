import { useMemo } from "react";
import { ChevronDown } from "lucide-react";
import {
  Area,
  Bar,
  CartesianGrid,
  ComposedChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { native } from "@/components/world/global-position-sheet";
import { deriveAccountFlow, deriveGlobalBookStats } from "@/lib/world/lots";
import { formatDisplay, useDisplayCurrency, useDisplayRates } from "@/lib/world/display";
import { currencySymbol } from "@/lib/format";
import type { GlobalTxn } from "@/lib/world/import";

function Row({ label, value, tone }: { label: string; value: string; tone?: "gain" | "loss" | undefined }) {
  return (
    <div className="flex items-center justify-between gap-2 text-xs">
      <span className="text-muted-foreground">{label}</span>
      <span
        className={`num font-bold ${tone === "gain" ? "text-gain" : tone === "loss" ? "text-loss" : "text-foreground"}`}
      >
        {value}
      </span>
    </div>
  );
}

function Group({ label }: { label: string }) {
  return (
    <p className="pt-1.5 text-[0.65rem] font-semibold uppercase tracking-wider text-muted-foreground/80">{label}</p>
  );
}

function Stat({ label, value, tone, hint }: { label: string; value: string; tone?: "gain" | "loss"; hint?: string }) {
  return (
    <div className="rounded-xl border border-border/60 bg-surface px-3 py-2.5">
      <p className="text-[0.62rem] font-semibold uppercase tracking-wider text-muted-foreground">{label}</p>
      <p
        className={`num mt-1 text-base font-bold leading-none ${
          tone === "gain" ? "text-gain" : tone === "loss" ? "text-loss" : "text-foreground"
        }`}
      >
        {value}
      </p>
      {hint ? <p className="mt-1 text-[0.62rem] text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

type TipEntry = { dataKey?: string | number; name?: string | number; value?: string | number };

function FlowTip({
  active,
  payload,
  label,
  display,
}: {
  active?: boolean;
  payload?: TipEntry[];
  label?: string | number;
  display: string;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border border-border/70 bg-card px-2.5 py-1.5 text-[0.68rem] shadow-lg">
      <p className="font-semibold">{label}</p>
      {payload.map((p) => (
        <p key={String(p.dataKey)} className="flex items-center justify-between gap-3">
          <span className="text-muted-foreground">{p.name}</span>
          <span className="num">{formatDisplay(Math.abs(Number(p.value) || 0), display)}</span>
        </p>
      ))}
    </div>
  );
}

function monthLabel(month: string): string {
  const [y, m] = month.split("-");
  const idx = Number(m) - 1;
  if (!y || !(idx >= 0 && idx < 12)) return month;
  const names = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${names[idx]} '${y.slice(2)}`;
}

/**
 * Tap-through for the earned chips: money in, money out, what it earned —
 * as numbers, a month-by-month cash-flow chart, and a cumulative earnings
 * curve. Per-currency detail and fees stay underneath for the full story.
 */
export function EarnedBreakdownDialog({
  open,
  onOpenChange,
  txns,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  txns: GlobalTxn[];
}) {
  const book = useMemo(() => deriveGlobalBookStats(txns), [txns]);
  const flow = useMemo(() => deriveAccountFlow(txns), [txns]);
  const display = useDisplayCurrency();
  const sources = useMemo(
    () => [...new Set([...book.currencies, ...flow.currencies])].filter(Boolean).sort(),
    [book.currencies, flow.currencies],
  );
  const rates = useDisplayRates(sources);
  const ready = rates != null && sources.every((c) => rates[c] != null);

  // One series across currencies, converted once per group — the charts
  // never add pounds to dollars.
  const monthly = useMemo(() => {
    if (!ready || rates == null) return [];
    const slots = new Map<string, { month: string; in: number; out: number; earned: number }>();
    for (const [ccy, points] of Object.entries(flow.monthly)) {
      const rate = rates[ccy];
      if (rate == null) continue;
      for (const p of points) {
        const slot = slots.get(p.month) ?? { month: p.month, in: 0, out: 0, earned: 0 };
        slot.in += p.in * rate;
        slot.out += p.out * rate;
        slot.earned += p.earned * rate;
        slots.set(p.month, slot);
      }
    }
    let cumulative = 0;
    return [...slots.values()]
      .sort((a, b) => a.month.localeCompare(b.month))
      .map((m) => {
        cumulative += m.earned;
        return { ...m, cumulative, label: monthLabel(m.month), outNeg: -m.out };
      });
  }, [flow.monthly, rates, ready]);

  const totals = useMemo(() => {
    let moneyIn = 0;
    let moneyOut = 0;
    let earned = 0;
    if (rates != null) {
      for (const [ccy, b] of Object.entries(flow.byCurrency)) {
        const rate = rates[ccy];
        if (rate == null) continue;
        moneyIn += (b.deposits + b.sells + b.dividends + b.interest) * rate;
        moneyOut += (b.withdrawals + b.buys) * rate;
      }
      for (const [ccy, b] of Object.entries(book.byCurrency)) {
        const rate = rates[ccy];
        if (rate == null) continue;
        earned += b.banked * rate;
      }
      for (const [ccy, f] of Object.entries(flow.byCurrency)) {
        const rate = rates[ccy];
        if (rate == null) continue;
        earned += (f.dividends + f.interest) * rate;
      }
    }
    return { moneyIn, moneyOut, earned, cash: moneyIn - moneyOut };
  }, [book.byCurrency, flow.byCurrency, rates]);

  // Fees are stated in GBP by the broker, so they read as one group rather
  // than being split across the per-currency cards.
  const fees = useMemo(() => {
    const parts = { conversion: 0, stamp: 0, withholding: 0 };
    let other = 0;
    let total = 0;
    for (const t of txns) {
      if (!(t.feesGbp > 0)) continue;
      total += t.feesGbp;
      if (t.feeParts) {
        parts.conversion += t.feeParts.conversion;
        parts.stamp += t.feeParts.stamp;
        parts.withholding += t.feeParts.withholding;
      } else {
        other += t.feesGbp;
      }
    }
    return { ...parts, other, total };
  }, [txns]);

  const money = (v: number) => (ready ? formatDisplay(v, display) : "…");
  const signed = (v: number, ccy: string) => `${v >= 0 ? "+" : "−"}${native(Math.abs(v), ccy)}`;
  const hasCharts = monthly.length > 0;
  const best = monthly.length > 0 ? monthly.reduce((a, b) => (b.earned > a.earned ? b : a)) : null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] overflow-y-auto rounded-2xl sm:max-w-[560px] p-0 gap-0">
        <DialogHeader className="px-5 pt-5 pb-3">
          <DialogTitle className="text-base font-bold leading-none">Earnings breakdown</DialogTitle>
          <p className="mt-1 text-xs text-muted-foreground">Money in, money out, and what the book has earned.</p>
        </DialogHeader>
        <div className="space-y-3 px-5 pb-5">
          <div className="grid grid-cols-2 gap-2">
            <Stat label="Money in" value={money(totals.moneyIn)} tone="gain" hint="deposits · sells · dividends" />
            <Stat label="Money out" value={money(totals.moneyOut)} tone="loss" hint="buys · withdrawals" />
            <Stat label="Earned" value={money(totals.earned)} tone="gain" hint="gains + dividends + interest" />
            <Stat
              label="Cash left"
              value={money(totals.cash)}
              tone={totals.cash >= 0 ? "gain" : "loss"}
              hint="in − out"
            />
          </div>

          {hasCharts ? (
            <>
              <figure className="rounded-xl border border-border/60 bg-surface p-3">
                <figcaption className="flex items-baseline justify-between gap-2">
                  <span className="text-xs font-semibold">Money in vs out</span>
                  <span className="text-[0.62rem] text-muted-foreground">per month · {display}</span>
                </figcaption>
                <div className="mt-2 h-36" role="img" aria-label="Monthly money in and money out">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart
                      data={monthly}
                      margin={{ top: 4, right: 2, bottom: 0, left: 2 }}
                      barCategoryGap="24%"
                    >
                      <CartesianGrid
                        strokeDasharray="3 3"
                        stroke="var(--border)"
                        strokeOpacity={0.45}
                        vertical={false}
                      />
                      <XAxis
                        dataKey="label"
                        tick={{ fontSize: 9, fill: "var(--muted-foreground)" }}
                        axisLine={false}
                        tickLine={false}
                        interval="preserveStartEnd"
                        minTickGap={14}
                      />
                      <YAxis hide domain={["auto", "auto"]} />
                      <ReferenceLine y={0} stroke="var(--border)" strokeOpacity={0.9} />
                      <Tooltip
                        content={<FlowTip display={display} />}
                        cursor={{ fill: "var(--muted)", fillOpacity: 0.25 }}
                      />
                      <Bar dataKey="in" name="In" fill="var(--gain)" radius={[3, 3, 0, 0]} maxBarSize={18} />
                      <Bar dataKey="outNeg" name="Out" fill="var(--loss)" radius={[0, 0, 3, 3]} maxBarSize={18} />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              </figure>

              <figure className="rounded-xl border border-border/60 bg-surface p-3">
                <figcaption className="flex items-baseline justify-between gap-2">
                  <span className="text-xs font-semibold">What it earned</span>
                  <span className="text-[0.62rem] text-muted-foreground">monthly bars · running total</span>
                </figcaption>
                <div className="mt-2 h-36" role="img" aria-label="Earnings by month and cumulative earnings">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart
                      data={monthly}
                      margin={{ top: 4, right: 2, bottom: 0, left: 2 }}
                      barCategoryGap="30%"
                    >
                      <defs>
                        <linearGradient id="earnedCumGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="var(--primary)" stopOpacity={0.32} />
                          <stop offset="95%" stopColor="var(--primary)" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid
                        strokeDasharray="3 3"
                        stroke="var(--border)"
                        strokeOpacity={0.45}
                        vertical={false}
                      />
                      <XAxis
                        dataKey="label"
                        tick={{ fontSize: 9, fill: "var(--muted-foreground)" }}
                        axisLine={false}
                        tickLine={false}
                        interval="preserveStartEnd"
                        minTickGap={14}
                      />
                      <YAxis yAxisId="month" hide />
                      <YAxis yAxisId="cum" hide orientation="right" />
                      <Tooltip
                        content={<FlowTip display={display} />}
                        cursor={{ fill: "var(--muted)", fillOpacity: 0.25 }}
                      />
                      <Bar
                        yAxisId="month"
                        dataKey="earned"
                        name="Earned that month"
                        fill="var(--primary)"
                        fillOpacity={0.45}
                        radius={[3, 3, 0, 0]}
                        maxBarSize={16}
                      />
                      <Area
                        yAxisId="cum"
                        type="monotone"
                        dataKey="cumulative"
                        name="Total earned"
                        stroke="var(--primary)"
                        strokeWidth={2}
                        fill="url(#earnedCumGrad)"
                        dot={false}
                      />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
                {best && best.earned > 0 ? (
                  <p className="mt-1.5 text-[0.62rem] text-muted-foreground">
                    Best month <span className="font-semibold text-foreground">{best.label}</span> ·{" "}
                    {money(best.earned)} · {monthly.length} month{monthly.length === 1 ? "" : "s"} tracked
                  </p>
                ) : null}
              </figure>
            </>
          ) : (
            <p className="rounded-xl border border-dashed border-border/70 bg-surface px-3 py-3 text-xs text-muted-foreground">
              {ready
                ? "No dated cash movements yet — import a statement with buys, sells or dividends to see the monthly story."
                : "Waiting for FX rates to turn the book into one currency…"}
            </p>
          )}

          {fees.total > 0 ? (
            <div className="rounded-xl border border-border/60 bg-surface px-4 py-2.5">
              <p className="text-xs font-semibold text-muted-foreground">Fees paid · GBP</p>
              <div className="mt-1 space-y-1">
                <Group label="Transaction costs" />
                {fees.conversion > 0 ? (
                  <Row label="Currency conversion" value={native(fees.conversion, "GBP")} />
                ) : null}
                {fees.stamp > 0 ? <Row label="Stamp duty" value={native(fees.stamp, "GBP")} /> : null}
                {fees.withholding > 0 ? <Row label="Withholding tax" value={native(fees.withholding, "GBP")} /> : null}
                {fees.other > 0 ? <Row label="Other stated fees" value={native(fees.other, "GBP")} /> : null}
                <Row label="Total fees" value={native(fees.total, "GBP")} />
              </div>
            </div>
          ) : null}

          <details className="group rounded-xl border border-border/60 bg-surface">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-4 py-2.5 text-xs font-semibold">
              <span>
                Original amounts
                <span className="ml-1.5 font-normal text-muted-foreground">
                  {sources.length > 0 ? `· ${sources.join(", ")}` : ""}
                </span>
              </span>
              <ChevronDown className="size-4 text-muted-foreground transition-transform group-open:rotate-180" />
            </summary>
            <div className="space-y-2 px-3 pb-3">
              {sources.map((ccy) => {
                const b = book.byCurrency[ccy];
                const f = flow.byCurrency[ccy];
                if (!b && !f) return null;
                const banked = b?.banked ?? 0;
                const divs = b?.dividends ?? f?.dividends ?? 0;
                const intr = f?.interest ?? 0;
                const earned = banked + divs + intr;
                const depNet = (f?.deposits ?? 0) - (f?.withdrawals ?? 0);
                const principal = b?.principalReturned ?? 0;
                const gains = banked + divs + intr;
                const buys = f?.buys ?? 0;
                const cashLeft = buys - depNet - principal - gains;
                const net =
                  (f?.deposits ?? 0) - (f?.withdrawals ?? 0) + ((f?.sells ?? 0) + divs + intr) - (f?.buys ?? 0);
                return (
                  <div key={`ccy-${ccy}`} className="rounded-lg border border-border/40 bg-card/40 px-3 py-2.5">
                    <p className="text-xs font-semibold text-muted-foreground">
                      Original amounts · {currencySymbol(ccy) || "?"}
                    </p>
                    <div className="mt-1 space-y-1">
                      <Group label="Earned" />
                      <Row
                        label="Return (banked sells)"
                        value={signed(banked, ccy)}
                        tone={banked >= 0 ? "gain" : "loss"}
                      />
                      {divs > 0 ? <Row label="Dividends" value={`+${native(divs, ccy)}`} tone="gain" /> : null}
                      {intr > 0 ? <Row label="Interest on cash" value={`+${native(intr, ccy)}`} tone="gain" /> : null}
                      <Row label="Total earned" value={signed(earned, ccy)} tone={earned >= 0 ? "gain" : "loss"} />
                      {f ? (
                        <>
                          <Group label="Cash flow" />
                          <Row label="Deposited" value={`+${native(f.deposits, ccy)}`} tone="gain" />
                          {f.withdrawals > 0 ? (
                            <Row label="Withdrawn" value={`−${native(f.withdrawals, ccy)}`} tone="loss" />
                          ) : null}
                          <Row label="Paid in (buys)" value={native(buys, ccy)} />
                          <div className="ml-2 space-y-1 border-l-2 border-border/40 pl-2">
                            <Row label="from deposits" value={native(depNet, ccy)} />
                            <Row label="from returned principal" value={native(principal, ccy)} />
                            <Row label="from gains" value={signed(gains, ccy)} tone={gains >= 0 ? "gain" : "loss"} />
                            <Row label="left as cash" value={signed(cashLeft, ccy)} />
                          </div>
                          <Row label="Received (sells + dividends)" value={native(f.sells + divs, ccy)} />
                          <Row label="Reinvested (lifetime)" value={native(f.reinvested, ccy)} />
                          <Row label="Net cash (est.)" value={signed(net, ccy)} tone={net >= 0 ? undefined : "loss"} />
                          <Group label="Working now" />
                          <Row label="Invested (at cost)" value={native(f.investedNow, ccy)} />
                          <Row label="Reinvested (of that)" value={native(f.reinvestedNow, ccy)} />
                        </>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          </details>

          <p className="text-[0.68rem] leading-relaxed text-muted-foreground">
            Broker file totals first; the rest is computed from prices. Only earnings (gains, dividends, interest) count
            as reinvested: recycled principal and deposits never do. Buy funding always adds up: deposits plus returned
            principal plus gains minus cash left.
          </p>
        </div>
      </DialogContent>
    </Dialog>
  );
}
