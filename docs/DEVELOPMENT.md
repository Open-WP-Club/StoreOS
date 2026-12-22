# Development

## Prerequisites

- [Node.js](https://nodejs.org/) 24 (matches CI)
- [pnpm](https://pnpm.io/) (see `packageManager` in `package.json`)
- [Go](https://go.dev/) (version in `go.mod`) and a C toolchain: Xcode command line tools on macOS, WebView2 on Windows, GTK 4 + WebKitGTK 6 (or GTK 3 with `-tags gtk3`) on Linux

## Setup and scripts

```bash
git clone https://github.com/Open-WP-Club/StoreOS.git && cd StoreOS
pnpm install
pnpm run dev            # Vite dev server on :5173 + the Go app loading it (macOS: scripts/wails.sh)
pnpm run build          # vite build -> dist/ (what Go embeds)
pnpm run wails:build    # macOS .app in bin/
pnpm run wails:package  # release packaging per OS, see WAILS_RELEASE.md
```

The page hot-reloads in `pnpm run dev`; Go changes need a restart. `go` commands need `dist/` to exist (run `pnpm run build` once).
Without Go, `pnpm exec vite -c config/vite.config.ts` serves the web app in a browser (no native features: files, printing, keychain are missing).

Quality checks (run before committing):

```bash
pnpm run test && pnpm run lint && pnpm run typecheck
pnpm run format:check
go vet ./... && go test -race ./...
```

**Checks run locally, not on every push.** Pull-request CI runs only the web checks (lint, format, unit tests, web build, Chromium e2e). The per-OS Wails jobs (macOS, Windows, Linux: `go test` and packaging) run at release time and on demand (Actions > "Wails (manual)"). Before pushing run `sh scripts/check.sh` (add `--quick` to skip e2e and the `.app` build): it runs everything this machine can, prints timings and a `Local-checks:` line (also saved to `.git/LOCAL_CHECKS`) to paste at the end of the commit message, so the history shows what was verified and how long it took. Windows and Linux can only be vetted by cross-compiling on a Mac; their real test run is the manual/release workflow.

Other scripts: `test:watch`, `test:coverage`, `test:e2e` (Playwright, first run `pnpm exec playwright install chromium`), `woo:up` / `test:woo` / `woo:down` (real WooCommerce in Docker), `lint:fix`, `format`, `typecheck:watch`, `preview`.
Testing details: [TESTING.md](TESTING.md); manual checklist: [MANUAL_TEST.md](MANUAL_TEST.md).

## Technology stack

- **Wails v3** (Go): window, menu, native dialogs, keychain, printing, fiscal device, updater, store proxy, MCP server
- **React** (with React Compiler) + **TypeScript**: UI
- **Vite**: build and dev server (`config/vite.config.ts`; `dist/` is embedded in the Go binary)
- **Tailwind CSS**, **Zustand**, **React Router** (HashRouter), **WooCommerce REST API**
- **Vitest** / **Playwright** (Chromium, fake bridge) / **go test**: unit, e2e and Go tests

## Project structure

```
StoreOS/
├── main.go             # embeds dist/ + package.json, calls app.Run (go:embed cannot reach outside its directory)
├── internal/app/       # Go app: bound `App` service (the page calls it), window, menu, store proxy (/__store),
│                       # runtime-call guard, navigation guard (only https links leave the app), updater, MCP wiring
├── internal/           # secure (OS keychain), files (reports/backups), printing (80 mm receipts, labels),
│                       # fiscal (Datecs FP over serial), mcp (AI access), winwv2 (WebView2 glue)
├── src/
│   ├── platform/       # wails.ts: installs window.electronAPI over Go calls; storeProxy.ts; mcpRelay.ts
│   ├── components/ pages/ services/woocommerce/ stores/ hooks/ utils/ types/ constants/ contexts/
│   └── App.tsx, main.tsx, index.css
├── e2e/                # Playwright: web build in Chromium + fakeBridge.ts + mockWoo.ts
├── test/               # mocks/ (Vitest aliases), integration/ + docker/woocommerce/ (real WooCommerce in Docker)
├── config/             # vite.config.ts, vitest.config.ts, vitest.setup.ts, vitest.woo.config.ts
├── assets/             # app icons
├── build/              # per-OS packaging inputs (Info.plist, NSIS, nfpm, AppImage)
├── scripts/            # wails.sh (dev/build, macOS), package.sh (release packaging)
├── docs/               # see the documentation index in README.md
└── main.go, eslint.config.js, .prettierrc, tsconfig.json, index.html, go.mod, package.json
```

The page talks to Go through `window.electronAPI`. The name is left over from the Electron app and kept for now; the object is built in `src/platform/wails.ts` (and faked in `e2e/fakeBridge.ts`).

Design and decisions: [ARCHITECTURE.md](ARCHITECTURE.md). Conventions for AI assistants and contributors: [CLAUDE.md](../CLAUDE.md).

## Contributing

Pull requests are welcome. Run the quality checks above first; use fake `ck_test`/`cs_test` style values in fixtures, never real keys.
