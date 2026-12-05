# Endpoint audit — meroshare-next

> Short, corrected version of the earlier report. Counts describe code, not measured production
> traffic. For the full user-flow analysis and request/caching details, see
> `endpoint-analysis-deep.md`.

## 1. How to read the counts

There are three different things to count:

1. A React Query hook mounted in the UI.
2. A browser request to this app's server function.
3. An upstream request to CDSC/MeroShare, BITNEPAL/YONEPSE, a broker, Yahoo,
   Finnhub, or an MF feed.

They are not one-to-one. Disabled queries do not fire, repeated query keys
share browser cache/in-flight work, and server-side caches can suppress an
upstream request. Server caches are process-local, so paid multi-instance
hosting may have more cold misses than local development.

## 2. Architecture and inventory

- TanStack Start + React Query. `src/lib/queries.ts` maps query keys and
  freshness/polling options to server functions.
- There are **146 `createServerFn` declarations under `src/lib`** in the
  current tree: brokers 46, charts 1, MeroShare 48, mutual funds 19, NEPSE 23,
  world 9. This is not 146 upstream URLs or 146 calls per user.
- Market feeds and caches live in `src/lib/nepse/feed.server.ts` and
  `src/lib/world/feed.server.ts`. NEPSE live feeds use 1m during scheduled
  Monday–Friday trading hours and cache until the next scheduled open while
  closed; market status is still checked every minute near a scheduled session.
  Yahoo global quotes use 1m during regular hours and 15m while closed; history
  stays 6h.
- Keep MeroShare/CDSC, private broker calls, and keyed providers server-side:
  they depend on httpOnly session data, vaulted credentials, or API keys.
- Other request paths include PDF proxy, releases, IP lookup, UDF charts and
  broker WebSocket.

## 3. App-wide requests

These are easy to miss when counting only route files:

- `_dash` calls `getCurrentUser()` in `beforeLoad`. Source inspection confirms
  the guard, but not that it runs on every child navigation; measure before
  treating it as a per-navigation call.
- `AppShell` always observes `marketSnapshot` for the market-status indicator
  (60s stale time, no polling). The same query key is shared with the bell,
  dashboard, palette and other pages.
- `NotificationBell` has seven always-enabled data queries: issues, IPO archive,
  session, own details, dividends, exchange messages and holdings. An eighth
  observer for market snapshot is enabled only if alerts exist, but the shell
  already requests that same query. The seven data sources feed actual notice
  categories; they are not all unused, though users who never open the bell
  still load them.
- `CommandPalette` also observes market snapshot and MF schemes while closed;
  world search is gated on opening it and typing at least two characters.
- The app-wide `ScripSheet` eagerly observes portfolio, broker connections, MF
  schemes, WACC report and investment summary before a stock is selected.
  Defer these until the sheet is opened or the relevant detail is requested.
- The root preferences provider calls `fetchServerWatchlist()` once on mount,
  including public-page loads; unauthenticated errors are swallowed.
- Multiple components can observe the same key. Count unique keys and cache
  misses, not raw hook instances.

## 4. Route → query budget

Cold-cache orientation only. “Conditional” queries depend on mode, selection,
feature settings or user data. Query hooks are not equal to actual requests.

| Route | Main queries / user flow |
|---|---|
| `/` | Capitals (1) |
| `/dashboard` | Portfolio, applicable/current/archive IPOs, market snapshot/graph, investment, dividends, reports, holdings; global valuation if global lots; daily chart when opened |
| `/terminal` | 23 hook sites covering broker links/orders, market, portfolio, MF, chart/UDF/index, comparisons, world, global and fund details; most are mode/symbol-gated |
| `/broker` | Broker connections, balances/holdings, orders/trades/AMOs, status, history and selected ticket details; broker-dependent |
| `/market-depth` | Screener, sectors, snapshot, three index graphs (6); auto-refresh is **on by default at 5 minutes** |
| `/market` | Index graph, snapshot, movers, sectors, dividends, face values by symbol chunk |
| `/portfolio` | Portfolio, investment, snapshot, MF schemes, connections; broker/global holdings conditionally |
| `/analytics` | Portfolio and global valuation (global lots required) |
| `/calendar` | Dividends, holdings, portfolio, current issues (4) |
| `/wacc` | WACC report, investment, holdings, WACC scrips, typed search |
| `/ipo` | Current/archive issues, pipeline, session, applicable issues, reports and conditional application details |
| `/mutual-funds` | 10 eager queries including schemes, performance, screener and pipeline; market holdings and scheme/manager details depend on tab/selection |
| `/sip` | Portfolio, SIP landscape; selected fund and typed simulation conditionally |
| `/edis` | 5 initial queries only when `edisBeta` is enabled (default off); transfer detail/actions conditional |
| `/activity` | Activity log for chosen date range (1) |
| `/profile` | Account profile; broker holdings/KYC/banks/docs/geo depend on broker and tab |
| `/brokers` | Floor-sheet dates/range/trails and directory; additional trails in selected views |
| `/transactions` | Holding symbols and transactions for selected symbol (2) |
| `/time-machine` | Stock/fund histories, dividends, snapshot and schemes; compare queries depend on mode/symbols |
| `/sector-heatmap` | Screener, sectors, snapshot and three index graphs (6) |
| `/best-shares` | Screener, bars for ranked symbols, portfolio (3) |
| `/sectors/$sectorName` | Screener, sectors, snapshot, conditional daily/intraday history |
| `/debentures` | Debenture list (1) |
| `/ipo-pipeline` | Pipeline by type, overview, approvals (3) |
| `/stock-compare` | Screener data via shared component; selected symbols |
| `/reports` | Redirect to IPO applications; no separate query |
| `/tools` | No route query until a tool is opened |

