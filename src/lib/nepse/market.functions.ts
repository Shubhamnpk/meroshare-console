import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { fetchTransactions, requireAuth } from "../meroshare/api.server";
import type { AuthContext } from "../meroshare/session.server";
import type { TransactionItem } from "../meroshare/types";
import { toNumber } from "../format";
import { DEMO_TRANSACTIONS } from "../meroshare/demo-data";
import {
  FEED_ATTRIBUTION,
  getAllFinancials,
  getChartSeries as fetchChartSeries,
  getDividends,
  getExchangeMessages,
  getFaceValues as fetchFaceValues,
  getIndexDailyBars as fetchIndexDailyBars,
  getIndexHistory,
  getIndices,
  getIpoArchive,
  getLivePrices,
  getMarketStatus,
  getMarketSummary,
  getPortfolioHistory,
  getPortfolioIntraday as fetchPortfolioIntraday,
  getScripDetail as fetchScripDetail,
  getScripFinancials as fetchScripFinancials,
  getScripFullHistory as fetchScripFullHistory,
  getYonepseHistory,
  getSectorIndices,
  getTopStocks,
} from "./feed.server";
import {
  getFloorSheetDates as fetchFloorSheetDates,
  getFloorSheetDay as fetchFloorSheetDay,
  getFloorSheetRange as fetchFloorSheetRange,
  getFloorSheetTrail as fetchFloorSheetTrail,
  getBrokers as fetchBrokers,
} from "./brokers.server";
import { parseNptEpoch, unitsHeldAt, type UnitSnapshot } from "./timeline";
import type {
  BrokerRow,
  ChartBar,
  ChartSeries,
  DailyBar,
  DividendRow,
  ExchangeMessageRow,
  FinancialReport,
  FloorSheetDay,
  FloorSheetManifest,
  FloorSheetTrail,
  IpoArchiveRow,
  LivePrice,
  MarketSnapshot,
  PortfolioHistoryPoint,
  PortfolioIntraday,
  PricePoint,
  SectorIndex,
  ScripDetail,
  ScripFinancials,
  TopStocks,
} from "./types";

export interface PortfolioTimeline {
  points: PortfolioHistoryPoint[];
  snapshots: Record<string, UnitSnapshot[]>;
  failed: { symbol: string; message: string }[];
}

export const MARKET_ATTRIBUTION = FEED_ATTRIBUTION;

export const getMarketSnapshot = createServerFn({ method: "GET" }).handler(async (): Promise<MarketSnapshot> => {
  await requireAuth();
  const [status, indices, summary, live] = await Promise.all([
    getMarketStatus(),
    getIndices(),
    getMarketSummary(),
    getLivePrices(),
  ]);
  return {
    status,
    indices,
    summary,
    prices: live.prices,
    stale: live.stale,
    fetchedAt: new Date().toISOString(),
  };
});

export const getMarketMovers = createServerFn({ method: "GET" }).handler(async (): Promise<TopStocks> => {
  await requireAuth();
  return getTopStocks();
});

export const getMarketSectors = createServerFn({ method: "GET" }).handler(async (): Promise<SectorIndex[]> => {
  await requireAuth();
  return getSectorIndices();
});

export const getScrip = createServerFn({ method: "POST" })
  .validator((input: unknown) => z.object({ symbol: z.string().trim().min(1).max(24) }).parse(input))
  .handler(async ({ data }): Promise<LivePrice | null> => {
    await requireAuth();
    const { prices } = await getLivePrices();
    const symbol = data.symbol.toUpperCase();
    return prices.find((p) => p.symbol === symbol) ?? null;
  });

export const getProposedDividends = createServerFn({ method: "GET" }).handler(async (): Promise<DividendRow[]> => {
  await requireAuth();
  return getDividends();
});

export const getIpoArchiveList = createServerFn({ method: "GET" }).handler(
  async (): Promise<{ upcoming: IpoArchiveRow[]; past: IpoArchiveRow[] }> => {
    await requireAuth();
    return getIpoArchive();
  },
);

export const getIndexGraph = createServerFn({ method: "POST" })
  .validator((input: unknown) => z.object({ indexName: z.string().trim().min(1).max(48) }).parse(input))
  .handler(async ({ data }): Promise<PricePoint[]> => {
    await requireAuth();
    return getIndexHistory(data.indexName);
  });

export const getIndexDailyHistory = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        indexName: z.string().trim().min(1).max(48),
        days: z.number().int().min(0).max(4000),
      })
      .parse(input),
  )
  .handler(async ({ data }): Promise<ChartBar[]> => {
    await requireAuth();
    return fetchIndexDailyBars(data.indexName, data.days);
  });

