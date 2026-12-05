# Endpoint and request-flow audit — meroshare-next

> Read-only code audit, updated 2026-11-20. No application code changed.
> Counts below describe query hooks and server functions in this source tree,
> not measured production traffic. A query hook may be disabled, share a cache
> key with another hook, or be satisfied by a server cache. Actual user demand
> and upstream request totals require runtime telemetry.

## Purpose and scope

The cost question has three different layers:

1. **UI query**: a mounted TanStack Query observer. It may never run if disabled.
2. **App server request**: the `createServerFn` request from the browser.
3. **Upstream request**: fetch to CDSC/MeroShare, BITNEPAL/YONEPSE, Yahoo,
   Finnhub, TMS/broker, MF data feeds, etc. In-memory caches can prevent this
   even when the app server function runs.

These counts must not be added together as though each hook equals one paid
third-party call. Most routes use shared query keys; all pages in the signed-in
shell share the browser QueryClient. Server memory caches are process-local,
so their effective hit rate depends on deployment/isolate churn and instance
count.

## Architecture and verified inventory

- TanStack Start + React Query. `src/lib/queries.ts` is the main browser-query
  catalog. Most external market and account calls are behind `createServerFn`.
- A current `rg` count finds **146 `createServerFn(` declarations under
  `src/lib`**: brokers 46; charts 1; meroshare 48; mutual-funds 19; nepse 23;
  world 9. This is a declaration count, not a count of distinct upstream URLs;
  some functions are internal computations, actions, or wrappers. The earlier
  ~178 total and per-domain counts in this file were stale/incorrect.
- Server-side feeds and caches are in `src/lib/nepse/feed.server.ts` and
  `src/lib/world/feed.server.ts`. NEPSE cache classes are 1m/5m/30m/6h;
  world quote is 1m, historical data 6h, intraday 5m. These are process-local
  maps, not shared durable caches.
- MeroShare credentials are stored in the server session cookie; broker
  credentials are handled server-side. Moving those upstream requests to
  browser code would expose sensitive credentials or change the security model.
- There are additional non-React request paths: PDF proxy (`/api/pdf`), GitHub
  releases fetch, IP-location lookup, UDF chart source, and broker WebSocket.

## User flow and request map

### Anonymous entry and sign-in

- `/` fetches the capital list. Login submits credentials to server-side auth;
  successful MeroShare authentication/session creation is not a repeat market
  query. `/releases` gets GitHub release data and checks current user status.
- Failed/repeated login attempts, IP/location lookup, PDF previews, and release
  refreshes are user-triggered or conditional; do not budget them as every-page
  market traffic.

### Signed-in shell (shared by all dashboard routes)

- `_dash` has an auth `beforeLoad` calling `getCurrentUser`. It is a server
  function invocation when that guard runs. Whether it runs for every child
  route transition depends on router match/lifecycle behavior; source alone
  does not prove “every navigation”. Instrument it before estimating that
  frequency.
- `AppShell` always observes `marketSnapshotQuery()` for the market open/closed
  indicator. It has no polling interval, 60s stale time, and is shared with
  dashboard, terminal, bell, palette, and other consumers using that same key.
  So the bell's `marketSnapshot` is **not** alert-only: the shell already asks
  for it for every signed-in session. Alert gating may add no separate request
  while this query is warm.
- `NotificationBell` has seven always-enabled observers: current issues, IPO
  archive, session, own details, proposed dividends, exchange messages, and
  holding symbols; market snapshot is an eighth observer but enabled only with
  saved price alerts. This is not eight distinct requests in every mount: the
  QueryClient dedupes same-key observers with other components, and the shell
  independently needs market snapshot. The seven bell data sets are consumed
  to build notices (password/demat expiry, IPO, dividends, messages, holdings),
  so they are not all “speculative” under current behavior. The user value is
  still unproven; bell-not-open users currently pay for notice data.
- `CommandPalette` eagerly observes market snapshot and MF schemes even while
  closed; world search is disabled until the palette is open and the debounced
  term has at least two characters. Because its first two query keys are shared
  with shell/other routes, they often cost no extra app-server request while
  warm. Search itself is user-intent-driven.
- The root `PrefsProvider` also calls `fetchServerWatchlist()` once on mount
  and fire-and-forget syncs when the local/server lists need reconciliation or
  the user changes the list. That initial watchlist request is independent of
  `useWatchlist()` reading local state; because the provider is in `__root`, it
  is attempted on public as well as signed-in app loads (unauthenticated errors
  are swallowed).
