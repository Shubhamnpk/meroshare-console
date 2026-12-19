import { queryOptions } from "@tanstack/react-query";
import { getCurrentUser } from "./meroshare/auth.functions";
import {
  getEnrichedPortfolio,
  getHoldingSymbols,
  getInvestmentSummary,
  getOwnDetail,
  getPortfolio,
  getTransactions,
  getWaccPending,
  getWaccReport,
  getWaccScrips,
} from "./meroshare/portfolio.functions";
import {
  getApplicableIssues,
  getApplicationDetails,
  getApplicationReports,
  getCurrentIssues,
  getOldApplicationReports,
} from "./meroshare/ipo.functions";
import { getAccountProfile, getActivityLog, getBanks, getMyDetail } from "./meroshare/account.functions";
import {
  getBrokerDirectory,
  getChartData,
  getFloorSheetDates as getFloorSheetDateList,
  getFloorSheetDayData,
  getFloorSheetRangeData,
  getFloorSheetTrailData,
  getIndexDailyHistory,
  getIndexGraph,
  getIpoArchiveList,
  getMarketMovers,
  getMarketSectors,
  getMarketSnapshot,
  getNews,
  getPortfolioHistorySeries,
  getPortfolioIntradaySeries,
  getProposedDividends,
  getScripBarsBatch,
  getScripDetail,
  getScripFaceValues,
  getScripFinancials,
  getScripFullHistory,
  getScreenerResearchData,
} from "./nepse/market.functions";
import {
  getEdisTransferActive,
  getEdisTransferDetail,
  getEdisNodel,
  getEdisDisclaimer,
  checkEdisPoolAccountFn,
  checkEdisWaccLeftFn,
} from "./meroshare/edis.functions";
import {
  getWorldHistory,
  getWorldQuote,
  getGlobalValuation,
  getWorldSearch,
  getWorldCompany,
  getGlobalHistory,
  getGlobalDaySeries,
  getWorldIntraday,
  getFxRates,
} from "./world/market.functions";
import type { GlobalValuationRow } from "./world/market.functions";
import type { GlobalHistoryPoint, WorldRange, WorldTick } from "./world/feed.server";
import type { ChartRange, FloorSheetTrail, PortfolioGranularity } from "./nepse/types";
import { brokerVaultStatus, listBrokerConnections } from "./brokers/brokers.functions";
import {
  getBrokerBanks,
  getBrokerCompanyInfo,
  getBrokerDocUrls,
  getBrokerGeoLabels,
  getBrokerKycBundle,
  getBrokerDepth,
  getBrokerDirectStatus,
  getBrokerFundTransactions,
  getBrokerFunds,
  getBrokerHoldings,
  getBrokerTriggers,
  getBrokerMarketStatus,
  getBrokerOrderBook,
  getBrokerOrderHistory,
  getBrokerAmoList,
  getBrokerQuote,
  getBrokerStatement,
  getBrokerTickets,
  getBrokerTradeBook,
  getBrokerWatchlists,
  getBrokerWatchlistSymbols,
} from "./brokers/brokers.functions";
import { getUdfHistory } from "./charts/udf.functions";
import type { BrokerId } from "./brokers/types";
import type { MfPipelineType } from "./mutual-funds/types";
import {
  getMfApprovalList,
  getMfDebentureData,
  getMfDebentureListData,
  getMfFeedHealthData,
  getMfManagerDetailData,
  getMfManagerFactSheet,
  getMfManagerHoldingsMap,
  getMfManagerList,
  getMfManagerProductData,
  getMfMarketHoldingsMap,
  getMfPerformanceData,
  getMfPipelineByType,
  getMfPipelineData,
  getMfPipelineOverviewData,
  getMfProductCatalog,
  getMfSchemeDetail,
  getMfSchemeList,
} from "./mutual-funds/funds.functions";
import { getSipLandscape, getSipSimulation } from "./mutual-funds/sip.functions";
import { isoDate } from "./format";

const MF_CATALOG_STALE_TIME = 6 * 60 * 60_000;
const MF_CATALOG_GC_TIME = 12 * 60 * 60_000;

export const marketSnapshotQuery = () =>
  queryOptions({
    queryKey: ["market-snapshot"],
    queryFn: () => getMarketSnapshot(),
    staleTime: 60_000,
  });

export const marketMoversQuery = () =>
  queryOptions({
    queryKey: ["market-movers"],
    queryFn: () => getMarketMovers(),
    staleTime: 60_000,
  });

export const marketSectorsQuery = () =>
  queryOptions({
    queryKey: ["market-sectors"],
    queryFn: () => getMarketSectors(),
    staleTime: 5 * 60_000,
  });

export const dividendsQuery = () =>
  queryOptions({
    queryKey: ["dividends"],
    queryFn: () => getProposedDividends(),
    staleTime: 6 * 60 * 60_000,
    gcTime: 12 * 60 * 60_000,
  });

export const ipoArchiveQuery = () =>
  queryOptions({
    queryKey: ["ipo-archive"],
    queryFn: () => getIpoArchiveList(),
    staleTime: 6 * 60 * 60_000,
    gcTime: 12 * 60 * 60_000,
  });

export const indexGraphQuery = (indexName: string) =>
  queryOptions({
    queryKey: ["index-graph", indexName],
    queryFn: () => getIndexGraph({ data: { indexName } }),
    staleTime: 5 * 60_000,
  });

export const indexDailyQuery = (indexName: string, days: number, enabled = true) =>
  queryOptions({
    queryKey: ["index-daily", indexName, days],
    queryFn: () => getIndexDailyHistory({ data: { indexName, days } }),
    enabled,
    staleTime: 30 * 60_000,
  });