export const getPortfolioIntradaySeries = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        holdings: z
          .array(
            z.object({
              scrip: z.string().trim().min(1).max(24),
              units: z.number().min(0),
              price: z.number().min(0),
            }),
          )
          .max(200),
      })
      .parse(input),
  )
  .handler(async ({ data }): Promise<PortfolioIntraday> => {
    await requireAuth();
    return fetchPortfolioIntraday(data.holdings.map((h) => ({ symbol: h.scrip, units: h.units, price: h.price })));
  });

export const getScripDetail = createServerFn({ method: "POST" })
  .validator((input: unknown) => z.object({ symbol: z.string().trim().min(1).max(24) }).parse(input))
  .handler(async ({ data }): Promise<ScripDetail | null> => {
    await requireAuth();
    return fetchScripDetail(data.symbol);
  });

export const getScripFinancials = createServerFn({ method: "POST" })
  .validator((input: unknown) => z.object({ symbol: z.string().trim().min(1).max(24) }).parse(input))
  .handler(async ({ data }): Promise<ScripFinancials | null> => {
    await requireAuth();
    return fetchScripFinancials(data.symbol);
  });

export const getScripFullHistory = createServerFn({ method: "POST" })
  .validator((input: unknown) => z.object({ symbol: z.string().trim().min(1).max(24) }).parse(input))
  .handler(async ({ data }): Promise<DailyBar[]> => {
    await requireAuth();
    return fetchScripFullHistory(data.symbol);
  });

export const getScripFaceValues = createServerFn({ method: "POST" })
  .validator((input: unknown) => z.object({ symbols: z.array(z.string().trim().min(1).max(24)).max(200) }).parse(input))
  .handler(async ({ data }): Promise<Record<string, number>> => {
    await requireAuth();
    return fetchFaceValues(data.symbols);
  });

export const getNews = createServerFn({ method: "GET" }).handler(async (): Promise<ExchangeMessageRow[]> => {
  await requireAuth();
  return getExchangeMessages();
});

// ---------------------------------------------------------------------------
// Screener data – batch fetch everything needed for the Best Shares page
// ---------------------------------------------------------------------------

export interface ScreenerResearchData {
  dividends: Record<string, DividendRow[]>;
  faceValues: Record<string, number>;
  financials: Record<string, FinancialReport[]>;
}

const SCREENER_RESEARCH_TTL = 6 * 60 * 60_000;
let screenerResearchCache: { value: ScreenerResearchData; expiresAt: number } | null = null;
let screenerResearchPending: Promise<ScreenerResearchData> | null = null;

async function loadScreenerResearchData(): Promise<ScreenerResearchData> {
  const [live, allDividends, allFinancials] = await Promise.all([
    getLivePrices(),
    getDividends(),
    getAllFinancials(),
  ]);

  // Fetch face values for all symbols (batched, max 200 per call)
  const symbols = live.prices.map((p) => p.symbol);
  const faceValues: Record<string, number> = {};
  for (let i = 0; i < symbols.length; i += 200) {
    const batch = symbols.slice(i, i + 200);
    const batchFv = await fetchFaceValues(batch);
    Object.assign(faceValues, batchFv);
  }

  // Group dividends by symbol (sorted by announcement date, newest first)
  const dividendsBySymbol: Record<string, DividendRow[]> = {};
  for (const d of allDividends) {
    const key = d.symbol.toUpperCase();
    if (!dividendsBySymbol[key]) dividendsBySymbol[key] = [];
    dividendsBySymbol[key].push(d);
  }
  for (const key of Object.keys(dividendsBySymbol)) {
    dividendsBySymbol[key]?.sort((a, b) => (b.announcementDate ?? "").localeCompare(a.announcementDate ?? ""));
  }

  // Convert financials Map to plain object
  const financials: Record<string, FinancialReport[]> = {};
  for (const [sym, reports] of allFinancials) {
    financials[sym] = reports;
  }

  return {
    dividends: dividendsBySymbol,
    faceValues,
    financials,
  };
}

