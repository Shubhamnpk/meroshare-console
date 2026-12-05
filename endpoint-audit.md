# Endpoint audit — meroshare-next

> Git-ignored working file. Read-only investigation, no code changes.
> Compiled 2026-11-20 (read tree includes 10 uncommitted files, treated as
> Shubham's in-progress work). Verified claims are marked; estimates are marked.
> Goal: map every endpoint, how often it fires, which user flow triggers it,
> flag useless/wasted calls, and list what could move client-side. Context:
> hobby app that may get paid hosting, so the cost that matters is upstream
> API hits (MeroShare/CDSC, BITNEPAL, Finnhub/TMS, Yahoo) plus server load.

## 1. Architecture (why "move to client" is limited)

- TanStack Start (vite 8) + React 19 + TanStack Query, bun runtime.
- **Every third-party market-data call is deliberately proxied server-side.**
  Rationale in the codebase: browser never hits a third party. This hides API
  keys, enables provider swap, and lets one upstream fetch serve many clients
  (in-memory caches). So "client side" is only viable for (a) pure
  computation/filtering over data we already fetched, or (b) data needing no
  secret. The MeroShare/CDSC token stays server-side in an encrypted httpOnly
  cookie, 2h max age (`session.server.ts`).
- Single client→server map: `src/lib/queries.ts` (all `queryOptions`, staleTimes,
  enabled flags). ~178 `createServerFn` total (counted).

## 2. Endpoint inventory by domain (counted)

| Domain | File(s) | # fns | Notes |
|---|---|---:|---|
| brokers | `src/lib/brokers/brokers.functions.ts` | 47 | largest surface; 2 dead |
| market | `src/lib/nepse/market.functions.ts` | 24 | `getExchangeMessages` used (line 191, getNews); `getScrip` dead |
| funds (MF) | `src/lib/...` MF functions | 18 | |
| portfolio | portfolio functions | 13 | 2 dead |
| IPO | IPO functions | 12 | 2 dead |
| account | account functions | 10 | |
| world/market | world functions | 10 | Finnhub/TMS/Yahoo behind server cache |
| EDIS | `src/lib/meroshare/edis.functions.ts` | 10 | 3 dead; route behind `edisBeta` flag (default off) |
| auth | auth functions | 6 | email/pass + CDSC |
| watchlist | | 3 | |
| SIP | | 3 | |
| UDF | | 2 | |

## 3. Dead endpoints (defined, zero consumers outside their own file — verified by repo-wide reference scan)

1. `deleteBrokerWatchlist` — brokers
2. `placeBrokerTrigger` — brokers
3. `getEdisStatuses` — `edis.functions.ts:63`
4. `checkEdisTransferFn` — `edis.functions.ts:87`
5. `submitEdisTransferFn` — `edis.functions.ts:101`
6. `getAppliedDetail` — IPO
7. `canApplyToIssue` — IPO
8. `getMyShares` — portfolio
9. `getWaccCalculated` — portfolio
10. `getScrip` — market

No runtime cost (never called) but they are dead surface. Note: the EDIS
submit/check pair may be in-progress work, not true dead code — confirm with
Shubham before deleting. The `/edis` route is gated behind the `edisBeta`
preference (default false) and, when on, fires 5 queries:
`edisTransferActiveQuery`, `edisNodelQuery`, `edisPoolAccountQuery`,
`edisWaccLeftQuery`, `edisDisclaimerQuery` (`src/components/tools/edis.tsx`).

## 4. Route → query budget

Query counts = `useQuery` calls verified in each route file. Many are
`enabled`-gated; “fired” means worst case for a user who has that feature on.

### Persistent shell (fires on every `_dash` page)

- `_dash.tsx` `beforeLoad`: `getCurrentUser()` on every navigation.
- `NotificationBell` (always mounted in `app-shell.tsx`): 8 queries —
  `currentIssues`, `ipoArchive`, `session`, `ownDetail`, `dividends`,
  `exchangeMessages`, `holdingSymbols`, and `marketSnapshot` (only when price
  alerts exist in localStorage — gated).
- `CommandPalette`, `ScripSheet`, `WatchlistFloatHost` mounted, queries on
  demand.

### Per route

| Route | Queries (verified) | Refetch / staleness |
|---|---|---|
| `index` (public) | 1 (capitals) | — |
| `releases` (public) | 2 (user, releases) | — |
| `_dash.dashboard` (landing) | 12 base + 1 cond = **13**: enrichedPortfolio, applicableIssues, currentIssues, ipoArchive, marketSnapshot, indexGraph(NEPSE), investmentSummary, dividends, applicationReports, holdingSymbols, globalValuation (if global lots), indexDaily(NEPSE,10) when chart open | mostly 30s–30m staleTime |
| `_dash.terminal` | **23** useQuery calls: brokerConnections, marketSnapshot, enrichedPortfolio, investmentSummary (portfolio mode), mfSchemes, todayOrders, termAmos, amoEditQuote, series(symbol), udf, indexHistory, scrip1DProbe, udf1DProbe, indexDaily, liveTick, compareA/B, netWorth, worthIntraday, worldQ, globalDay, fundDetail, fundFin — most gated by mode/symbol | 30s index refetch; **15s refetchInterval + inBackground** on 1D UDF series; liveTick 15s stale; broker quote refetch 5s when brokerLinked (1D only) |
| `_dash.broker` | ~14 (checkpoint) | **30s** orders/carriedOrders/amoList; order-ticket **20s fallback when WS down**; `use-broker-ws.ts` WS replaces polling when live |
| `_dash.market-depth` | 6+ (checkpoint) | settings-driven `autoRefresh` + `refreshMinutes` |
| `_dash.portfolio` | 7: enrichedPortfolio(inline), investmentSummary, marketSnapshot, mfSchemes, brokerConnections, brokerHoldings(cond), globalValuation(cond) | 30s–1h |
| `_dash.analytics` | 2: enrichedPortfolio, globalValuation | |
| `_dash.settings` | 4: session, capitals, brokerConnections, brokerVaultStatus | |
| `_dash.calendar` | 4: dividends, holdingSymbols, enrichedPortfolio, currentIssues | |
| `_dash.wacc` | 2 components, up to 5 each: waccReport, investmentSummary, holdingSymbols, waccScrips, waccSearch(cond on typed scrip) | |
| `_dash.ipo` | 3 components, up to 8: currentIssues, ipoArchive, mfPipelineByType, session, applicableIssues, applicationReports, appliedDetails(cond) | |
| `_dash.mutual-funds` | 13 base + 5 cond on selection: managers, schemes, performance, **screenerData**, pipelineByType, pipelineOverview, feedHealth, approvals, debentures, products, scheme, managerFacts, managerDetail, managerHoldings, marketHoldings, managerProduct | 30m staleTimes dominate |
| `_dash.sip` | 2 base + 2 cond: enrichedPortfolio, sipLandscape, mfScheme(cond), sipSimulation(cond on typed symbol) | |
| `_dash.edis` | 5 (only when `edisBeta` on) | |
| `_dash.activity` | 1: activityLogQuery(range) | |
| `_dash.reports` | redirects to IPO applications | |
| `_dash.profile` | 7: accountProfile, brokerConnections, brokerHoldings, brokerKycBundle, brokerBanks, brokerDocUrls(cond), brokerGeoLabels(cond) | |
| `_dash.market` | 5 + cond: indexGraph(graphName), snapshot, movers, marketSectors, dividends, faceValues (1 per chunk via `useQueries`) | |
| `_dash.stock-compare` | screener data via child component | |
| `_dash.brokers` | 4 base + 2 cond: floorSheetDates, floorSheetRange, floorSheetTrail, brokerDirectory; 2 more trail queries in whale view | |
| `_dash.debentures` | 1: mfDebentureListQuery | |
| `_dash.ipo-pipeline` | 3: mfPipelineByType, mfPipelineOverview, mfApprovals | |
| `_dash.sector-heatmap` | 6: screenerData, marketSectors, snapshot, indexGraph(NEPSE/SENSITIVE/FLOAT) | |
| `_dash.best-shares` | 3: screenerData, scripBars(topSymbols), enrichedPortfolio | |
| `_dash.sectors.$sectorName` | 4: screenerData, marketSectors, snapshot, indexDaily(cond), intraday(cond) | |
| `_dash.tools` | no route query; catalog/search box only | |
| `_dash.transactions` | 2: holdingSymbols, transactionsQuery(symbol) | |
| `_dash.time-machine` | stock/fund histories, dividends, snapshot, MF schemes; comparison queries by mode/symbol | |

### Server-side caches (upstream hit suppressors)

- NEPSE feed (`src/lib/nepse/feed.server.ts`): in-memory cache.
- World feed (`src/lib/world/feed.server.ts`): quote **60s**, history **6h**,
  intraday **5m**, company **24h**.
- Floor sheets: fast **60s**, slow **30m**, daily.
- Client staleTimes in `queries.ts`: mostly 30s (live-ish) to 30m (daily-ish);
  some 10m/1h/24h. `globalValuation` 60s, `globalDaySeries` 5m, FX 1h.

## 5. What's actually wasteful (ranked)

1. **`getScreenerData` fat bundle** — one endpoint returns prices + dividends +
   face values + financials, consumed by 5 routes (sector-heatmap,
   mutual-funds, best-shares, sectors.$sectorName, market-depth). The query key
   is already the literal constant `['screener-data']`, so those consumers
   share one browser key and dedupe while warm. Remaining costs: a cold/stale
   app-server request and delivering fields a given route may not use. The
   fetch stays server-side (upstream BITNEPAL key).
2. **NotificationBell data is eager.** Seven notice queries run even when the
   bell is unopened; the eighth, market snapshot, is alert-gated but also
   requested by AppShell for the market-status indicator. The seven data sets
   supply actual notice categories, so call them unused only if the product
   chooses to defer notifications. Consider lazy loading or a compact badge
   endpoint.
3. **App-wide ScripSheet prefetch.** Portfolio, broker connections, MF schemes,
   WACC report and investment summary are queried even before the user picks a
   stock. Defer until sheet open/relevant tab; this is likely avoidable for
   users who do not use the sheet.
4. **Terminal polling:** 1D UDF data polls every 15s in background; broker live
   quote may poll every 5s in background. Pause when hidden or inactive.
5. **Market-depth auto-refresh:** six query families refresh at configured
   cadence; the preference defaults to enabled at 5m. Consider opt-in or lower
   request cadence after measuring use.
6. **Repeated daily bundles:** dividends, IPO archive and MF schemes have
   30m stale times; current issues 5m. Raising freshness windows may reduce
   repeat work but is a data-freshness decision, not guaranteed zero UX loss.
7. **Auth guard frequency:** `getCurrentUser()` is called from `_dash`'s
   `beforeLoad`; verify route lifecycle/traffic before optimizing. Keep server
   auth checks.
8. **10 unused functions:** zero runtime cost today; delete/finish only as
   cleanup. EDIS check/submit may be WIP.

### Already well-gated

- `globalValuation`/`globalDaySeries` disabled without global lots.
- Bell market snapshot observer disabled without price alerts (AppShell has its
  own same-key market snapshot observer).
- Broker queries generally require a broker connection; live WS replaces some
  polling, with fallback polling when WS is down.
- Typed-input queries such as WACC search and SIP simulation are gated.

## 6. Client-side move candidates

1. **Filter/sort/search already-fetched bundles client-side.** Screener search,
   ranking, sector grouping and comparisons can derive views from shared data.
   This saves repeated computation, not the initial upstream fetch.
2. **Pause polling when the tab is hidden** (terminal UDF and broker loops).
   Requests remain server-proxied but stop while the user is away.
3. Public feeds could technically be fetched in browsers only after checking
   provider terms, CORS, rate limits and reliability. Direct fetches lose shared
   caching and can increase provider calls per user.

Keep MeroShare/CDSC (httpOnly token), broker APIs (vaulted credentials), and
keyed world/MF providers server-side.

## 7. Next steps

1. Add aggregate telemetry separating app-server calls from upstream cache
   misses; log provider family/cache outcome, not credentials or financial data.
2. Measure common journeys: dashboard only, bell unopened, terminal 1D, market
   depth, broker linked, and global lots.
3. Use the results to prioritize lazy ScripSheet/bell data and hidden-tab
   polling; then revisit stale times and cache sharing for paid multi-instance
   hosting.

## 8. Relevant files

- `src/lib/queries.ts` — query keys, stale times, enabled flags and polling.
- `src/lib/nepse/feed.server.ts` — NEPSE upstream feeds/cache.
- `src/lib/brokers/brokers.functions.ts` — broker server functions.
- `src/lib/nepse/market.functions.ts` — market server functions.
- `src/lib/meroshare/edis.functions.ts` — EDIS server functions.
- `src/components/app-shell.tsx` and `src/components/notification-bell.tsx` —
  persistent shell queries.
- `src/components/market/scrip-sheet.tsx` — global stock detail sheet queries.
- `src/routes/_dash.terminal.tsx` — heaviest route and active polling.
- `src/hooks/use-broker-ws.ts` — broker WebSocket.
- `src/lib/world/feed.server.ts` — world quote/history cache.
- `endpoint-analysis-deep.md` — expanded analysis retained separately.