export const scripDetailQuery = (symbol: string | null) =>
  queryOptions({
    queryKey: ["scrip-detail", symbol],
    queryFn: () => getScripDetail({ data: { symbol: symbol ?? "" } }),
    enabled: Boolean(symbol),
    staleTime: 5 * 60_000,
  });

export const scripFinancialsQuery = (symbol: string | null) =>
  queryOptions({
    queryKey: ["scrip-financials", symbol],
    queryFn: () => getScripFinancials({ data: { symbol: symbol ?? "" } }),
    enabled: Boolean(symbol),
    staleTime: 6 * 60 * 60_000,
    gcTime: 12 * 60 * 60_000,
  });

export const scripFullHistoryQuery = (symbol: string | null) =>
  queryOptions({
    queryKey: ["scrip-full-history", symbol],
    queryFn: () => getScripFullHistory({ data: { symbol: symbol ?? "" } }),
    enabled: Boolean(symbol),
    staleTime: 30 * 60_000,
    gcTime: 60 * 60_000,
  });

export const faceValuesQuery = (symbols: string[]) =>
  queryOptions({
    queryKey: ["face-values", JSON.stringify([...symbols].sort())],
    queryFn: () => getScripFaceValues({ data: { symbols } }),
    enabled: symbols.length > 0,
    staleTime: 6 * 60 * 60_000,
    gcTime: 12 * 60 * 60_000,
  });

export const exchangeMessagesQuery = (enabled = true) =>
  queryOptions({
    queryKey: ["exchange-messages"],
    queryFn: () => getNews(),
    enabled,
    staleTime: 30 * 60_000,
  });

export const portfolioHistoryQuery = (
  holdings: { scrip: string; units: number }[],
  months: number,
  granularity: PortfolioGranularity,
  enabled = true,
  freezeCutoff: number | null = null,
) =>
  queryOptions({
    queryKey: [
      "portfolio-history",
      months,
      granularity,
      JSON.stringify(holdings.map((h) => [h.scrip, h.units])),
      freezeCutoff,
    ],
    queryFn: () =>
      getPortfolioHistorySeries({
        data: { holdings, months, granularity, ...(freezeCutoff != null ? { freezeCutoff } : {}) },
      }),
    enabled: enabled && holdings.length > 0,
    staleTime: 30 * 60_000,
  });

export const portfolioIntradayQuery = (holdings: { scrip: string; units: number; price: number }[], enabled = true) =>
  queryOptions({
    queryKey: ["portfolio-intraday", JSON.stringify(holdings.map((h) => [h.scrip, h.units]))],
    queryFn: () => getPortfolioIntradaySeries({ data: { holdings } }),
    enabled: enabled && holdings.length > 0,
    staleTime: 60_000,
  });

export const enrichedPortfolioQuery = () =>
  queryOptions({
    queryKey: ["enriched-portfolio"],
    queryFn: () => getEnrichedPortfolio(),
    // Includes live prices; match the market snapshot freshness without
    // reloading the user's CDSC holdings on every brief focus change.
    staleTime: 60_000,
  });

export const currentIssuesQuery = () =>
  queryOptions({
    queryKey: ["current-issues"],
    queryFn: () => getCurrentIssues(),
    staleTime: 5 * 60_000,
  });

export const sessionQuery = () =>
  queryOptions({
    queryKey: ["session"],
    queryFn: () => getCurrentUser(),
    staleTime: 60_000,
  });

export const brokerConnectionsQuery = () =>
  queryOptions({
    queryKey: ["broker-connections"],
    queryFn: async () => {
      const real = await listBrokerConnections();
      try {
        if (typeof window !== "undefined") {
          const { loadYoWallet } = await import("@/lib/yobroker/store");
          const w = loadYoWallet(null);
          if (w.active) {
            const hasYo = real.some((c) => c.brokerId === "yobroker");
            if (!hasYo) {
              return [
                ...real,
                {
                  brokerId: "yobroker" as const,
                  username: "paper@yo.local",
                  displayName: "Yo Broker (Paper)",
                  connectedAt: w.createdAt,
                  lastTestedAt: new Date().toISOString(),
                },
              ];
            }
          }
        }
      } catch {}
      return real;
    },
    staleTime: 30_000,
    retry: false,
  });

export const brokerVaultStatusQuery = () =>
  queryOptions({
    queryKey: ["broker-vault-status"],
    queryFn: () => brokerVaultStatus(),
    staleTime: 60_000,
    retry: false,
  });

export const brokerQuoteQuery = (brokerId: BrokerId | null, symbol: string | null) =>
  queryOptions({
    queryKey: ["broker-quote", brokerId, symbol],
    queryFn: async () => {
      if (brokerId === "yobroker" && symbol) {
        const { getMarketSnapshot } = await import("@/lib/nepse/market.functions");
        try {
          const snap = await getMarketSnapshot();
          const p = snap.prices.find((x) => x.symbol === symbol.toUpperCase());
          if (!p) return null;
          return {
            symbol: p.symbol,
            ltp: p.ltp,
            change: p.change,
            changePercent: p.percentChange,
            open: p.ltp,
            high: p.high,
            low: p.low,
            close: p.previousClose,
            volume: p.volume,
            turnover: p.turnover,
            bidQty: null,
            bidPrice: null,
            offerQty: null,
            offerPrice: null,
            weekHigh52: p.fiftyTwoWeekHigh,
            weekLow52: p.fiftyTwoWeekLow,
            lastTradeTime: p.lastUpdated,
          };
        } catch {
          return null;
        }
      }
      return getBrokerQuote({ data: { brokerId: brokerId!, symbol: symbol! } });
    },
    enabled: Boolean(brokerId && symbol),
    staleTime: 15_000,
    refetchInterval: 30_000,
    retry: false,
  });