export const getScreenerResearchData = createServerFn({ method: "GET" }).handler(
  async (): Promise<ScreenerResearchData> => {
    await requireAuth();
    const now = Date.now();
    if (screenerResearchCache && screenerResearchCache.expiresAt > now) return screenerResearchCache.value;
    if (screenerResearchPending) return screenerResearchPending;

    const pending = loadScreenerResearchData().then((value) => {
      // Do not cache a temporary upstream outage as an empty research bundle.
      if (
        Object.keys(value.dividends).length &&
        Object.keys(value.faceValues).length &&
        Object.keys(value.financials).length
      ) {
        screenerResearchCache = { value, expiresAt: Date.now() + SCREENER_RESEARCH_TTL };
      }
      return value;
    });
    screenerResearchPending = pending;
    try {
      return await pending;
    } finally {
      if (screenerResearchPending === pending) screenerResearchPending = null;
    }
  },
);

/**
 * Fetch daily bars for a list of symbols (for RSI calculation).
 * Returns a map of symbol → DailyBar[].
 */
export const getScripBarsBatch = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        symbols: z.array(z.string().trim().min(1).max(24)).max(50),
      })
      .parse(input),
  )
  .handler(async ({ data }): Promise<Record<string, DailyBar[]>> => {
    await requireAuth();
    const result: Record<string, DailyBar[]> = {};
    await Promise.all(
      data.symbols.map(async (symbol) => {
        try {
          const bars = await getYonepseHistory(symbol, 30);
          if (bars.length > 0) result[symbol.toUpperCase()] = bars;
        } catch {
          // skip failed fetches
        }
      }),
    );
    return result;
  });

export const getPortfolioHistorySeries = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        holdings: z.array(z.object({ scrip: z.string().trim().min(1).max(24), units: z.number().min(0) })).max(200),
        months: z.number().int().min(0).max(120),
        granularity: z.enum(["day", "month", "year"]).default("day"),
        // Frozen holding: epoch-second cutoff; units collapse to what was held
        // at that moment and stay constant on every point (later trades ignored).
        freezeCutoff: z.number().int().min(1).max(4102444800).optional(),
      })
      .parse(input),
  )
  .handler(async ({ data }): Promise<PortfolioTimeline> => {
    const freezeCutoff = data.freezeCutoff ?? null;
    const frozenSnaps = (snaps: UnitSnapshot[]): UnitSnapshot[] =>
      freezeCutoff == null ? snaps : [{ time: 0, units: unitsHeldAt(snaps, freezeCutoff) }];
    const auth = await requireAuth();
    if (auth.demo) {
      const wanted = new Set(data.holdings.map((h) => h.scrip.toUpperCase()));
      const snapshotsBySymbol = new Map<string, UnitSnapshot[]>();
      for (const t of DEMO_TRANSACTIONS) {
        const key = String(
          (t as Record<string, unknown>)["script"] ?? (t as Record<string, unknown>)["scrip"] ?? "",
        ).toUpperCase();
        if (!wanted.has(key)) continue;
        const time = parseNptEpoch((t as Record<string, unknown>)["transactionDate"] as string);
        if (time == null) continue;
        const snap: UnitSnapshot = {
          time,
          units: Math.max(
            0,
            toNumber(
              (t as Record<string, unknown>)["balanceAfterTransaction"] ??
                (t as Record<string, unknown>)["balAfterTrans"],
            ),
          ),
        };
        const arr = snapshotsBySymbol.get(key);
        if (arr) arr.push(snap);
        else snapshotsBySymbol.set(key, [snap]);
      }
      for (const arr of snapshotsBySymbol.values()) arr.sort((a, b) => a.time - b.time);
      const timelines = [...snapshotsBySymbol.entries()].map(([symbol, snapshots]) => ({
        symbol,
        snapshots: frozenSnaps(snapshots),
      }));
      const failed = [...wanted]
        .filter((s) => !snapshotsBySymbol.has(s))
        .map((symbol) => ({
          symbol,
          message: "No transactions found for this stock in demo portfolio.",
        }));
      const points = await getPortfolioHistory(timelines, data.granularity, data.months);
      return {
        points,
        snapshots: Object.fromEntries(timelines.map((t) => [t.symbol, t.snapshots])),
        failed,
      };
    }
    const wanted = new Set(data.holdings.map((h) => h.scrip.toUpperCase()));

    let all: TransactionItem[] = [];
    let truncated = false;
    let fetchError: unknown = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fetchAllTransactions(auth);
        all = res.rows;
        truncated = res.truncated;
        fetchError = null;
        break;
      } catch (err) {
        fetchError = err;
        await new Promise((r) => setTimeout(r, 350));
      }
    }
    if (fetchError) {
      const message = errorMessageOf(fetchError);
      return {
        points: [],
        snapshots: {},
        failed: [...wanted].map((symbol) => ({ symbol, message })),
      };
    }

    const snapshotsBySymbol = new Map<string, UnitSnapshot[]>();
    for (const t of all) {
      const key = String(t.script ?? "").toUpperCase();
      if (!wanted.has(key)) continue;
      const time = parseNptEpoch(t.transactionDate);
      if (time == null) continue;
      const snap: UnitSnapshot = {
        time,
        units: Math.max(0, toNumber(t.balanceAfterTransaction ?? t["balAfterTrans"])),
      };
      const arr = snapshotsBySymbol.get(key);
      if (arr) arr.push(snap);
      else snapshotsBySymbol.set(key, [snap]);
    }
    for (const arr of snapshotsBySymbol.values()) arr.sort((a, b) => a.time - b.time);

    const timelines = [...snapshotsBySymbol.entries()].map(([symbol, snapshots]) => ({
      symbol,
      snapshots: frozenSnaps(snapshots),
    }));
    const failed = [...wanted]
      .filter((s) => !snapshotsBySymbol.has(s))
      .map((symbol) => ({
        symbol,
        message: truncated
          ? "Not enough transaction history fetched to reach this stock."
          : "No transactions found for this stock in your demat history.",
      }));

    const points = await getPortfolioHistory(timelines, data.granularity, data.months);
    return {
      points,
      snapshots: Object.fromEntries(timelines.map((t) => [t.symbol, t.snapshots])),
      failed,
    };
  });

