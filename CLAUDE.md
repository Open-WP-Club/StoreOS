# CLAUDE.md - AI Assistant Guide for StoreOS - Built for WooCommerce

## Project Overview

StoreOS - Built for WooCommerce is a Wails v3 (Go) desktop application for managing multiple WooCommerce stores. The UI is React + TypeScript running in the system web view (WKWebView, WebView2, WebKitGTK); Go provides the native side. It provides a streamlined interface for managing orders, products, inventory, coupons, taxes, customers, and an in-house POS across multiple WooCommerce installations.

**Key Features:**

- Multi-store management from a single interface
- Advanced order management with search and filtering
- Product CRUD operations with bulk editing, variations, attributes, categories
- Real-time inventory tracking
- Point of Sale (POS) mode with cart, checkout, daily reports
- Comprehensive analytics dashboard (sales, orders, products, customers, financial, geographic, KPIs)
- Coupons, tax rates, product reviews, activity log, store health
- Smart caching system with IndexedDB persistence
- Progressive data loading for large datasets
- Offline mutation queue (actions replay when connection returns)
- Global search across multiple data types

## Technology Stack

### Core Technologies

- **Wails v3 (Go)** - Desktop shell: window, menu, keychain, files, printing, fiscal device, updater, store proxy (`*.go`, `internal/`)
- **React 19.x** - UI library with hooks (React Compiler via `@rolldown/plugin-babel` + `reactCompilerPreset` in `config/vite.config.ts`)
- **TypeScript 7.x** (`tsc`; TS 6 API kept for tooling) - Strict mode (see `tsconfig.json` gotchas below)
- **Vite 8** - Build tool/dev server (`config/vite.config.ts`; always via the package.json scripts or `-c config/vite.config.ts`); `vite build` writes `dist/`, which `main.go` embeds
- **Zustand 5.x** - Lightweight state management with persistence, split into domain stores
- **Tailwind CSS 4.x** - Utility-first styling framework
- **React Router 7.x** - Client-side routing

### Key Dependencies

- **@woocommerce/woocommerce-rest-api** - Official WooCommerce REST API wrapper
- **Axios** - HTTP client for API requests
- **Chart.js** / **react-chartjs-2** - Data visualization
- **Lucide React** - Icon library
- **jsPDF** / **jspdf-autotable** - PDF export
- **DOMPurify** - HTML sanitization (ships its own TS types — do not add `@types/dompurify`)
- **immer** - Immutable state updates
- **IndexedDB** - Browser-based persistent storage

### Development & Testing Tools

- **Vitest 5.x** - Test runner (`jsdom` environment), **not Jest** — 225 test files, ~2,600 tests
- **@testing-library/react** + **jest-dom** matchers + **user-event**
- **ESLint 10.x** - Flat config (`eslint.config.js`, not `.eslintrc.json`), includes `eslint-plugin-react-compiler`
- **Prettier** - Code formatting
- **typescript-eslint 8.x** - needs the TS 6 API (`<6.1.0`), hence the side-by-side aliases: `typescript` = `@typescript/typescript6` (tooling, bin `tsc6`), `@typescript/native` = `typescript@7` (bin `tsc`, used by `pnpm run typecheck`). Don't collapse them until typescript-eslint supports TS 7

## Codebase Structure