- `ScripSheet` is mounted app-wide. It eagerly observes market snapshot, own
  portfolio, broker connections, MF schemes, WACC report and investment
  summary even with no symbol selected. Symbol detail, financials, dividends,
  messages and transaction history have symbol/holding gates. The six
  ungated observers are a stronger lazy-loading candidate than bell data:
  inspect whether they are used before opening the sheet, and defer them until
  a symbol is picked or the relevant tab is selected.
- Sidebar variants observe broker connections. Watchlist floating UI is
  path-scoped. Duplicate observers with identical keys generally share cache
  and in-flight work, but can keep queries active and trigger refetch when stale.

**Shared-shell cold path estimate:** bell/palette/scrip-sheet/shell contribute
at least 13 distinct eager query keys, plus watchlist session sync and (for a
signed-in route) the auth guard. Some overlap with the landing route (snapshot, holdings, portfolio,
investment summary) and dedupe via QueryClient; the exact distinct count depends
on mount order and cache state. A dashboard-only user still loads data for
notifications and the global stock sheet even if those UI elements stay closed.

### Route journeys (cold-cache upper bound; conditional work omitted unless noted)

“Hook count” is not “request count”; counts are per hook instance and user
state. React Query normally fetches on first enabled mount, reuses fresh cached
data, and may refetch stale queries on remount/focus/reconnect. Explicit
intervals below are stronger recurring cost drivers.

| Journey | Main route work | User state / gates |
|---|---|---|
| Dashboard landing | portfolio, applicable/current/archive IPO, snapshot, NEPSE graph, investment summary, dividends, application reports, holdings; global valuation with global lots; daily index only when chart opens | Heavy MeroShare + market aggregation on first cold visit; bell/shell/palette share several keys |
| Terminal | 23 query hooks; symbol/chart/index/portfolio/world/fund/broker branches | Many mutually exclusive; 1D UDF history polls every 15s **in background**; broker quote can poll every 5s in 1D; portfolio intraday has its own route options; inspect active mode before using 23 as a budget |
| Market depth | 6 hooks (screener, sectors, snapshot, three index graphs) | Auto-refresh is **on by default** at 5m (`autoRefresh: true`, `refreshMinutes: 5`); all six observers receive the interval |
| Market overview | graph, snapshot, movers, sectors, dividends, chunked face values | Face-value calls scale with unique symbols/chunks; chunking reduces payload constraints, not total work |
| Mutual funds | 10 eager hooks, plus tab/selection-dependent market-holdings and scheme/manager/product details; includes screener bundle | Several MF feeds are 30m stale; `screenerData` shared with other routes |
| IPO | calendar/archive, pipeline, session, applicable issues, application reports/details depending on tab | Details and MeroShare application data are user/session-dependent; application submissions are actions |
| Portfolio / analytics / calendar / transactions / WACC | portfolio, investment, holdings, market, broker/global data, dividends/transactions/WACC depending on page and selection | Broker calls require configured broker; global data requires global lots; transaction and search inputs gate detail queries |
| Brokers | floor-sheet dates/ranges/trails, directory; whale views add trails | Trail queries gated by date and filters, but wide/unfiltered exploration can return large ranges; stale 60s |
| Profile/settings | account profile and/or session, broker connection, KYC/bank/docs/geo | Broker-specific requests gated by broker; doc/geo queries are tab/selection-gated |
| EDIS | five initial queries when route is enabled | Route preference `edisBeta` defaults false; transfer detail and actions are conditional/user initiated |
| Reports | redirects to IPO applications tab | No independent data query |
| Tools | search/catalog view itself has no route query | Opening a child tool triggers its own route queries |

### Route-to-query key catalog

This is the practical “what fires when I use this page?” map. Names are
query families from `src/lib/queries.ts`; user parameters create different
cache entries, while same keys share data. Query counts in parentheses are
hook locations in the route file, before shared shell/component hooks.