export const brokerDepthQuery = (brokerId: BrokerId | null, symbol: string | null) =>
  queryOptions({
    queryKey: ["broker-depth", brokerId, symbol],
    queryFn: async () => {
      if (brokerId === "yobroker") {
        return { errorCode: 0, message: "Paper depth", bids: [], asks: [] };
      }
      return getBrokerDepth({ data: { brokerId: brokerId!, symbol: symbol! } });
    },
    enabled: Boolean(brokerId && symbol),
    staleTime: 15_000,
    refetchInterval: 30_000,
    retry: false,
  });

export const brokerHoldingsQuery = (brokerId: BrokerId | null) =>
  queryOptions({
    queryKey: ["broker-holdings", brokerId],
    queryFn: async () => {
      if (brokerId === "yobroker") {
        const { loadYoWallet } = await import("@/lib/yobroker/store");
        const w = loadYoWallet(null);
        return w.holdings.map((h) => ({
          symbol: h.symbol,
          availableQty: h.qty,
          closePrice: h.avgCost,
          marketValue: h.qty * h.avgCost,
        }));
      }
      return getBrokerHoldings({ data: { brokerId: brokerId! } });
    },
    enabled: Boolean(brokerId),
    staleTime: 60_000,
    retry: false,
  });

export interface BrokerRange {
  fromDate?: string | undefined;
  toDate?: string | undefined;
}

export const brokerOrderBookQuery = (brokerId: BrokerId | null, range?: BrokerRange) =>
  queryOptions({
    queryKey: ["broker-order-book", brokerId, range?.fromDate ?? "", range?.toDate ?? ""],
    queryFn: async () => {
      if (brokerId === "yobroker") {
        const { loadYoWallet } = await import("@/lib/yobroker/store");
        const { yoToOrders } = await import("@/lib/yobroker/adapter");
        return yoToOrders(loadYoWallet(null));
      }
      return getBrokerOrderBook({
        data: { brokerId: brokerId!, fromDate: range?.fromDate, toDate: range?.toDate },
      });
    },
    enabled: Boolean(brokerId),
    staleTime: 20_000,
    retry: false,
  });

export const brokerTradeBookQuery = (brokerId: BrokerId | null, range?: BrokerRange) =>
  queryOptions({
    queryKey: ["broker-trade-book", brokerId, range?.fromDate ?? "", range?.toDate ?? ""],
    queryFn: async () => {
      if (brokerId === "yobroker") {
        const { loadYoWallet } = await import("@/lib/yobroker/store");
        const { yoToTrades } = await import("@/lib/yobroker/adapter");
        return yoToTrades(loadYoWallet(null));
      }
      return getBrokerTradeBook({
        data: { brokerId: brokerId!, fromDate: range?.fromDate, toDate: range?.toDate },
      });
    },
    enabled: Boolean(brokerId),
    staleTime: 30_000,
    retry: false,
  });

export const brokerAmoListQuery = (brokerId: BrokerId | null) =>
  queryOptions({
    queryKey: ["broker-amo-list", brokerId],
    queryFn: async () => {
      if (brokerId === "yobroker") return [];
      return getBrokerAmoList({ data: { brokerId: brokerId! } });
    },
    enabled: Boolean(brokerId),
    staleTime: 20_000,
    retry: false,
  });

export const brokerOrderHistoryQuery = (brokerId: BrokerId | null, orderId: string | null) =>
  queryOptions({
    queryKey: ["broker-order-history", brokerId, orderId],
    queryFn: async () => {
      if (brokerId === "yobroker") return [];
      return getBrokerOrderHistory({ data: { brokerId: brokerId!, orderId: orderId! } });
    },
    enabled: Boolean(brokerId && orderId),
    staleTime: 20_000,
    retry: false,
  });

export const brokerCompanyInfoQuery = (brokerId: BrokerId | null, symbol: string | null) =>
  queryOptions({
    queryKey: ["broker-company-info", brokerId, symbol],
    queryFn: async () => {
      if (brokerId === "yobroker") return null;
      return getBrokerCompanyInfo({ data: { brokerId: brokerId!, symbol: symbol! } });
    },
    enabled: Boolean(brokerId && symbol),
    staleTime: 10 * 60_000,
    retry: false,
  });

export const brokerMarketStatusQuery = (brokerId: BrokerId | null) =>
  queryOptions({
    queryKey: ["broker-market-status", brokerId],
    queryFn: async () => {
      if (brokerId === "yobroker") {
        const { getMarketStatus } = await import("@/lib/nepse/feed.server");
        try {
          const s = await getMarketStatus();
          return { status: s.isOpen ? "OPEN" : "CLOSED", isOpen: s.isOpen };
        } catch {
          return { status: "UNKNOWN", isOpen: false };
        }
      }
      return getBrokerMarketStatus({ data: { brokerId: brokerId! } });
    },
    enabled: Boolean(brokerId),
    staleTime: 30_000,
    refetchInterval: 60_000,
    retry: false,
  });

export const brokerTicketsQuery = (brokerId: BrokerId | null) =>
  queryOptions({
    queryKey: ["broker-tickets", brokerId],
    queryFn: async () => {
      if (brokerId === "yobroker") return [];
      return getBrokerTickets({ data: { brokerId: brokerId! } });
    },
    enabled: Boolean(brokerId),
    staleTime: 60_000,
    retry: false,
  });