```
StoreOS/
├── main.go                   # only embeds dist/ + package.json (go:embed cannot reach outside its dir) and calls app.Run
├── internal/
│   ├── app/                  # Go app (package app): the bound `App` service (every exported method is callable from the page
│   │                         # as `github.com/Open-WP-Club/StoreOS/internal/app.App.<Method>`, pinned by TestBindingPrefix),
│   │                         # menu, notify, updater*, proxy (/__store), guard, links, nav*/navguard*/navpolicy (navigation
│   │                         # guard, cgo .m/.c next to their .go), mcp.go (AI access, docs/MCP.md), + *_test.go
│   └── secure, files, printing, fiscal, winwv2, mcp   # OS keychain key, reports/backups, receipts/labels, Datecs FP,
│                             # WebView2 glue, MCP server/tools/relay/stdio shim
├── src/
│   ├── components/           # ~50 reusable React components (.tsx), incl. subfolders:
│   │   ├── analytics/        # AnalyticsRevenueCards, AnalyticsTopProducts
│   │   ├── dashboard/        # DashboardTodayPerformance, DashboardTopProducts, DashboardWeeklyStats
│   │   ├── settings/         # SettingsLanguage, SettingsPrinter, SettingsNotifications, SettingsSecurity, SettingsBackup
│   │   ├── DataManager.tsx   # Headless global data-fetch manager (mounted once at App root)
│   │   ├── Layout.tsx        # Main layout with navigation + ErrorBoundary per route
│   │   ├── QuickSwitcher.tsx / CommandPalette.tsx  # Keyboard-driven navigation
│   │   ├── Modal.tsx         # Shared modal shell (backdrop/Escape/aria); new modals should use it
│   │   ├── ScheduledReportRunner.tsx, ReorderReportModal.tsx, OfflineIndicator.tsx
│   │   ├── POSCart.tsx, POSProductGrid.tsx, POSDailyReportModal.tsx, ...  # POS mode
│   │   └── __tests__/        # Component tests
│   ├── pages/                 # 26 route-level page components (.tsx)
│   │   ├── Dashboard.tsx, OrdersPage.tsx, ProductsPage.tsx, InventoryPage.tsx, POSPage.tsx
│   │   ├── CouponsPage.tsx, TaxPage.tsx, ReviewsPage.tsx, CustomersPage.tsx
│   │   ├── AttributesPage.tsx, CategoriesPage.tsx, ActivityLogPage.tsx, StoreHealthPage.tsx
│   │   ├── AnalyticsPage.tsx, SalesAnalyticsPage.tsx, OrderAnalyticsPage.tsx,
│   │   │   ProductAnalyticsPage.tsx, CustomerAnalyticsPage.tsx, FinancialAnalyticsPage.tsx,
│   │   │   GeographicAnalyticsPage.tsx, KPIDashboardPage.tsx
│   │   └── SetupPage.tsx, SettingsPage.tsx, MultiStoreView.tsx, OrderDetailPage.tsx, ProductEditPage.tsx
│   ├── services/woocommerce/  # WooCommerceService — split by resource (see Service Layer below)
│   │   ├── base.ts, orders.ts, products.ts, customers.ts, coupons.ts, tax-reviews.ts, admin.ts, index.ts
│   ├── stores/                 # Zustand — split into 10 domain stores + posStore; cache/ holds per-resource slices (ordersSlice, productsSlice, ..., persist.ts) (see State Management below)
│   │   ├── storeConfigStore.ts, themeStore.ts, settingsStore.ts, searchStore.ts, cacheStore.ts,
│   │   │   appSettingsStore.ts, offlineStore.ts, notificationStore.ts, activityLogStore.ts, posStore.ts
│   │   ├── storeUtils.ts     # Shared helpers: prependAndTrim<T>(), nowMs(), nowISO()
│   │   └── index.ts          # Barrel export + convenience hooks
│   ├── hooks/                 # useProgressiveLoading, useOfflineMutation, useCouponForm, useAnalyticsBase, usePOS*, ...
│   ├── contexts/ToastContext.tsx
│   ├── utils/
│   │   ├── indexedDBCache.ts, csvExport.ts (+downloadBlob), pdfExport.ts, currency.ts (+storeCurrencySymbol), dateTime.ts, i18n.ts
│   │   ├── chartSetup.ts, lowStock.ts, reorderReport.ts, reportSchedule.ts, posOfflineSale.ts
│   │   ├── secureStorage.ts, pinHash.ts   # see Security Considerations
│   │   ├── kpiCalculator.ts, memoryMonitor.ts, backup.ts, startupMetrics.ts
│   │   └── search/            # searchService.ts re-exports from here: fuzzy, orders, products, customers, utils
│   ├── types/                  # Domain-split TS types: orders, products, customers, coupons, tax, reviews, electron.d.ts (the `window.electronAPI` bridge types),
│   │   │                        cache, activity, analytics, offline, store, ui, common, api, global.d.ts
│   │   └── index.ts            # Barrel re-export
│   ├── constants/config.js    # TIME, CACHE_EXPIRY, INVENTORY, PAGINATION, SEARCH, API, UI thresholds
│   ├── App.tsx, main.tsx, index.css
│   └── __test_utils__/        # Shared test fixtures/mock factories
├── e2e/                       # Playwright e2e: web build in Chromium + fakeBridge.ts + mockWoo.ts
├── build/ + scripts/          # per-OS packaging inputs; scripts/wails.sh (dev/build, macOS), scripts/package.sh (release)
├── docs/                      # ARCHITECTURE.md (Wails design + decisions), MCP.md, TESTING.md, MANUAL_TEST.md,
│                              # SECURITY_RELEASE.md, WAILS_RELEASE.md, CSV_EXPORT_CHANGES.md
├── config/                   # vite.config.ts (the only Vite config: CSP meta, path aliases, manualChunks, Tailwind/PostCSS inline;
│                             # `pnpm run build` → dist/), vitest.config.ts, vitest.setup.ts, vitest.woo.config.ts
├── test/                     # mocks/ (chart.js + react-chartjs-2 Vitest aliases), integration/ (real-Woo suite),
│                             # docker/woocommerce/ (the disposable store for it)
├── assets/                   # app icons (page imports icon.svg; packaging uses .icns/.ico/.png)
├── eslint.config.js, .prettierrc   # stay at the root: editors discover them there
├── tsconfig.json              # Strict TS incl. noUncheckedIndexedAccess (see gotcha below)
└── package.json
```

**Path aliases** (defined in `tsconfig.json`, `config/vite.config.ts` and `config/vitest.config.ts` — keep them in sync if you add one):
`@/*`, `@components/*`, `@pages/*`, `@stores/*`, `@hooks/*`, `@utils/*`, `@services/*`, `@constants/*`

## Key Architectural Patterns

### 1. State Management Architecture