Nested components (IPO report panels, watchlist, history cards and stock sheets)
add queries beyond route-file counts. See the deep report for the fuller map.

## 5. Biggest recurring request drivers

- Terminal UDF 1D history polls every **15 seconds**, including in a hidden tab
  (`refetchIntervalInBackground: true`). Terminal broker quote polls every
  **5 seconds** in applicable broker-linked 1D mode and also permits background
  polling. Upper bounds: 240 and 720 app-server calls/hour per active observer,
  before server cache effects.
- Broker order and AMO views can poll every 30 seconds while active. Market
  depth refreshes price data at the configured cadence (at least once a minute)
  while NEPSE is open, and stops data polling while closed. Applicable
  issues poll every 120 seconds; portfolio data every 60 seconds.
- Stale time is not a timer: a stale query generally refetches on a later mount,
  focus/reconnect, invalidation or explicit refresh.
- One `getMarketSnapshot` fans out to status, indices, summary and live prices.
  `getScreenerData` fans out to live prices, dividends, financials and batched
  face-value requests. A cold server cache can therefore create multiple
  upstream requests for one app function.

## 6. Likely avoidable work (pending usage telemetry)

1. **ScripSheet eager queries:** defer its portfolio/broker/MF/WACC/investment
   data until a user opens the sheet or relevant section.
2. **Bell data for unopened bell:** use a small badge query or lazy-load the
   panel if product behavior allows. Keep required urgent notices working.
3. **Hidden-tab polling:** pause terminal UDF and broker loops when hidden or
   when the chart is inactive.
4. **Market-depth auto-refresh:** six feeds refresh every five minutes by
   default; measure use and consider a calmer default or explicit opt-in.
5. **Screener bundle:** five routes already share `screenerDataQuery()` and the
   key `['screener-data']`. Its stale time is 5m. Review payload size/fields;
   longer freshness is a product tradeoff, not guaranteed zero UX loss.
6. **Auth guard:** measure `beforeLoad` frequency. Keep server-side auth checks;
   do not replace them with only a client cache.

Ten functions have no repo-wide consumers outside their defining files:
`deleteBrokerWatchlist`, `placeBrokerTrigger`, `getEdisStatuses`,
`checkEdisTransferFn`, `submitEdisTransferFn`, `getAppliedDetail`,
`canApplyToIssue`, `getMyShares`, `getWaccCalculated`, `getScrip`. They create
no runtime cost while unused; EDIS check/submit may be unfinished work.

## 7. Client-side opportunities

- **Good:** filter/sort/group/rank data already fetched; locally compare price
  alerts/watchlists; resample chart points. This saves server CPU or duplicate
  processing, not the initial upstream fetch.
- **Keep server-side:** MeroShare/CDSC credentials, broker credentials and
  keyed feeds. Direct browser calls can expose secrets and lose shared caching.
- **Conditional:** public feeds only after checking provider terms, CORS and
  rate limits. Browser fan-out often raises total upstream traffic.
- **Good client behavior:** pause polls on `visibilitychange`, while keeping
  provider calls proxied through the server.

## 8. What we need to know before estimating hosting cost

Code alone cannot reveal how many users open each feature or the real cache-hit
rate. Add aggregate telemetry for app function, provider family, cache hit/miss,
poll/manual/initial source, duration and error. Then compare app-server calls
with upstream cache misses. Do not log credentials, tokens, holdings or raw
request bodies. Start with market snapshot, screener, terminal polling,
market-depth refresh, bell and ScripSheet.

## 9. Cadence changes now applied

- IPO archive and proposed dividends use 6h server and browser caches, matching
  their daily source updates. Company financial reports also use a 6h cache;
  prices remain on the 60s market path.
- The user-specific applicable-IPO list no longer polls every 2m. It is fresh
  for 5m and successful application actions invalidate it.
- Stable screener research (financials, dividends, face values) is separated
  from live prices and cached for 6h. Price-only pages now use the shared market
  snapshot, so they do not download the research bundle.
- MF catalog/pipeline data and holdings maps use longer query/server caches;
  market-linked performance and current holding valuations retain shorter
  cadences.
- NEPSE and MF upstream caches now coalesce concurrent misses and back off
  retries after failures, avoiding a burst of duplicate feed calls.
- These are in-process caches per server instance; multi-instance hosting still
  needs telemetry or shared storage to measure and reduce cross-instance misses.