export const brokerStatementQuery = (
  brokerId: BrokerId | null,
  range?: { fromDate?: string; toDate?: string } | null,
) =>
  queryOptions({
    queryKey: ["broker-statement", brokerId, range?.fromDate ?? "", range?.toDate ?? ""],
    queryFn: async () => {
      if (brokerId === "yobroker") {
        const { loadYoWallet } = await import("@/lib/yobroker/store");
        const { yoToStatement } = await import("@/lib/yobroker/adapter");
        return yoToStatement(loadYoWallet(null));
      }
      return getBrokerStatement({
        data: {
          brokerId: brokerId!,
          ...(range?.fromDate ? { fromDate: range.fromDate } : {}),
          ...(range?.toDate ? { toDate: range.toDate } : {}),
        },
      });
    },
    enabled: Boolean(brokerId),
    staleTime: 60_000,
    retry: false,
  });

export const brokerTriggersQuery = (brokerId: BrokerId | null) =>
  queryOptions({
    queryKey: ["broker-triggers", brokerId],
    queryFn: async () => {
      if (brokerId === "yobroker") return [];
      return getBrokerTriggers({ data: { brokerId: brokerId! } });
    },
    enabled: Boolean(brokerId),
    staleTime: 30_000,
    retry: false,
  });

export const brokerDirectStatusQuery = (brokerId: BrokerId | null) =>
  queryOptions({
    queryKey: ["broker-direct-status", brokerId],
    queryFn: async () => {
      if (brokerId === "yobroker") return null;
      return getBrokerDirectStatus({ data: { brokerId: brokerId! } });
    },
    enabled: Boolean(brokerId),
    staleTime: 5 * 60_000,
    retry: false,
  });

export const brokerFundsQuery = (brokerId: BrokerId | null) =>
  queryOptions({
    queryKey: ["broker-funds", brokerId],
    queryFn: async () => {
      if (brokerId === "yobroker") {
        const { loadYoWallet } = await import("@/lib/yobroker/store");
        const { yoToFunds } = await import("@/lib/yobroker/adapter");
        const w = loadYoWallet(null);
        const holdingsValue = w.holdings.reduce((s, h) => s + h.qty * h.avgCost, 0);
        return yoToFunds(w, holdingsValue);
      }
      return getBrokerFunds({ data: { brokerId: brokerId! } });
    },
    enabled: Boolean(brokerId),
    staleTime: 60_000,
    retry: false,
  });

export const brokerBanksQuery = (brokerId: BrokerId | null) =>
  queryOptions({
    queryKey: ["broker-banks", brokerId],
    queryFn: async () => {
      if (brokerId === "yobroker") return [];
      return getBrokerBanks({ data: { brokerId: brokerId! } });
    },
    enabled: Boolean(brokerId),
    staleTime: 5 * 60_000,
    retry: false,
  });

export const brokerKycBundleQuery = (brokerId: BrokerId | null) =>
  queryOptions({
    queryKey: ["broker-kyc", brokerId],
    queryFn: async () => {
      if (brokerId === "yobroker") return { ssa: null, client: null, branches: [] };
      return getBrokerKycBundle({ data: { brokerId: brokerId! } });
    },
    enabled: Boolean(brokerId),
    staleTime: 10 * 60_000,
    retry: false,
  });

export const brokerGeoLabelsQuery = (
  brokerId: BrokerId | null,
  points: { key: string; lat: number; lng: number }[],
  active = true,
) =>
  queryOptions({
    queryKey: ["broker-geo", brokerId, points.map((p) => `${p.key}:${p.lat},${p.lng}`).join("|")],
    queryFn: async () => {
      if (brokerId === "yobroker" || points.length === 0)
        return { labels: {} as Record<string, { line: string; mapUrl: string }> };
      return getBrokerGeoLabels({ data: { brokerId: brokerId!, points } });
    },
    enabled: Boolean(brokerId) && points.length > 0 && active,
    staleTime: 24 * 60 * 60_000,
    retry: false,
  });

export const brokerDocUrlsQuery = (brokerId: BrokerId | null, keys: string[], active = true) =>
  queryOptions({
    queryKey: ["broker-doc-urls", brokerId, keys.join("|")],
    queryFn: async () => {
      if (brokerId === "yobroker" || keys.length === 0) return { urls: {} as Record<string, string> };
      return getBrokerDocUrls({ data: { brokerId: brokerId!, keys } });
    },
    enabled: Boolean(brokerId) && keys.length > 0 && active,
    staleTime: 30 * 60_000,
    retry: false,
  });

export const brokerWatchlistsQuery = (brokerId: BrokerId | null) =>
  queryOptions({
    queryKey: ["broker-watchlists", brokerId],
    queryFn: async () => {
      if (brokerId === "yobroker") return { templates: [] };
      return getBrokerWatchlists({ data: { brokerId: brokerId! } });
    },
    enabled: Boolean(brokerId),
    staleTime: 30_000,
    retry: false,
  });

export const brokerWatchlistSymbolsQuery = (brokerId: BrokerId | null, template: string | null) =>
  queryOptions({
    queryKey: ["broker-watchlist-symbols", brokerId, template],
    queryFn: async () => {
      if (brokerId === "yobroker") return [];
      return getBrokerWatchlistSymbols({ data: { brokerId: brokerId!, template: template! } });
    },
    enabled: Boolean(brokerId && template),
    staleTime: 30_000,
    retry: false,
  });