Zustand state is **split into 10 domain stores** (not one monolithic store). Each has its own file in `src/stores/` and is exported from `src/stores/index.ts`:

| Store                        | Responsibility                                                                        |
| ---------------------------- | ------------------------------------------------------------------------------------- |
| `useStoreConfig`             | Configured WooCommerce stores, `currentStoreId`, add/update/remove/select             |
| `useTheme`                   | `light`/`dark` theme                                                                  |
| `useSettings`                | Auto-refresh config, dynamic `refreshOrders`/`refreshProducts`/`refreshAll` callbacks |
| `useSearch`                  | Recent searches, saved filter presets                                                 |
| `useCache`                   | In-memory + IndexedDB cache for products/orders/customers/coupons                     |
| `useAppSettings`             | Low-stock threshold, order-split-days, and other configurable business thresholds     |
| `useOffline`                 | Offline mutation queue (see `useOfflineMutation` hook)                                |
| `useNotifications`           | Notification center, sound/confetti toggles, order-celebration overlay                |
| `useActivityLog`             | User activity log                                                                     |
| `useScheduledReports`        | Scheduled report settings (type, frequency, time, format, `lastRun`); persisted       |
| `posStore` (separate module) | POS cart/checkout state — imported directly, not via `src/stores` barrel              |

Always use the individual hooks (the old combined `useStore()` shim was removed).

```typescript
// Preferred (current) pattern
import { useCache, useStoreConfig } from '../stores';

const currentStore = useStoreConfig((state) => state.getCurrentStore());
const orders = useCache((state) => state.cache.orders?.data);
```

#### Persistence Strategy

- **localStorage**: Store configurations, theme, searches, filter presets, settings (via Zustand `persist`)
- **IndexedDB** (`woocommerce-cache`, v5): products/orders/customers/coupons are stored one record per item in `<name>_items` (keyPath `id`) plus `meta:<scope>` records; use `saveCollection` / `applyCollectionDelta` / `getCollection`. Legacy whole-array blobs migrate on upgrade.

### 2. Data Caching Strategy

Cache expiry times live in `src/constants/config.js` (`CACHE_EXPIRY`) — this is the source of truth, not hardcoded numbers scattered in components:

```javascript
PRODUCTS_RECENT: 30 min   PRODUCTS_OLD: 7 days   (modified < / >= 7 days ago)
ORDERS_RECENT: 15 min     ORDERS_COMPLETED: 180 days
CUSTOMERS: 1 hour         COUPONS: 2 hours       DEFAULT: 30 min
```

#### Cache Tiers

1. **In-Memory Cache (`useCache` store)**: Fastest access, cleared on reload
2. **IndexedDB Cache**: Persistent, survives reloads (`src/utils/indexedDBCache.ts`)
3. **API Fetch**: Last resort when cache is invalid/expired

Orders and products are each split into recent/old buckets so hot data stays fresh (short TTL) while historical data is cached aggressively (long TTL), dramatically cutting API calls. See `src/stores/cacheStore.ts` for the actual freshness-check logic per resource.

### 3. DataManager — Global Headless Fetcher

`DataManager` (`src/components/DataManager.tsx`) is **not** a per-page wrapper anymore. It's a headless component (`function DataManager(): null`) mounted **once at the App root** that never unmounts. It owns all background fetching/refresh/notification logic centrally, so navigating between pages doesn't interrupt or restart loads.

Pages do **not** pass `dataType`/`onDataLoaded` props to it. Instead, pages read data directly from the relevant store and trigger fetches themselves:

```typescript
// Actual current pattern (e.g. OrdersPage.tsx)
import { useStoreConfig, useCache, useSettings } from '../stores';
import WooCommerceService from '../services/woocommerce';
import { useProgressiveLoading } from '../hooks/useProgressiveLoading';

const currentStore = useStoreConfig((state) => state.getCurrentStore)();
const ordersFromCache = useCache((state) => state.cache.orders?.data ?? EMPTY_ORDERS);
```

### 4. Progressive Loading Pattern

```typescript
// src/hooks/useProgressiveLoading.ts
const { data, loading, progress, hasMore } = useProgressiveLoading({
  dataType: 'products',
  batchSize: 50,
  batchDelay: 500,
});
```

Benefits: immediate first-batch UI feedback, no UI freeze on large datasets, cancellable loads, progress indication.

### 5. Service Layer Pattern

`WooCommerceService` (`src/services/woocommerce/index.ts`) is composed via **class inheritance across resource-specific modules** — the public import path is unchanged (`import WooCommerceService from '../services/woocommerce'`), but the implementation is split:

```
base.ts        — constructor, API client init, shared helpers
orders.ts      — orders + order notes
products.ts    — products, batch ops, inventory, variations, categories, attributes
customers.ts   — customers
coupons.ts     — coupons
tax-reviews.ts — tax rates/classes + product reviews
```

```typescript
const service = new WooCommerceService(store); // store: { url, consumerKey, consumerSecret }

// All methods return { success, data, error } (ApiResponse<T> discriminated union)
const result = await service.getOrders({ status: 'processing' });
if (result.success) {
  // result.data is typed
} else {
  // result.error is typed
}
```

