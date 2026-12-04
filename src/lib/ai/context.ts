// Turns the portfolio already sitting in the query cache and device store
// into a few lines the model can trust.

import type { EnrichedPortfolio } from "@/lib/nepse/types";
import { deriveHoldings, loadGlobalTxns } from "@/lib/world/store";

const money = (value: number): string =>
  `Rs ${Math.round(value).toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;

const signed = (value: number, digits = 2): string => `${value >= 0 ? "+" : ""}${value.toFixed(digits)}`;

const MAX_HOLDINGS = 15;

export function portfolioContext(data: EnrichedPortfolio | undefined): string | null {
  const parts: string[] = [];

  // 1. NEPSE demat portfolio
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

  // 2. Global (non-NEPSE) portfolio on device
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
            `Global (Foreign) Portfolio on device (${gHoldings.length} holdings):`,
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