export const udfHistoryQuery = (
  symbol: string | null,
  range: import("./charts/udf").ChartRange | null,
  intradayRes?: import("./charts/udf").UdfResolution | null,
) =>
  queryOptions({
    queryKey: ["udf-history", symbol, range, intradayRes ?? ""],
    queryFn: () => getUdfHistory({ data: { symbol: symbol!, range: range!, intradayRes: intradayRes ?? null } }),
    enabled: Boolean(symbol && range),
    staleTime: range === "1D" ? 15_000 : 60_000,
    refetchInterval: range === "1D" ? 15_000 : false,
    refetchIntervalInBackground: range === "1D",
    retry: false,
  });

export interface FundTxnFilters {
  search?: string | undefined;
  transactionType?: string | undefined;
  status?: string | undefined;
  fromDate?: string | undefined;
  toDate?: string | undefined;
  page?: number | undefined;
}

export const brokerFundTxnsQuery = (brokerId: BrokerId | null, filters?: FundTxnFilters) =>
  queryOptions({
    queryKey: [
      "broker-fund-txns",
      brokerId,
      filters?.search ?? "",
      filters?.transactionType ?? "",
      filters?.status ?? "",
      filters?.fromDate ?? "",
      filters?.toDate ?? "",
      filters?.page ?? 1,
    ],
    queryFn: async () => {
      if (brokerId === "yobroker") {
        const { loadYoWallet } = await import("@/lib/yobroker/store");
        const { yoToFundTxns } = await import("@/lib/yobroker/adapter");
        return yoToFundTxns(loadYoWallet(null), filters?.page ?? 1, 20);
      }
      return getBrokerFundTransactions({
        data: {
          brokerId: brokerId!,
          ...(filters?.search ? { search: filters.search } : {}),
          ...(filters?.transactionType ? { transactionType: filters.transactionType } : {}),
          ...(filters?.status ? { status: filters.status } : {}),
          ...(filters?.fromDate ? { fromDate: filters.fromDate } : {}),
          ...(filters?.toDate ? { toDate: filters.toDate } : {}),
          page: filters?.page ?? 1,
        },
      });
    },
    enabled: Boolean(brokerId),
    staleTime: 30_000,
    retry: false,
  });

export const ownDetailQuery = () =>
  queryOptions({
    queryKey: ["own-detail"],
    queryFn: () => getOwnDetail(),
    staleTime: 5 * 60_000,
  });

export const portfolioQuery = () =>
  queryOptions({
    queryKey: ["portfolio"],
    queryFn: () => getPortfolio(),
    staleTime: 30_000,
    refetchInterval: 60_000,
  });

export const holdingSymbolsQuery = () =>
  queryOptions({
    queryKey: ["holding-symbols"],
    queryFn: () => getHoldingSymbols(),
    staleTime: 5 * 60_000,
  });

export const waccScripsQuery = () =>
  queryOptions({
    queryKey: ["wacc-scrips"],
    queryFn: () => getWaccScrips(),
    // Only changes when the user submits a WACC calculation (which
    // invalidates this key), so a long stale time is safe.
    staleTime: 5 * 60_000,
  });

export const waccSearchQuery = (scrip: string | null) =>
  queryOptions({
    queryKey: ["wacc-search", scrip],
    queryFn: () => getWaccPending({ data: { scrip: scrip ?? "" } }),
    enabled: Boolean(scrip),
    // Same: submissions invalidate ["wacc-search"] explicitly.
    staleTime: 5 * 60_000,
  });

export const waccReportQuery = () =>
  queryOptions({
    queryKey: ["wacc-report"],
    queryFn: () => getWaccReport(),
    // WACC submissions invalidate this query explicitly.
    staleTime: 5 * 60_000,
    gcTime: 15 * 60_000,
  });

export const investmentSummaryQuery = () =>
  queryOptions({
    queryKey: ["investment-summary"],
    queryFn: () => getInvestmentSummary(),
    // Expensive (1 + N CDSC calls) and only changes on WACC submission,
    // which invalidates this key — keep it fresh for 5 minutes.
    staleTime: 5 * 60_000,
  });

export const transactionsQuery = (symbol: string | null) =>
  queryOptions({
    queryKey: ["transactions", symbol],
    queryFn: () => getTransactions({ data: { symbol, page: 1, size: 200 } }),
    staleTime: 60_000,
  });

export const applicableIssuesQuery = () =>
  queryOptions({
    queryKey: ["applicable-issues"],
    queryFn: () => getApplicableIssues(),
    // This is a per-user CDSC list. Refresh when revisited/focused, not on a
    // permanent two-minute loop; successful IPO actions invalidate it.
    staleTime: 5 * 60_000,
  });

export const applicationReportsQuery = () =>
  queryOptions({
    queryKey: ["application-reports"],
    queryFn: () => getApplicationReports(),
    staleTime: 5 * 60_000,
  });

export const oldApplicationReportsQuery = () =>
  queryOptions({
    queryKey: ["old-application-reports"],
    queryFn: () => getOldApplicationReports(),
    staleTime: 5 * 60_000,
  });

export const applicationDetailsQuery = (items: { formId: number; old?: boolean }[]) =>
  queryOptions({
    queryKey: ["application-details", JSON.stringify(items)],
    queryFn: () => getApplicationDetails({ data: { items } }),
    staleTime: 60_000,
  });

export const banksQuery = () =>
  queryOptions({
    queryKey: ["banks"],
    queryFn: () => getBanks(),
    staleTime: 10 * 60_000,
  });

export const accountProfileQuery = () =>
  queryOptions({
    queryKey: ["account-profile"],
    queryFn: () => getAccountProfile(),
    staleTime: 5 * 60_000,
  });