**Key Methods:** `getAllOrders()` / `getAllProducts()` (auto-pagination), `getProductsSince(lastSync)` (delta sync), `batchUpdateProducts()`, progressive loading via `onBatchLoaded` callback.
New: `getOrdersSince(lastSync)` (orders delta), `batchOrders/batchProducts/batchCustomers/batchCoupons`, and `admin.ts` read endpoints (`getSalesReport`, `getTopSellersReport`, `getPaymentGateways`, `getShippingZones`, `getWebhooks`, `getSettingGroups`).

## API Integration Patterns

### Standard API Call Pattern

```typescript
const currentStore = useStoreConfig((state) => state.getCurrentStore());
const service = new WooCommerceService(currentStore);

const result = await service.getOrders({ status: 'processing' });
if (result.success) {
  setOrders(result.data);
} else {
  showToast(result.error, 'error');
}
```

### Offline Mutation Pattern

Mutations (status updates, stock updates, coupon create/update/delete) go through `useOfflineMutation` so they queue automatically when offline and replay on reconnect:

```typescript
import { useOfflineMutation } from '../hooks/useOfflineMutation';

const { mutate } = useOfflineMutation();
await mutate({
  type: 'updateOrderStatus',
  execute: () => service.updateOrder(orderId, { status: newStatus }),
  // ...
});
```

### Delta Sync Pattern (Products Only)

```typescript
const lastSync = cache.products.lastSync; // ISO8601 timestamp
if (lastSync) {
  const result = await service.getProductsSince(lastSync, { per_page: 50 });
  // merge with existing cache
}
```

## Development Workflows

### Development Mode

```bash
pnpm run dev   # scripts/wails.sh dev — Vite on :5173 + the Go app loading it (Go changes need a restart; needs dist/ once)
```

### Building

```bash
pnpm run build            # vite build -c config/vite.config.ts → dist/ (embedded by Go; any `go` command needs dist/ to exist)
pnpm run wails:build      # macOS .app in bin/ (scripts/wails.sh)
pnpm run wails:package    # per-OS release packaging into release-wails/ (docs/WAILS_RELEASE.md)
```

### Testing

```bash
pnpm run test             # vitest run — full suite (225 files, ~2,600 tests)
pnpm run test:watch       # vitest (watch mode)
pnpm run test:coverage    # vitest run --coverage (v8 provider)
pnpm run test:e2e         # Playwright: `vite preview` of the web build in Chromium with e2e/fakeBridge.ts (not part of `test`;
                          # first run: pnpm exec playwright install chromium)
go vet ./... && go test -race ./...   # the Go side (needs dist/)
sh scripts/check.sh        # everything this machine can run, with timings + a `Local-checks:` line for the commit message (hosted CI is manual only and posts nothing; the per-OS Wails jobs run at release or via 'Wails (manual)')
```

Coverage thresholds (see `config/vitest.config.ts`): branches 25%, functions 30%, lines 35%, statements 35%.

### Code Quality

```bash
pnpm run lint             # eslint src e2e test
pnpm run lint:fix
pnpm run format           # prettier --write
pnpm run format:check
pnpm run typecheck        # tsc --noEmit
pnpm run typecheck:watch
```

## Code Conventions

### ESLint Configuration

Flat config (`eslint.config.js`), ESLint 10.x — **not** `.eslintrc.json`. Includes `eslint-plugin-react`, `eslint-plugin-react-hooks`, `eslint-plugin-jsx-a11y`, `typescript-eslint`, and `eslint-plugin-react-compiler` (warns when React Compiler has to skip optimizing a component due to disabled React rules).

`eslint-plugin-react` and `eslint-plugin-jsx-a11y` don't declare ESLint 10 support; they are wrapped in `fixupPluginRules` (`@eslint/compat`) and their peer warnings are allowed in `pnpm-workspace.yaml` (`peerDependencyRules`). Drop both once the plugins catch up.

### TypeScript Gotchas

`tsconfig.json` has `"noUncheckedIndexedAccess": true` — any array/object index access (`arr[i]`, `obj[key]`) is typed as possibly `undefined`, even when you "know" it's safe. Expect to add explicit checks or non-null assertions at index-access sites; this is the #1 source of new type errors when writing tests against array data.

### Prettier Configuration

```json
{
  "semi": true,
  "singleQuote": true,
  "tabWidth": 2,
  "trailingComma": "es5",
  "printWidth": 100,
  "arrowParens": "always",
  "endOfLine": "lf"
}
```

### Naming Conventions

**Files:**

- React components: `PascalCase.tsx` (e.g., `OrdersPage.tsx`)
- Utilities/services: `camelCase.ts`
- Hooks: `use*.ts` prefix
- Tests: colocated in `__tests__/` next to the code, `*.test.ts(x)`

**Components:** `PascalCase` names, `camelCase` props, `handle*` event handlers, `is*`/`has*`/`should*` boolean props.

**Variables:** `camelCase`; `UPPER_SNAKE_CASE` for constants (see `src/constants/config.js`).

### Import Order Convention