| Route | Query families observed in route | Important conditions |
|---|---|---|
| `/` | capitals | Anonymous page |
| `/dashboard` | enriched portfolio, applicable/current issues, IPO archive, market snapshot, NEPSE graph, investment summary, dividends, application reports, holding symbols, global valuation, index daily | global lots; chart daily data conditional |
| `/terminal` | broker connections, snapshot, portfolio, investment, MF schemes, broker orders/AMOs/edit quote, chart-series, UDF history, index graph/daily, live broker quote, compare series, portfolio history/intraday, world quote/search, global day-series, MF scheme/financials | Modes, selected symbol/range, linked broker, lots, search text; 23 hook sites, not 23 simultaneous calls |
| `/broker` | broker banks, edit quote, triggers, market status, order history, connections, funds, holdings, order/trade books, carried orders, fund transactions, AMO list | Selected broker/order and active broker panels |
| `/market-depth` | screener, sectors, snapshot, NEPSE/SENSITIVE/FLOAT index graphs | Six observers; refresh interval setting |
| `/portfolio` | enriched portfolio, investment, snapshot, MF schemes, broker connections/holdings, global valuation | broker/global views conditionally enabled |
| `/analytics` | enriched portfolio, global valuation | global holdings required |
| `/settings` | session, capitals, broker connections, vault status | Connections section conditional |
| `/calendar` | dividends, holding symbols, enriched portfolio, current issues | 4 observers |
| `/wacc` | WACC report, investment summary, holding symbols, WACC scrips, typed WACC search | Two route components/tabs; search needs a symbol |
| `/ipo` | current issues, archive, MF pipeline, session, applicable issues, application reports, application details | Tab-dependent; details only for outstanding forms |
| `/mutual-funds` | managers, schemes, performance, screener, pipeline-by-type/overview, feed health, approvals, debentures, products; scheme and manager facts/detail/holdings/product; market holdings | Ten eager base observers; market holdings depends on tab; five detail observers are selection-gated |
| `/sip` | enriched portfolio, SIP landscape, selected MF scheme, typed SIP simulation | Selected/open-end fund and symbol |
| `/edis` | active transfers, Nodel list, pool-account check, WACC-left check, disclaimer | `edisBeta` default false; route only when user enabled |
| `/activity` | activity log for selected date range | One query keyed by range |
| `/profile` | account profile, connections, broker holdings/KYC/banks/docs/geo labels | broker configured; document/geo tab and inputs gate requests |
| `/market` | index graph, snapshot, movers, sectors, dividends, face values by symbol chunk | Face values depend on selected symbols and chunk count |
| `/brokers` | floor-sheet dates/range/trail, broker directory, extra broker trail/whale queries | Filters/date and active view gate trails |
| `/debentures` | MF debenture list | One query |
| `/ipo-pipeline` | pipeline-by-type, overview, approvals | Three queries |
| `/sector-heatmap` | screener, sectors, snapshot, three index graphs | Six query hooks |
| `/best-shares` | screener, bars for ranked symbols, enriched portfolio | Bars depend on calculated top symbols |
| `/sectors/$sectorName` | screener, sectors, snapshot, daily/intraday sector history | History gated by resolved sector/range |
| `/transactions` | holding symbols, selected-symbol transactions | Transaction key changes with selected symbol/all |
| `/time-machine` | symbol history, MF scheme detail, dividends, snapshot, MF schemes, comparison stock/fund series | Single vs compare mode and entered symbols control multiqueries |
| `/stock-compare` | screener data (from shared `StockCompare` component) | Selected comparison symbols |
| `/reports` | redirect to `/ipo?tab=applications` | No reports-page request of its own |
| `/tools` | none | Catalog only |

`useQuery` hooks inside shared components add calls beyond this table: e.g.
IPO application reports, market overview, portfolio history/day cards, watchlist
panel, and stock/detail sheets. Query key reuse can make their marginal request
cost zero when cached, but they still matter on a cold path.

The earlier route inventory’s counts are a checkpoint, not a verified exhaustive
budget. `time-machine`, shared tool components, side sheets, sidebar, and
app-shell observers add work that a route-file-only `useQuery` grep misses.

## How often requests can fire

- **React Query stale time** is not a timer. A query with `staleTime: 30m`
  usually does not refetch merely because 30 minutes passed; it becomes stale,
  then refetches on a later mount, focus/reconnect, invalidation, or explicit
  refetch. Repeated visits during freshness reuse the cache for that browser
  session.
- **Polling is a timer** while an enabled observer is active. Confirmed recurring
  hotspots: UDF 1D history every 15s with `refetchIntervalInBackground: true`;
  terminal broker quote every 5s in applicable 1D broker-linked mode; market
  depth's six feeds at the selected auto-refresh interval; broker order/AMO
  views at 30s and broker quote/depth query defaults at 30s where enabled;
  applicable issues every 120s; portfolio query every 60s. Check each view's
  option overrides before multiplying these intervals.