export const myDetailQuery = () =>
  queryOptions({
    queryKey: ["my-detail"],
    queryFn: () => getMyDetail(),
    staleTime: 10 * 60_000,
  });

export const activityLogQuery = (startDate: string, endDate: string) =>
  queryOptions({
    queryKey: ["activity-log", startDate, endDate],
    queryFn: () => getActivityLog({ data: { startDate, endDate, page: 1, size: 100 } }),
    staleTime: 60_000,
  });

export function defaultActivityRange() {
  const end = new Date();
  const start = new Date(end.getTime() - 29 * 86_400_000);
  return { startDate: isoDate(start), endDate: isoDate(end) };
}

export const chartSeriesQuery = (symbol: string, range: ChartRange) =>
  queryOptions({
    queryKey: ["chart-series", symbol, range],
    queryFn: () => getChartData({ data: { symbol, range } }),
    enabled: Boolean(symbol),
    staleTime: range === "1D" ? 60_000 : 10 * 60_000,
  });

// ---------------------------------------------------------------------------
// Screener queries
// ---------------------------------------------------------------------------

export const screenerResearchQuery = () =>
  queryOptions({
    queryKey: ["screener-research"],
    queryFn: () => getScreenerResearchData(),
    staleTime: 6 * 60 * 60_000,
    gcTime: 12 * 60 * 60_000,
  });

export const scripBarsQuery = (symbols: string[]) =>
  queryOptions({
    queryKey: ["screener-bars", JSON.stringify([...symbols].sort())],
    queryFn: () => getScripBarsBatch({ data: { symbols } }),
    enabled: symbols.length > 0,
    staleTime: 5 * 60_000,
  });

// ---------------------------------------------------------------------------
// Mutual fund queries (community nepsetrading.com feed)
// ---------------------------------------------------------------------------

export const mfManagersQuery = () =>
  queryOptions({
    queryKey: ["mf-managers"],
    queryFn: () => getMfManagerList(),
    staleTime: MF_CATALOG_STALE_TIME,
    gcTime: MF_CATALOG_GC_TIME,
  });

export const mfSchemesQuery = () =>
  queryOptions({
    queryKey: ["mf-schemes"],
    queryFn: () => getMfSchemeList(),
    staleTime: MF_CATALOG_STALE_TIME,
    gcTime: MF_CATALOG_GC_TIME,
  });

export const mfPerformanceQuery = (symbols?: string[]) =>
  queryOptions({
    queryKey: ["mf-performance", symbols ? JSON.stringify([...symbols].sort()) : "all"],
    queryFn: () => getMfPerformanceData({ data: { symbols } }),
    staleTime: 30 * 60_000,
  });

export const mfSchemeQuery = (symbol: string | null) =>
  queryOptions({
    queryKey: ["mf-scheme", symbol],
    queryFn: () => getMfSchemeDetail({ data: { symbol: symbol ?? "" } }),
    enabled: Boolean(symbol),
    // Bundle includes market-linked performance and holding valuation data.
    staleTime: 30 * 60_000,
    gcTime: 60 * 60_000,
  });

/** Report card: every open-end fund run with the same SIP settings. */
export const sipLandscapeQuery = (startMonth: string, amount: number, rdRate: number, fees: boolean) =>
  queryOptions({
    queryKey: ["sip-landscape", startMonth, amount, rdRate, fees],
    queryFn: () => getSipLandscape({ data: { startMonth, amount, rdRate, fees } }),
    staleTime: 10 * 60_000,
  });

/** Full simulation for one fund: series for the chart plus all benchmarks. */
export const sipSimulationQuery = (
  symbol: string | null,
  startMonth: string,
  amount: number,
  rdRate: number,
  fees: boolean,
) =>
  queryOptions({
    queryKey: ["sip-simulation", symbol, startMonth, amount, rdRate, fees],
    queryFn: () => getSipSimulation({ data: { symbol: symbol ?? "", startMonth, amount, rdRate, fees } }),
    enabled: Boolean(symbol),
    staleTime: 10 * 60_000,
  });

export const mfPipelineQuery = () =>
  queryOptions({
    queryKey: ["mf-pipeline"],
    queryFn: () => getMfPipelineData(),
    staleTime: MF_CATALOG_STALE_TIME,
    gcTime: MF_CATALOG_GC_TIME,
  });

export const mfPipelineByTypeQuery = (type: MfPipelineType) =>
  queryOptions({
    queryKey: ["mf-pipeline", type],
    queryFn: () => getMfPipelineByType({ data: { type } }),
    staleTime: MF_CATALOG_STALE_TIME,
    gcTime: MF_CATALOG_GC_TIME,
  });

export const mfPipelineOverviewQuery = () =>
  queryOptions({
    queryKey: ["mf-pipeline-overview"],
    queryFn: () => getMfPipelineOverviewData(),
    staleTime: MF_CATALOG_STALE_TIME,
    gcTime: MF_CATALOG_GC_TIME,
  });

export const mfFeedHealthQuery = () =>
  queryOptions({
    queryKey: ["mf-feed-health"],
    queryFn: () => getMfFeedHealthData(),
    staleTime: 30 * 60_000,
  });

export const mfApprovalsQuery = () =>
  queryOptions({
    queryKey: ["mf-approvals"],
    queryFn: () => getMfApprovalList(),
    staleTime: MF_CATALOG_STALE_TIME,
    gcTime: MF_CATALOG_GC_TIME,
  });

export const mfDebenturesQuery = () =>
  queryOptions({
    queryKey: ["mf-debentures"],
    queryFn: () => getMfDebentureData(),
    staleTime: MF_CATALOG_STALE_TIME,
    gcTime: MF_CATALOG_GC_TIME,
  });