```typescript
// 1. External dependencies
import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';

// 2. Internal utilities/services/stores
import WooCommerceService from '../services/woocommerce';
import { useCache, useStoreConfig } from '../stores';

// 3. Components
import Layout from '../components/Layout';

// 4. Types (import type)
import type { Order } from '../types';
```

## Git Workflow

**Reality, not aspiration:** this repo does **not** use feature branches or PRs day-to-day — work is committed directly to `master`. Commit messages are short and often informal (`wip`, `update`, `Update ci.yml`) rather than strictly imperative-mood/descriptive; don't assume every commit follows a strict convention. When asked to create a PR/branch, follow the user's explicit instructions for that session rather than inferring a house style from history.

## Component Patterns

### Page Component Pattern

```typescript
import { useStoreConfig, useCache } from '../stores';
import WooCommerceService from '../services/woocommerce';
import Layout from '../components/Layout';

function MyPage(): React.ReactElement {
  const currentStore = useStoreConfig((state) => state.getCurrentStore());
  const data = useCache((state) => state.cache.products.data ?? []);

  return <Layout>{/* ... */}</Layout>;
}

export default MyPage;
```

`DataManager` doesn't need to be rendered per-page — it's already mounted once in `App.tsx`. New pages just read from the relevant store and, if they need to force a refresh, call the store's fetch/refresh action or `WooCommerceService` directly (see `useProgressiveLoading` / `useOfflineMutation` for the established patterns).

### Search Pattern

```typescript
import { searchOrders, applyOrderFilters } from '../utils/searchService'; // re-exports src/utils/search/*
```

### Toast Notifications

```typescript
import { useToast } from '../hooks/useToast'; // or contexts/ToastContext for the app-wide provider

const { showToast } = useToast();
showToast('Order updated successfully', 'success');
```

## Common Patterns & Best Practices

1. **Always check for a store before API calls** — `if (!currentStore) return <EmptyState .../>;`
2. **Use individual store hooks with selectors** for fewer re-renders — `useCache(state => state.cache.products.data)`.
3. **Route mutations through `useOfflineMutation`** rather than calling `service.update*` directly, so they survive offline periods.
4. **Progressive loading for 100+ item datasets** — `useProgressiveLoading`.
5. **Error handling** — always branch on `result.success`, show a toast, never let a rejected promise reach the UI unhandled.
6. **Optimistic updates** — update local state immediately, revert on `!result.success`.
7. **Dark mode** — every new component needs `dark:` Tailwind variants.
8. **Memoize expensive derived data** with `useMemo`/`useCallback`; the app also runs React Compiler, which auto-memoizes when ESLint's react-hooks rules are satisfied (see the `react-compiler/react-compiler` lint warning if it can't).

## Troubleshooting Guide

#### Orders/Products Not Loading

1. Check browser/DevTools console for errors.
2. Verify store is configured: `useStoreConfig.getState().getCurrentStore()`.
3. Check cache state: `useCache.getState().cache`.
4. Clear cache via the "Quick Sync" button or `useCache.getState().clearCache()`.
5. Verify API credentials.

#### Cache Not Updating After Changes

Call `useCache.getState().clearCacheForType('products')` after a mutation if you're not already going through `useOfflineMutation` (which handles this).

#### IndexedDB Corruption

DevTools → Application → IndexedDB → delete the `woocommerce-cache` database → refresh.

#### Infinite Update Loops

Usually a Zustand selector called during render that creates a new object/array each time. Use `useShallow` (re-exported from `src/stores`) for array/object selectors, or move the update into `useEffect`.

#### Search Not Working

Verify field names match the data shape (e.g. `billing.email`, not `email`) and that `src/utils/search/*` has a handler for the data type in question.

## Testing Guidelines

The project has a full **Vitest** suite (225 files, ~2,600 tests) — this is not a "manual testing only" project. Key points:

- `clearMocks: true` in `config/vitest.config.ts` — mock implementations reset between tests automatically.
- Set up mocks in `beforeEach()`, not inside `vi.mock()` factories.
- `jsdom` test environment; Chart.js and `react-chartjs-2` are aliased to hand-written mocks in `test/mocks/`.
- Shared fixtures/mock factories live in `src/__test_utils__/`.
- Run `pnpm run typecheck` separately from tests — Vitest does not type-check by default, so a passing test suite doesn't guarantee no type errors (test files currently have some pre-existing `noUncheckedIndexedAccess`-driven errors; check before assuming a clean baseline).

### Before Committing

1. Run `pnpm run test`, `pnpm run lint`, `pnpm run typecheck`.
2. Check UI in both light and dark mode.
3. Test edge cases: empty data, large datasets, API errors, offline.
4. Test with multiple configured stores if the change touches store selection.

## Security Considerations