const TRANSACTION_PAGE_SIZE = 500;
const MAX_TRANSACTION_PAGES = 12;

async function fetchAllTransactions(auth: AuthContext): Promise<{
  rows: TransactionItem[];
  truncated: boolean;
}> {
  const first = await fetchTransactions(auth, {
    symbol: null,
    page: 1,
    size: TRANSACTION_PAGE_SIZE,
  });
  const rows = [...(first.transactionView ?? [])];
  const total = first.totalItems ?? rows.length;
  const pages = Math.min(MAX_TRANSACTION_PAGES, Math.max(1, Math.ceil(total / TRANSACTION_PAGE_SIZE)));
  for (let page = 2; page <= pages; page++) {
    const next = await fetchTransactions(auth, { symbol: null, page, size: TRANSACTION_PAGE_SIZE });
    rows.push(...(next.transactionView ?? []));
  }
  return { rows, truncated: rows.length < total };
}

function errorMessageOf(err: unknown): string {
  return err instanceof Error && err.message
    ? err.message
    : typeof err === "string" && err.trim()
      ? err.trim()
      : "Request failed";
}

export const getChartData = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        symbol: z.string().trim().min(1).max(24),
        range: z.enum(["1D", "1W", "1M", "3M", "6M", "1Y", "3Y", "5Y", "MAX"]).default("1Y"),
      })
      .parse(input),
  )
  .handler(async ({ data }): Promise<ChartSeries> => {
    await requireAuth();
    return fetchChartSeries(data.symbol, data.range);
  });

export const getBrokerDirectory = createServerFn({ method: "GET" }).handler(async (): Promise<BrokerRow[]> => {
  await requireAuth();
  return fetchBrokers();
});

export const getFloorSheetDates = createServerFn({ method: "GET" }).handler(async (): Promise<FloorSheetManifest> => {
  await requireAuth();
  return fetchFloorSheetDates();
});

export const getFloorSheetDayData = createServerFn({ method: "POST" })
  .validator((input: unknown) => z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).parse(input))
  .handler(async ({ data }): Promise<FloorSheetDay | null> => {
    await requireAuth();
    return fetchFloorSheetDay(data.date);
  });

export const getFloorSheetRangeData = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      })
      .parse(input),
  )
  .handler(async ({ data }): Promise<FloorSheetDay | null> => {
    await requireAuth();
    return fetchFloorSheetRange(data.from, data.to);
  });

export const getFloorSheetTrailData = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        dateTo: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .nullish(),
        brokerCode: z.string().trim().max(12).nullish(),
        symbol: z.string().trim().max(24).nullish(),
        contractId: z.string().trim().max(32).nullish(),
        limit: z.number().int().min(1).max(60_000).nullish(),
        order: z.enum(["newest", "oldest"]).nullish(),
      })
      .parse(input),
  )
  .handler(async ({ data }): Promise<FloorSheetTrail | null> => {
    await requireAuth();
    return fetchFloorSheetTrail(
      data.date,
      {
        dateTo: data.dateTo ?? null,
        brokerCode: data.brokerCode ?? null,
        symbol: data.symbol ?? null,
        contractId: data.contractId ?? null,
      },
      data.limit ?? undefined,
      data.order ?? undefined,
    );
  });