export const mfDebentureListQuery = () =>
  queryOptions({
    queryKey: ["mf-debenture-list"],
    queryFn: () => getMfDebentureListData(),
    staleTime: MF_CATALOG_STALE_TIME,
    gcTime: MF_CATALOG_GC_TIME,
  });

export const mfProductsQuery = () =>
  queryOptions({
    queryKey: ["mf-products"],
    queryFn: () => getMfProductCatalog(),
    staleTime: MF_CATALOG_STALE_TIME,
    gcTime: MF_CATALOG_GC_TIME,
  });

export const mfManagerFactsQuery = (slug: string | null) =>
  queryOptions({
    queryKey: ["mf-manager-facts", slug],
    queryFn: () => getMfManagerFactSheet({ data: { slug: slug ?? "" } }),
    enabled: Boolean(slug),
    staleTime: MF_CATALOG_STALE_TIME,
    gcTime: MF_CATALOG_GC_TIME,
  });

export const mfManagerDetailQuery = (slug: string | null) =>
  queryOptions({
    queryKey: ["mf-manager-detail", slug],
    queryFn: () => getMfManagerDetailData({ data: { slug: slug ?? "" } }),
    enabled: Boolean(slug),
    staleTime: MF_CATALOG_STALE_TIME,
    gcTime: MF_CATALOG_GC_TIME,
  });

export const mfManagerProductQuery = (slug: string | null) =>
  queryOptions({
    queryKey: ["mf-manager-product", slug],
    queryFn: () => getMfManagerProductData({ data: { slug: slug ?? "" } }),
    enabled: Boolean(slug),
    staleTime: MF_CATALOG_STALE_TIME,
    gcTime: MF_CATALOG_GC_TIME,
  });

export const mfManagerHoldingsQuery = (slug: string | null) =>
  queryOptions({
    queryKey: ["mf-manager-holdings", slug],
    queryFn: () => getMfManagerHoldingsMap({ data: { slug: slug ?? "" } }),
    enabled: Boolean(slug),
    staleTime: 2 * 60 * 60_000,
    gcTime: 6 * 60 * 60_000,
  });

export const mfMarketHoldingsQuery = (enabled = true) =>
  queryOptions({
    queryKey: ["mf-market-holdings"],
    queryFn: () => getMfMarketHoldingsMap(),
    enabled,
    staleTime: 2 * 60 * 60_000,
    gcTime: 6 * 60 * 60_000,
  });

export const brokerDirectoryQuery = () =>
  queryOptions({
    queryKey: ["broker-directory"],
    queryFn: () => getBrokerDirectory(),
    staleTime: 30 * 60_000,
  });

export const floorSheetDatesQuery = () =>
  queryOptions({
    queryKey: ["floorsheet-dates"],
    queryFn: () => getFloorSheetDateList(),
    staleTime: 60_000,
  });

export const floorSheetDayQuery = (date: string | null) =>
  queryOptions({
    queryKey: ["floorsheet-day", date],
    queryFn: () => getFloorSheetDayData({ data: { date: date ?? "" } }),
    enabled: Boolean(date),
    staleTime: 60_000,
  });

export const floorSheetRangeQuery = (from: string | null, to: string | null) =>
  queryOptions({
    queryKey: ["floorsheet-range", from, to],
    queryFn: () => getFloorSheetRangeData({ data: { from: from ?? "", to: to ?? from ?? "" } }),
    enabled: Boolean(from),
    staleTime: 60_000,
  });

export const floorSheetTrailQuery = (
  date: string | null,
  filter: {
    brokerCode: string | null;
    symbol: string | null;
    contractId?: string | null;
    dateTo?: string | null;
  },
  /** Allow a lookup with no broker/symbol/contract filter (whole floor sheet log). */
  allowUnfiltered = false,
  /**
   * Paging options. `limit` caps the response; `order: "oldest"` keeps the
   * first trades of the range (10:00 onward) instead of the newest ones.
   */
  opts?: { limit?: number; order?: "newest" | "oldest" },
) =>
  queryOptions({
    queryKey: [
      "floorsheet-trail",
      date,
      filter.brokerCode,
      filter.symbol,
      filter.contractId ?? null,
      filter.dateTo ?? null,
      opts?.limit ?? null,
      opts?.order ?? null,
    ],
    queryFn: () =>
      getFloorSheetTrailData({
        data: {
          date: date ?? "",
          dateTo: filter.dateTo ?? null,
          brokerCode: filter.brokerCode,
          symbol: filter.symbol,
          contractId: filter.contractId ?? null,
          limit: opts?.limit ?? null,
          order: opts?.order ?? null,
        },
      }),
    enabled: Boolean(date) && (allowUnfiltered || Boolean(filter.brokerCode || filter.symbol || filter.contractId)),
    // The log grows from a small page to the whole range; keep the rows on screen meanwhile.
    ...(allowUnfiltered ? { placeholderData: (prev: FloorSheetTrail | null | undefined) => prev } : {}),
    staleTime: 60_000,
  });

// ---------------------------------------------------------------------------
// EDIS queries
// ---------------------------------------------------------------------------

export const edisTransferActiveQuery = (page = 1, size = 50) =>
  queryOptions({
    queryKey: ["edis-transfer-active", page, size],
    queryFn: () => getEdisTransferActive({ data: { page, size } }),
    staleTime: 60_000,
    retry: false,
  });