- Store credentials (WooCommerce consumer key/secret) are persisted via Zustand `persist` with `createSecureStorage()` (`src/utils/secureStorage.ts`: values are `enc:v1:`-prefixed, encrypted by Go (`internal/secure`, AES key in the OS keychain, read once per launch) through `window.electronAPI.secureStorageAsync`; `initSecureStorage()` decrypts into memory before `App` is imported; an undecryptable value stops the app on a locked screen and is never overwritten, no plaintext fallback, used by `storeConfigStore` and `appSettingsStore`). POS/security PINs are stored as salted PBKDF2-SHA256 (`src/utils/pinHash.ts`: `hashPin`, `verifyPinHash`, `isLegacyHash`). Release hardening checklist: `docs/SECURITY_RELEASE.md`. Never log credentials or commit real ones to fixtures/scratch files (a real key pair leaked into `temp.txt` git history once — always use fake `cs_test`/`ck_test`-style values in tests and scratch files).
- All API communication uses HTTPS; the WooCommerce REST API (not admin passwords) is the auth mechanism.
- Sanitize any HTML rendered from API/user data with DOMPurify (see `VisualEditor.tsx`) — React escapes text content by default but `dangerouslySetInnerHTML` needs it.

## Extension Points

### Adding New WooCommerce Resource Support

1. Add methods to the relevant module in `src/services/woocommerce/` (or a new module, wired into the inheritance chain in `index.ts`).
2. Add types in `src/types/` (new domain file or extend an existing one), re-exported from `src/types/index.ts`.
3. Add a cache slot in `useCache` (`src/stores/cacheStore.ts`) and an expiry entry in `CACHE_EXPIRY` (`src/constants/config.js`).
4. Add an IndexedDB object store in `src/utils/indexedDBCache.ts` if it needs offline persistence.

### Adding New Pages

1. Create the page component in `src/pages/`.
2. Add the route in `src/App.tsx`.
3. Add a navigation link in `src/components/Layout.tsx`.
4. Add a corresponding test in `src/pages/__tests__/`.

### Recent Additions (reference)