- A 15s poll is at most 240 app-server calls/hour per continuously active
  observer. A 5s poll is at most 720/hour. These are upper bounds per active
  browser observer, before server-cache suppression; hidden-tab behavior and
  route unmounting differ by query. The current background flag means UDF 1D
  continues while hidden. Terminal broker liveTick also explicitly allows
  background polling.
- Server caches suppress upstream fetches, not the browser-to-app-server
  request. On a cache miss, one `getMarketSnapshot` fans out to status, indices,
  summary and live price helpers; its subcalls can independently hit cache.
  One `getScreenerData` fans out to live prices, dividends, financials and
  batched face-value work. A “single endpoint” can therefore create several
  upstream requests on a cold cache.
- Process-local cache means one user may hit a warm worker while another
  instance has a cold cache. For paid hosting, measure cold/warm rates and
  instance count; do not assume one global upstream call per TTL.

## Likely low-value or avoidable work

Prioritized by likely repeated cost and user intent, pending telemetry:

1. **Always-mounted ScripSheet eager data**: portfolio, broker connections,
   WACC report, investment summary, MF schemes are queried before the user
   chooses a stock. Defer nonessential queries until opening the sheet and/or
   switching to the relevant detail tab. This cuts server traffic for users
   who never use the sheet; cache reuse means impact is smaller for users who
   have already loaded those keys elsewhere.
2. **Bell data fetched before the user opens the bell**: seven notice sources
   support real features, but the app currently performs the initial work for
   every dashboard user. A compact badge endpoint or lazy notification panel
   could reduce requests; preserve urgent notification behavior if that is a
   product requirement. Snapshot is already needed by shell.
3. **Background terminal loops**: stop/pause 15s UDF and 5s broker quote loops
   when document is hidden, chart is not visible, market is closed, or symbol
   is not being actively watched. UDF's `refetchIntervalInBackground: true` is
   verified; broker liveTick also uses `true`. Keep intentional live use
   explicit and user-visible.
4. **Market-depth auto refresh**: six observers refetch together every five
   minutes by default. Measure page use and whether a live matrix needs six
   feeds at that cadence; query dedupe only helps where keys are shared, but
   each refresh can still produce a server request per unique key.
5. **Screener bundle size and freshness**: five routes use the same
   `screenerDataQuery()` key (`["screener-data"]`), so they dedupe in one
   browser cache and share in-flight work. Its 5m stale time can still cause a
   cold app-server request after expiry. The endpoint's price/dividend/face
   value/financials bundle is large; review which views need which fields and
   split server work only if measured payload/upstream cost warrants it. Raising
   stale time to hours is a freshness decision, not an automatic no-loss win.
6. **Repeated auth guard**: verify `beforeLoad` execution across child route
   transitions and measure call volume before changing it. Auth check is
   security-critical; do not replace it with only a 2h client cache.
7. **Dead server functions**: repo-wide reference scan still finds ten listed
   functions without consumers outside their definition: `deleteBrokerWatchlist`,
   `placeBrokerTrigger`, `getEdisStatuses`, `checkEdisTransferFn`,
   `submitEdisTransferFn`, `getAppliedDetail`, `canApplyToIssue`, `getMyShares`,
   `getWaccCalculated`, `getScrip`. These cause no runtime requests today.
   EDIS check/submit may be unfinished feature work; treat as cleanup, not a
   hosting cost reduction.

## What can move to the client?

“Client-side” can mean either browser-side computation or browser-to-provider
network calls. The safe/high-value option is usually computation, not exposing
providers directly.

- **Good candidates:** filtering, sorting, sector grouping and ranking over
  an already-fetched screener payload; chart aggregation/resampling; local
  watchlist/alert comparisons; derive one route view from a shared bundle.
  This saves server CPU and duplicate payload processing, but does not reduce
  the initial upstream fetch.
- **Conditional candidates:** public/static metadata or feed data whose terms,
  CORS, stability and rate limits permit direct browser fetch. Validate provider
  policy and CORS before moving anything; direct calls can multiply provider
  traffic per user and remove the shared server cache.
- **Keep server-side:** MeroShare/CDSC (httpOnly session token), private broker
  APIs/credentials, keyed world providers, protected MF feeds and any API whose
  key or session must remain secret. Public Yahoo/YONEPSE endpoints could
  technically be fetched in the browser only after checking CORS, reliability,
  rate limits and licensing; doing so likely increases per-user calls and loses
  cache sharing.
