// Turns the live app data already sitting in the query cache and device stores
// into a compact, redacted, high-signal context snapshot for Sarathi.

import type { QueryClient } from "@tanstack/react-query";
import type { ApplicableIssue, InvestmentSummary } from "@/lib/meroshare/types";
import type { EnrichedPortfolio, MarketSnapshot } from "@/lib/nepse/types";
import { getPastActionsSummary, getRecentThreadDigests } from "@/lib/ai/chat-store";
import { redactSensitiveData } from "@/lib/ai/security";
import {
  applicableIssuesQuery,
  enrichedPortfolioQuery,
  investmentSummaryQuery,
  marketSnapshotQuery,
} from "@/lib/queries";
import { deriveHoldings, loadGlobalTxns } from "@/lib/world/store";

const money = (value: number): string =>
  `Rs ${Math.round(value).toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;

const signed = (value: number, digits = 2): string => `${value >= 0 ? "+" : ""}${value.toFixed(digits)}`;

const MAX_HOLDINGS = 10;

export function portfolioContext(data: EnrichedPortfolio | undefined): string | null {
  const parts: string[] = [];

  if (data && data.holdings.length > 0) {
    const holdings = [...data.holdings].sort((a, b) => b.value - a.value);
    const shown = holdings.slice(0, MAX_HOLDINGS);
    const total = data.totalValue || 1;

    const lines = shown.map((holding) => {
      const weight = (holding.value / total) * 100;
      return `- ${holding.scrip}: ${holding.units.toLocaleString("en-IN")} units · LTP ${money(holding.ltp)} · value ${money(
        holding.value,
      )} (${weight.toFixed(1)}% of portfolio) · today ${signed(holding.percentChange)}%`;
    });

    if (holdings.length > shown.length) {
      lines.push(`- …and ${holdings.length - shown.length} smaller positions`);
    }

    const sectors = [...data.sectors]
      .sort((a, b) => b.weight - a.weight)
      .slice(0, 6)
      .map((sector) => `${sector.sector} ${sector.weight.toFixed(1)}%`)
      .join(" · ");

    parts.push(
      [
        `NEPSE Portfolio: ${money(data.totalValue)} across ${data.holdings.length} scrips.`,
        `Today: ${signed(data.dayChange, 0)} (${signed(data.dayChangePercent)}%). Market ${
          data.status.isOpen ? "open" : "closed"
        }${data.marketStale ? ", prices may be delayed" : ""}.`,
        "",
        "Holdings by value:",
        ...lines,
        sectors ? `\nSector weights: ${sectors}` : "",
      ]
        .filter(Boolean)
        .join("\n"),
    );
  }

  if (typeof window !== "undefined") {
    try {
      const gTxns = loadGlobalTxns();
      const gHoldings = deriveHoldings(gTxns);
      if (gHoldings.length > 0) {
        const gLines = gHoldings.map(
          (h) => `- ${h.symbol}: ${h.qty} units · avg ${h.currency} ${h.avgPrice.toFixed(2)} (${h.name || h.symbol})`,
        );
        parts.push(
          [
            `Global Portfolio on device (${gHoldings.length} holdings):`,
            ...gLines,
            `Note: Use \`get_global_portfolio\` for live foreign valuations or \`propose_task\` to add/edit/delete global stocks upon user confirmation.`,
          ].join("\n"),
        );
      }
    } catch {
      // ignore
    }
  }

  return parts.length > 0 ? parts.join("\n\n---\n\n") : null;
}

export interface AppContextOptions {
  watchlist?: string[];
  currentThreadId?: string;
}

export function buildFullAppContext(client: QueryClient, options: AppContextOptions = {}): string | null {
  const sections: string[] = [];

  const port = client.getQueryData<EnrichedPortfolio>(enrichedPortfolioQuery().queryKey);
  const basePortfolio = portfolioContext(port);
  if (basePortfolio) sections.push(basePortfolio);

  // Cost basis / overall return if already cached
  const cost = client.getQueryData<InvestmentSummary>(investmentSummaryQuery().queryKey);
  if (cost && cost.totalInvestment > 0 && port && port.totalValue > 0) {
    const unrealized = port.totalValue - cost.totalInvestment;
    const returnPct = (unrealized / cost.totalInvestment) * 100;
    sections.push(
      `Cost Basis Summary (cached): Total invested ${money(cost.totalInvestment)} · Unrealized P/L ${signed(
        unrealized,
        0,
      )} (${signed(returnPct)}%) · Calculated ${cost.calculatedCount}, pending ${cost.pendingCount}.`,
    );
  }

  // NEPSE headline index pulse if already cached
  const snap = client.getQueryData<MarketSnapshot>(marketSnapshotQuery().queryKey);
  if (snap) {
    const nepse = snap.indices.find((i) => i.name.toUpperCase() === "NEPSE") ?? snap.indices[0];
    if (nepse) {
      sections.push(
        `Market Pulse (cached): ${nepse.name} ${nepse.close.toFixed(2)} (${signed(nepse.percentChange)}%) · Market ${
          snap.status.isOpen ? "OPEN" : "CLOSED"
        }.`,
      );
    }
  }

  // Open IPO issues if cached
  const issues = client.getQueryData<ApplicableIssue[]>(applicableIssuesQuery().queryKey);
  if (issues && issues.length > 0) {
    const list = issues
      .slice(0, 5)
      .map(
        (i) =>
          `${i.scrip || i.companyName} (${i.shareGroupName || i.shareTypeName || "IPO"}, closes ${i.issueCloseDate || "soon"})`,
      )
      .join("; ");
    sections.push(`Open Primary Issues (cached): ${list}.`);
  }

  // User watchlist
  if (options.watchlist && options.watchlist.length > 0) {
    sections.push(`User Watchlist (${options.watchlist.length}): ${options.watchlist.slice(0, 25).join(", ")}.`);
  }

  // Past actions across threads
  const pastActions = getPastActionsSummary(5);
  if (pastActions.length > 0) {
    const lines = pastActions.map(
      (a) =>
        `- [${a.date}] ${a.status.toUpperCase()}: ${a.title} (${a.market} · ${a.symbol}${
          a.quantity != null ? ` · qty ${a.quantity}` : ""
        }${a.price != null ? ` @ ${a.currency || "USD"} ${a.price}` : ""})`,
    );
    sections.push(["Recent Portfolio/Watchlist Actions:", ...lines].join("\n"));
  }

  // Recent conversation digests from other threads
  const digests = getRecentThreadDigests(options.currentThreadId, 3);
  if (digests.length > 0) {
    const lines = digests.map(
      (d) =>
        `- "${d.title}" (${d.updatedAt}, ${d.messageCount} msgs)${
          d.lastUserTopic ? `: asked "${d.lastUserTopic}"` : ""
        }`,
    );
    sections.push(
      [
        "Recent Past Conversations (use `recall_past_conversations` to search full details if relevant):",
        ...lines,
      ].join("\n"),
    );
  }

  if (sections.length === 0) return null;
  return redactSensitiveData(sections.join("\n\n"));
}
