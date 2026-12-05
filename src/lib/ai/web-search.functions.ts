import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireAuth } from "@/lib/meroshare/api.server";
import { sanitizeExternalUrl, sanitizeUntrustedText } from "@/lib/ai/security";

export interface WebNewsResult {
  title: string;
  source: string | null;
  publishedAt: string | null;
  url: string;
  snippet: string | null;
}

export interface WebSearchResponse {
  query: string;
  region: "np" | "global";
  fetchedAt: string;
  provider: string;
  results: WebNewsResult[];
}

const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36";
const SEARCH_TIMEOUT_MS = 4_000;
const CACHE_TTL_MS = 3 * 60_000;

const cache = new Map<string, { expires: number; data: WebSearchResponse }>();

function decodeEntities(raw: string): string {
  return raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_m, code) => String.fromCharCode(Number(code)))
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tagValue(block: string, tag: string): string | null {
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, "i");
  const match = re.exec(block);
  if (!match?.[1]) return null;
  const cleaned = decodeEntities(match[1]);
  return cleaned || null;
}

function parseRssItems(xml: string, limit: number): WebNewsResult[] {
  const items: WebNewsResult[] = [];
  const itemRe = /<item\b[^>]*>([\s\S]*?)<\/item>/gi;
  let match: RegExpExecArray | null;

  while ((match = itemRe.exec(xml)) !== null && items.length < limit) {
    const block = match[1] ?? "";
    const rawTitle = tagValue(block, "title");
    const rawLink = tagValue(block, "link");
    const link = rawLink ? sanitizeExternalUrl(rawLink) : null;
    if (!rawTitle || !link) continue;

    let source = tagValue(block, "source");
    let title = rawTitle;

    // Google News appends " - Publisher" to item titles; split cleanly when missing <source>.
    const dashIdx = rawTitle.lastIndexOf(" - ");
    if (dashIdx > 12) {
      const maybeSource = rawTitle.slice(dashIdx + 3).trim();
      if (maybeSource.length <= 45) {
        if (!source) source = maybeSource;
        title = rawTitle.slice(0, dashIdx).trim();
      }
    }

    const pubRaw = tagValue(block, "pubDate");
    let publishedAt: string | null = pubRaw ? sanitizeUntrustedText(pubRaw, 40) : null;
    if (pubRaw) {
      const parsed = Date.parse(pubRaw);
      if (Number.isFinite(parsed)) {
        publishedAt = new Date(parsed).toISOString().slice(0, 10);
      }
    }

    const desc = tagValue(block, "description");
    const snippet = desc && desc !== rawTitle && desc !== title ? sanitizeUntrustedText(desc, 220) : null;

    items.push({
      title: sanitizeUntrustedText(title, 180),
      source: source ? sanitizeUntrustedText(source, 60) : null,
      publishedAt,
      url: link,
      snippet,
    });
  }

  return items;
}

async function fetchText(url: string): Promise<string | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), SEARCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      headers: {
        "User-Agent": BROWSER_UA,
        Accept: "application/rss+xml, application/xml, text/xml, application/json;q=0.9, */*;q=0.8",
      },
      signal: ctrl.signal,
    });
    if (!res.ok) return null;
    return await res.text();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function detectRegion(query: string, requested: "auto" | "np" | "global"): "np" | "global" {
  if (requested === "np" || requested === "global") return requested;
  const q = query.toLowerCase();
  if (
    /\b(nepse|nepal|nrb|sebon|cdsc|meroshare|kathmandu|rupee|npr|sharesansar|merolagani|nepalipaisa|hydropower|hydro|ipo nepal|rastra bank)\b/.test(
      q,
    )
  ) {
    return "np";
  }
  return "global";
}

async function searchGoogleNews(query: string, region: "np" | "global", limit: number): Promise<WebNewsResult[]> {
  const locale = region === "np" ? "hl=en-NP&gl=NP&ceid=NP:en" : "hl=en-US&gl=US&ceid=US:en";
  const url = `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&${locale}`;
  const xml = await fetchText(url);
  if (!xml) return [];
  return parseRssItems(xml, limit);
}

async function searchDuckDuckGoFallback(query: string, limit: number): Promise<WebNewsResult[]> {
  const url = `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1`;
  const raw = await fetchText(url);
  if (!raw) return [];
  try {
    const json = JSON.parse(raw) as {
      AbstractText?: string;
      AbstractURL?: string;
      AbstractSource?: string;
      Heading?: string;
      RelatedTopics?: Array<{ Text?: string; FirstURL?: string }>;
    };
    const out: WebNewsResult[] = [];
    if (json.AbstractText && json.AbstractURL) {
      const safeUrl = sanitizeExternalUrl(json.AbstractURL);
      if (safeUrl) {
        out.push({
          title: sanitizeUntrustedText(json.Heading || query, 160),
          source: sanitizeUntrustedText(json.AbstractSource || "Web", 60),
          publishedAt: null,
          url: safeUrl,
          snippet: sanitizeUntrustedText(json.AbstractText, 220),
        });
      }
    }
    for (const topic of json.RelatedTopics ?? []) {
      if (out.length >= limit) break;
      if (topic.Text && topic.FirstURL) {
        const safeUrl = sanitizeExternalUrl(topic.FirstURL);
        if (!safeUrl) continue;
        out.push({
          title: sanitizeUntrustedText(topic.Text.split(" - ")[0] || topic.Text, 110),
          source: "DuckDuckGo",
          publishedAt: null,
          url: safeUrl,
          snippet: sanitizeUntrustedText(topic.Text, 220),
        });
      }
    }
    return out;
  } catch {
    return [];
  }
}

export const searchWebNews = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        query: z.string().trim().min(2).max(180),
        region: z.enum(["auto", "np", "global"]).default("auto"),
        limit: z.number().int().min(1).max(12).default(7),
      })
      .parse(input),
  )
  .handler(async ({ data }): Promise<WebSearchResponse> => {
    await requireAuth();

    const region = detectRegion(data.query, data.region);
    const cacheKey = `${region}:${data.limit}:${data.query.toLowerCase()}`;
    const hit = cache.get(cacheKey);
    if (hit && hit.expires > Date.now()) {
      return hit.data;
    }

    let results = await searchGoogleNews(data.query, region, data.limit);
    let provider = "Google News";

    // If Nepal locale returned sparse results, broaden to global English Google News.
    if (results.length < 2 && region === "np") {
      const globalMore = await searchGoogleNews(data.query, "global", data.limit);
      const seen = new Set(results.map((r) => r.url));
      for (const item of globalMore) {
        if (!seen.has(item.url) && results.length < data.limit) {
          seen.add(item.url);
          results.push(item);
        }
      }
    }

    if (results.length === 0) {
      results = await searchDuckDuckGoFallback(data.query, data.limit);
      provider = results.length > 0 ? "DuckDuckGo" : "Web Search";
    }

    const response: WebSearchResponse = {
      query: data.query,
      region,
      fetchedAt: new Date().toISOString(),
      provider,
      results: results.slice(0, data.limit),
    };

    cache.set(cacheKey, { expires: Date.now() + CACHE_TTL_MS, data: response });
    return response;
  });