- **Visibility-aware polling** is a client behavior worth implementing, while
  the fetch remains proxied server-side.

## Recommended measurement before optimization

Add privacy-safe server request telemetry keyed by function/provider and cache
outcome, not by financial payload or credentials. Capture:

- app function name, route/source, enabled user flow, duration, result/error;
- upstream provider + endpoint family, cache hit/miss/stale fallback, duration;
- whether request was poll/manual/initial and whether tab was visible;
- aggregate unique users/sessions and requests per active user/day.

Then compare (a) app-server request count to (b) upstream cache misses. This
answers whether cost is hosting/server CPU or provider quota. Start with
`getMarketSnapshot`, `getScreenerData`, UDF history, terminal broker quote,
market-depth auto-refresh, bell, and ScripSheet. Do not log credentials,
MeroShare tokens, account numbers, holdings, or raw request bodies.

## Action order

1. Instrument app-function and upstream cache-hit/miss totals; establish per-user
   baseline through common journeys (new login, dashboard only, bell unopened,
   terminal 1D, market depth, broker linked, global lots).
2. Gate ScripSheet's unused prefetches and pause hidden-tab polling; verify
   visible feature behavior and request reduction.
3. Review whether bell notices need to be eager; keep a cheap badge path if
   users depend on urgent notices.
4. Tune market-depth cadence and screener freshness based on actual use and
   freshness requirements.
5. Revisit server caching strategy for multi-instance hosting (shared cache or
   CDN only for genuinely public data); retain server-side secrets and session
   checks.

## Important corrections to the earlier draft

- Bell is seven eager notice query observers plus one alerts-gated snapshot;
  snapshot is separately and unconditionally queried by AppShell, so it is not
  alert-only at the app level. Bell inputs supply actual notice categories.
- The shared screener key is already canonical; recommendation to add one is
  obsolete.
- `getCurrentUser()` is in `_dash.beforeLoad`, but “every child navigation” is
  not established by source inspection.
- Route-only hook counts omit persistent components, the time-machine route,
  nested components and conditional/multi-query hooks. The previous table is
  an orientation map, not an exhaustive per-user request budget.
- The application has 146 current `createServerFn` declarations under
  `src/lib`, not the earlier 178 estimate. Function count does not predict
  provider cost.

## Applied freshness and request-reduction changes

YONEPSE's current developer docs list IPO upcoming/archive and proposed
dividend data as daily updates, and company financials as a manual/optional
scraper run. Based on those source cadences:

- Server and browser caches for IPO archive, proposed dividends, financial
  reports, face values and the screener research bundle are now six hours.
  Query `gcTime` is longer so SPA navigation can reuse these results.
- `getScreenerResearchData` no longer returns live prices. Market-depth,
  heatmap and mutual-fund pages now read prices from their already-used
  `marketSnapshot` key; research payloads load only for best-shares, sector
  fundamentals and stock comparison. This avoids repeatedly serializing and
  transferring the all-symbol financial dataset on price-only views.
- The per-user CDSC applicable-IPO query no longer runs a 120s interval. Its
  cache is five minutes and successful application actions invalidate it.
  Current issues and application reports remain user-specific and are not put
  in a shared server cache.
- MF catalogs, products, approvals and pipeline have six-hour defaults;
  performance, current holdings/valuation and feed health retain 30-minute
  cache paths. Aggregated holdings maps use a two-hour client lifetime matching
  their existing two-hour server cache.
- WACC report and enriched-portfolio query freshness are now five and one
  minutes respectively; WACC mutation already invalidates the report key.
- NEPSE/MF JSON cache misses are coalesced within each process. Failed refreshes
  serve stale data and are retried after a short cooldown instead of being
  retried by every incoming request.

NEPSE live prices, indices, market summary and movers now use a session-aware
cache: one minute during the scheduled Monday–Friday 11:00–15:00 Nepal time
window, then until the next scheduled opening while closed. Market status stays
on a one-minute check so delayed openings and holidays can be detected.
Market-depth and market pages pause their repeated price-data requests while
closed and resume when status reports the market open. Yahoo quotes use a
separate one-minute regular-session cache (15 minutes while closed), leaving
six-hour historical chart caching untouched. Terminal chart polling, broker
quotes and active order polling retain their short cadences. These in-memory
caches remain per-instance; there is no shared durable cache across workers.