- **Routing**: `HashRouter` (not `BrowserRouter`) — packaged builds load from `file://`, where path routing breaks on reload. `DataManager` renders outside the Router, so it navigates via `window.location.hash`.
- **Store logo**: `src/utils/storeLogo.ts` fetches the site icon from public `/wp-json/` (no credentials, https only, cached per store in localStorage for a day); `src/components/StoreLogo.tsx` shows it in the Layout title bar and falls back to the app icon.
- **Batch results**: `src/utils/batchResult.ts` (`batchErrorIds`) reads per-item `error` entries from WooCommerce batch responses — batch call sites report "X of Y failed" instead of treating the HTTP 200 as success.
- **Load errors**: `src/utils/loadErrors.ts` (`isInvalidCredentials`, `loadFailureMessage`, `openSetupAction`) powers the "Open Setup" toast in `DataManager` and `StoreHealthPage`.
- **PIN length**: `appSettingsStore.pinLength` (default 4) is saved with the PIN; the lock screen shows that many dots and submits on the last digit. The app always starts locked when a PIN is enabled.
- **More shared UI classes** (`src/index.css`): `card`, `modal-panel/title/footer`, `tab`, `segmented`, `chip`, `toolbar`, `btn-link`, `btn-success`, `input-sm`, `input-error`.
- **Real WooCommerce tests**: `test/docker/woocommerce/` + `test/integration/` + `pnpm run woo:up` / `test:woo` / `woo:down` (see `docs/TESTING.md`).
- **Current store**: subscribe to `currentStoreId` (not just the stable `getCurrentStore` function), or the component will not re-render on store switch.
- **Buttons/inputs**: use the shared classes in `src/index.css` (`btn` + `btn-primary`/`btn-secondary`/`btn-danger`, `btn-sm`, `btn-icon`, `input`); add only layout utilities on top. One primary button per view, the rest secondary; red only for destructive actions.
- **Modal**: `src/components/Modal.tsx` (`onClose`, `closeOnEscape`, `closeOnBackdrop`, `className`, aria props) is the shared modal shell.
- **Analytics**: `useAnalyticsBase` (`src/hooks/`) holds the shared time-range/currency state for the analytics pages; ranges come from `src/constants/timeRanges.ts` (`TIME_RANGES`) via `components/analytics/TimeRangeSelect.tsx`; `src/utils/chartSetup.ts` registers Chart.js once.
- **Helpers**: `downloadBlob(content, mime, filename)` in `csvExport.ts` is the single download path; `storeCurrencySymbol(store)` in `currency.ts` resolves a store's symbol; `src/utils/lowStock.ts` (`isLowStock`, `detectLowStockCrossings`, `lowStockMessage`) drives low-stock notifications.
- **Reorder report**: `src/utils/reorderReport.ts` builds the low-stock reorder list; `ReorderReportModal` (opened from `InventoryPage`) exports it.
- **Offline POS sales**: `src/utils/posOfflineSale.ts` — when `createOrderIdempotent` fails offline the sale is queued via `useOffline` with a `_storeos_client_id` meta; `OfflineIndicator` replays it (`replayPosSale`, which de-duplicates by client id) and `resolvePendingSale` updates the recent-transactions list (`pos_recent_transactions`, `pos-transactions-changed` event); `decrementCachedStock` keeps cached stock consistent.
- **Scheduled reports**: `useScheduledReports` store + `src/utils/reportSchedule.ts` (`lastSlot`, `nextRun`, `isDue`, `reportPeriod`); `ScheduledReportRunner` (mounted in `App.tsx` once stores exist) generates the file when due; settings UI in `settings/SettingsScheduledReports.tsx`. Files are written by Go (`internal/files`, `internal/app/files.go`); the folder is set only through the native dialog (`reports.chooseDir` on the bridge).
- **CSV safety**: `csvExport.ts` neutralizes spreadsheet formula injection in text cells (numbers keep their sign).
- **Offline queue coverage**: `src/utils/offlineReplay.ts` (`replayOperation`) replays queued ops (incl. `delete_product`, `batch_products`, `batch_orders`, `batch_coupons`); `OfflineIndicator` builds the service from `operation.storeId`. Refunds are intentionally never queued (double-refund risk).
- **Order tools**: partial refunds (`utils/refunds.ts`, `RefundModal`), shipment tracking + note templates (`utils/tracking.ts`, `OrderTrackingSection`, `NoteTemplatesModal`, bulk "mark shipped"), CSV product import (`utils/csvImport.ts`, `ImportModal`), saved views (extended filter presets + `useApplySavedView`, palette entries).
- **Multi-store**: copy products/coupons between stores (`utils/crossStoreCopy.ts`, `CopyToStoreModal`) and store comparison table (`utils/storeComparison.ts`) in `MultiStoreView`.
- **POS receipts**: `utils/receipt.ts` (80mm HTML, escaped) + `utils/printReceipt.ts`; bridge `receipt.print` / `getPrinters` (Go: `internal/printing`); optional ESC/POS drawer kick (CUPS `lp`, untested on hardware).
- **Integrations & backup**: webhooks/payment gateway management (`IntegrationsManager`, `utils/webhookValidation.ts`); scheduled encrypted backup (`utils/autoBackup.ts`, `ScheduledBackupRunner`, `backupScheduleStore`, bridge `backups.*` in `internal/files`). Passphrase is memory-only; without it credentials are omitted.
- **Shared helpers**: `Modal` takes an optional `title`; `getAppLocale()` in `utils/dateTime.ts`; `utils/reportRows.ts` builds report rows for the scheduled runner and POS report.
- **Offline queue (complete)**: categories, attributes/terms, tax rates/classes, reviews, variations and batch order delete also queue via `mutateApi` in `useOfflineMutation`. Creates carry a `_storeos_client_id` (`utils/offlineCreates.ts`) and replay looks for an existing item first (SKU, coupon code, slug/name, or client id) so retries never duplicate.
- **Shared inputs/rules**: `NumberInput` (allows empty while typing, clamps on blur); `isStockAtOrBelow` in `utils/stock.ts` is the single low-stock rule (`<=` threshold); `receiptVatRate` setting; store comparison totals are per currency; copy-to-store recreates category trees (`planCategories`/`applyCategoryPlan`).
- **Bridge**: the page talks to Go through `window.electronAPI` (types in `src/types/electron.d.ts`). The name is left over from the Electron app and kept on purpose for now. `src/platform/wails.ts` builds it over `Call.ByName('github.com/Open-WP-Club/StoreOS/internal/app.App.<Method>')` (Wails names bound methods by Go package path; `TestBindingPrefix` in `internal/app/name_test.go` pins it) when the Wails message handler exists; `e2e/fakeBridge.ts` fakes it; unit tests assign their own.
- **Store proxy**: under Wails, WooCommerce requests go to the same-origin `/__store` path (`src/platform/storeProxy.ts` ↔ `internal/app/proxy.go`), because WordPress rejects the `wails://localhost` origin. The store URL travels in the `X-Store-Target` header; nothing is logged. In a browser (dev, e2e) the app calls the store directly.
- **Security (Go)**: navigation guard (`internal/app/nav*.go`, `internal/app/navguard*.go`, `internal/app/navpolicy.go`: only https links leave, in the system browser), `internal/app/guard.go` (blocks the runtime's `Browser.OpenURL` call, which would open http:/mailto:), WP Admin in the system browser (`OpenWpAdmin`: https, or http on localhost), bound methods validate their arguments. Windows/Linux parts are unverified on hardware (docs/MANUAL_TEST.md).
- **Upgrade from the Electron app**: old values cannot be read (different storage, different key). First-run Setup shows a restore-from-backup block (`SettingsBackup restoreOnly`); export warns about unsynced operations (`unsyncedWork()` in `backup.ts`). See `docs/UPGRADE_FROM_ELECTRON.md`.
- **POS scanner**: `appSettingsStore.scannerEnabled` / `scannerMaxGapMs` (20–200 ms, Settings); `useBarcodeScanner` ignores scans while any `aria-modal` dialog (incl. the PIN lock screen) is open and drops scanner double-sends (`createDuplicateFilter`); one lookup for scans and search-box Enter (`lookupScannedCode` in `usePOSProducts`: cache → API `sku` → `global_unique_id`, exact match), success is announced in `POSCart`'s `role=status` region, not a toast.
- **Customer import / CSV export**: `utils/customerImport.ts` + `CustomerImportModal` (match by lowercase email, empty cells never clear a value, dry run first, creating new customers is an opt-in checkbox, ≤ 2 MB / 5,000 rows). Order and customer CSV columns are in `utils/orderExport.ts`; what changed versus the old export is in `docs/CSV_EXPORT_CHANGES.md`. Orders are export-only on purpose (no order import: stock, emails, no idempotency key).
- **Insights**: `utils/insights.ts` (`computeInsights`, pure, from cached data) → `dashboard/DashboardInsights.tsx`; thresholds in `appSettingsStore.insightThresholds` (`settings/SettingsInsights.tsx`, exported in backups), dismissals (`dismissedInsights`, 7 days) are not backed up. "Abandoned carts" = old `pending` + recent `failed`/`on-hold` orders (WooCommerce core has no cart API); "many refunds" is per order, attributed to all its items.
- **AI access (MCP)**: `internal/mcp` (JSON-RPC over `POST /mcp` on `127.0.0.1` only, bearer token, Host/Origin checks, lockout, tools with a Go field whitelist, `--mcp-stdio` shim with an identity check) + `internal/app/mcp.go` (bound `Mcp*` methods, native dialogs, kill switch File → Stop AI Access). Go holds no store keys: every tool call is relayed to the page as `mcp:call` (fixed op table in `src/platform/mcpRelay.ts`, mounted by `McpRelay.tsx`) and answered with `McpRespond`. Settings and token are in Go only (`<UserConfigDir>/com.storeos.desktop/mcp.json`, token encrypted with `internal/secure` only with start-at-launch): **never** add MCP fields to `appSettingsStore` or `backup.ts` (a Go test enforces it). Every widening, token reveal and write is a native Go dialog; the page cannot open native dialogs (`internal/app/guard.go`). UI: `settings/SettingsMcp.tsx` (`#/settings#mcp`), `McpIndicator.tsx`. Docs and threat model: `docs/MCP.md`.
- **Packaging**: `scripts/package.sh` + `build/<os>/` (dmg, NSIS, nfpm deb, AppImage), `.github/workflows/wails-build.yml`; signing/notarization not configured (`docs/WAILS_RELEASE.md`).

## Resources & Documentation

- [WooCommerce REST API Docs](https://woocommerce.github.io/woocommerce-rest-api-docs/)
- [Wails v3 Documentation](https://v3.wails.io/)
- [React Documentation](https://react.dev/)
- [Zustand Documentation](https://docs.pmnd.rs/zustand/getting-started/introduction)
- [Vitest Documentation](https://vitest.dev/)
- [Tailwind CSS Documentation](https://tailwindcss.com/docs)

## Quick Reference Commands

```bash
pnpm run dev              # Vite + the Go app (hot-reload of the page)
pnpm run build             # vite build → dist/
pnpm run wails:build       # macOS .app
pnpm run test:e2e          # Chromium e2e with the fake bridge
go vet ./... && go test -race ./...
pnpm run test               # Run full Vitest suite
pnpm run test:coverage      # Run with coverage report
pnpm run lint / lint:fix
pnpm run format / format:check
pnpm run typecheck / typecheck:watch
```

## Key Files to Know

- **`src/stores/index.ts`** — barrel export + convenience hooks; start here to see all state
- **`src/stores/cacheStore.ts`** — cache freshness/expiry logic per resource
- **`src/services/woocommerce/index.ts`** — entry point into the split service layer
- **`src/components/DataManager.tsx`** — global headless data-fetch manager (mounted once in `App.tsx`)
- **`src/components/Layout.tsx`** — main layout, navigation, per-route ErrorBoundary
- **`src/constants/config.js`** — all magic numbers (cache TTLs, thresholds, delays)
- **`main.go`** → **`internal/app/app.go`** / **`src/platform/wails.ts`** — Go entry (embeds dist/) → `app.Run`, bound `App` service / the bridge the page sees
- **`config/vite.config.ts`** — the Vite config: path aliases, CSP, chunk splitting

## AI Assistant Guidelines

1. Check whether an existing individual store hook or `WooCommerceService` method already covers what you're about to write before adding new state or API logic.
2. Use Zustand selectors (`useCache(state => ...)`), not the whole store, to avoid unnecessary re-renders.
3. Follow the existing caching strategy (`CACHE_EXPIRY` constants) — don't hardcode new TTLs inline.
4. Remember `noUncheckedIndexedAccess` — index access needs guards.
5. Run `pnpm run test`, `lint`, and `typecheck` before considering a change done.
6. Check both light and dark mode for UI changes.
7. This repo commits directly to `master` by default — don't assume a branch/PR workflow unless told to use one for the session.
8. Never put real API credentials in test fixtures, scratch files, or commits — use obviously-fake values.
9. Consider performance — this is a data-heavy application (order/product lists can be 1000+ items).

---

This documentation is maintained by AI assistants working on the StoreOS - Built for WooCommerce project. Keep it updated as the codebase evolves — press `#` mid-session to have Claude fold a learning in directly.