export const edisTransferDetailQuery = (transferId: number | null) =>
  queryOptions({
    queryKey: ["edis-transfer-detail", transferId],
    queryFn: () => getEdisTransferDetail({ data: { transferId: transferId! } }),
    enabled: transferId != null && transferId > 0,
    staleTime: 60_000,
    retry: false,
  });

export const edisNodelQuery = (page = 1, size = 50) =>
  queryOptions({
    queryKey: ["edis-nodel", page, size],
    queryFn: () => getEdisNodel({ data: { page, size } }),
    staleTime: 60_000,
    retry: false,
  });

export const edisDisclaimerQuery = () =>
  queryOptions({
    queryKey: ["edis-disclaimer"],
    queryFn: () => getEdisDisclaimer(),
    staleTime: 10 * 60_000,
    retry: false,
  });

export const edisPoolAccountQuery = () =>
  queryOptions({
    queryKey: ["edis-pool-account"],
    queryFn: () => checkEdisPoolAccountFn(),
    staleTime: 10 * 60_000,
    retry: false,
  });

export const edisWaccLeftQuery = () =>
  queryOptions({
    queryKey: ["edis-wacc-left"],
    queryFn: () => checkEdisWaccLeftFn(),
    staleTime: 10 * 60_000,
    retry: false,
  });

// ---------------------------------------------------------------------------
// World (non-NEPSE) market data — isolated from NEPSE feeds by design.
// ---------------------------------------------------------------------------

export const worldQuoteQuery = (symbol: string | null, currency?: string) =>
  queryOptions({
    queryKey: ["world-quote", symbol, currency ?? ""],
    queryFn: () => getWorldQuote({ data: { symbol: symbol ?? "", currency } }),
    enabled: Boolean(symbol),
    staleTime: (query) => {
      const quote = query.state.data;
      if (!quote?.sessionStart || !quote.sessionEnd) return 60_000;
      const now = Date.now() / 1000;
      return now >= quote.sessionStart && now < quote.sessionEnd ? 60_000 : 15 * 60_000;
    },
    retry: false,
  });

export const worldHistoryQuery = (symbol: string | null, range: WorldRange, currency?: string) =>
  queryOptions({
    queryKey: ["world-history", symbol, range, currency ?? ""],
    queryFn: () => getWorldHistory({ data: { symbol: symbol ?? "", range, currency } }),
    enabled: Boolean(symbol),
    staleTime: 10 * 60_000,
    retry: false,
  });

export interface GlobalLotInput {
  symbol: string;
  qty: number;
  avgPrice: number;
  currency: string;
}
export const globalValuationQuery = (holdings: GlobalLotInput[], enabled = true) =>
  queryOptions({
    queryKey: ["global-valuation", JSON.stringify(holdings.map((h) => [h.symbol, h.qty]))],
    queryFn: async (): Promise<{ rows: GlobalValuationRow[] }> => getGlobalValuation({ data: { holdings } }),
    enabled: enabled && holdings.length > 0,
    staleTime: 60_000,
    retry: false,
  });

export const fxRatesQuery = (sources: string[], to: string) =>
  queryOptions({
    queryKey: ["fx-rates", [...new Set(sources)].sort(), to],
    queryFn: async (): Promise<{ rates: Record<string, number> }> => getFxRates({ data: { sources, to } }),
    enabled: sources.length > 0,
    staleTime: 60 * 60_000,
    retry: false,
  });

export const globalDaySeriesQuery = (holdings: GlobalLotInput[], enabled = true) =>
  queryOptions({
    queryKey: ["global-day-series", JSON.stringify(holdings.map((h) => [h.symbol, h.qty]))],
    queryFn: async (): Promise<{ points: GlobalHistoryPoint[]; failed: string[]; cost: number }> =>
      getGlobalDaySeries({ data: { holdings } }),
    enabled: enabled && holdings.length > 0,
    staleTime: 5 * 60_000,
    retry: false,
  });

export const worldSearchQuery = (query: string) =>
  queryOptions({
    queryKey: ["world-search", query.trim().toLowerCase()],
    queryFn: async () => getWorldSearch({ data: { query: query.trim() } }),
    enabled: query.trim().length >= 2,
    staleTime: 60 * 60_000,
    retry: false,
  });

export const worldCompanyQuery = (symbol: string | null) =>
  queryOptions({
    queryKey: ["world-company", symbol],
    queryFn: async () => getWorldCompany({ data: { symbol: symbol ?? "" } }),
    enabled: Boolean(symbol),
    staleTime: 24 * 60 * 60_000,
    retry: false,
  });

export const worldIntradayQuery = (symbol: string | null, currency?: string, interval: "5m" | "15m" = "15m") =>
  queryOptions({
    queryKey: ["world-intraday", symbol, currency ?? "", interval],
    queryFn: async (): Promise<{
      ticks: WorldTick[];
      live: number | null;
      interval: "5m" | "15m";
    }> => getWorldIntraday({ data: { symbol: symbol ?? "", currency, interval } }),
    enabled: Boolean(symbol),
    staleTime: 5 * 60_000,
    retry: false,
  });

export interface GlobalHistoryLot {
  symbol: string;
  currency: string;
  lots: { date: string; side: string; qty: number; price: number }[];
}

export const globalHistoryQuery = (holdings: GlobalHistoryLot[], range: WorldRange) =>
  queryOptions({
    queryKey: [
      "global-history",
      JSON.stringify(holdings.map((h) => [h.symbol, h.lots.map((l) => [l.date.slice(0, 10), l.side, l.qty, l.price])])),
      range,
    ],
    queryFn: async () => getGlobalHistory({ data: { holdings, range } }),
    enabled: holdings.length > 0,
    staleTime: 10 * 60_000,
    retry: false,
  });
