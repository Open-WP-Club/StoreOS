# Architecture and decisions

What a maintainer needs to know about the desktop shell: how the Wails (Go) side and the React page fit together,
why things are the way they are, and what has never been verified. It replaces the migration plan and spike notes
that drove the Electron → Wails move (December 2026). Day-to-day conventions are in `CLAUDE.md`.

## Shape

- **Go app** (`internal/app` + the other `internal/` packages; the root `main.go` only embeds and calls `app.Run`): Wails v3.1 window, menu, notifications, keychain,
  files, printing, fiscal device, updater, store proxy, navigation guard and the MCP server. `main.go` embeds the
  Vite build and `package.json` (`go:embed all:dist`), so every `go` command needs `dist/` (`pnpm run build` once).
- **Page**: the unchanged React/TypeScript app, served by Wails from `dist/` (origin `wails://localhost` on macOS and
  Linux, `http://wails.localhost` on Windows per the Wails source; not tested there).
- The bound Go service is `App`: every exported method is callable from the page as
  `github.com/Open-WP-Club/StoreOS/internal/app.App.<Method>` (Wails uses the Go package path; `TestBindingPrefix` pins it), so every
  exported method validates its arguments as untrusted input.

## The bridge (`window.electronAPI`)

The page talks to Go only through `window.electronAPI` (types: `src/types/electron.d.ts`). The name is left over
from the Electron app **on purpose**: pages and components did not have to change in the migration. Renaming it is a
mechanical refactor for later, not a bug.

- `src/platform/wails.ts` builds the object over `Call.ByName('<package path>.App.<Method>')` when the Wails message handler
  exists; `main.tsx` installs it before the app loads. Outside Wails (browser, `vite preview`) it stays undefined and
  the UI hides the native features.
- Optional parts (`mcp?`, `secureStorage?`) are optional in the type; the UI checks for their presence.
- `e2e/fakeBridge.ts` fakes it for Playwright (Chromium against `vite preview`), because Playwright cannot drive
  WKWebView/WebView2. The packaged app is checked by hand (`docs/MANUAL_TEST.md`).
- `internal/app/guard.go` is asset-server middleware that blocks two Wails runtime objects from the page: **Browser**
  (`Browser.OpenURL` would open `http:`, `mailto:` and custom schemes; external links go through `allowedExternal`
  in `internal/app/links.go`, https only) and **Dialog** (the page shows no native dialogs, so it cannot fake an MCP
  confirmation). It mirrors Wails' request parsing (`pkg/application/transport_http.go`): re-check it on every Wails
  upgrade.

## Store proxy (`/__store`) and why

Under Wails every WooCommerce request goes to the same-origin path `/__store` (`src/platform/storeProxy.ts` ↔
`internal/app/proxy.go`), and Go forwards it.

Reason (measured in a packaged app, December 2026): WordPress's `rest_send_cors_headers` runs the request `Origin`
through `sanitize_url()`; `wails` is not in `wp_allowed_protocols()`, so `esc_url()` returns an empty string and the
response carries an empty `Access-Control-Allow-Origin`. Every cross-origin request from `wails://localhost` (Basic
auth with preflight, keys in the query, PUT JSON) failed with `TypeError: Load failed`; the same request from Go
`net/http` worked. This hits every standard WordPress store on macOS and Linux. Windows' `http://wails.localhost`
would likely pass, but one path through Go for all OSes is simpler.

Details: the store URL (which carries the keys in the query for https, per `@woocommerce/woocommerce-rest-api`'s
`queryStringAuth`) travels in the `X-Store-Target` header, never in an app URL; only `https:` and `http://localhost`
/ `127.0.0.1` targets; a redirect to another host drops `Authorization`; pagination headers (`x-wp-total`,
`x-wp-totalpages`) pass through; nothing is logged and upstream errors are not echoed. `storeLogo.ts` (`/wp-json/`)
goes through it too. In a browser (dev, e2e) the page calls the store directly.

## Navigation guard (per OS)

Only the app's own origin (and `about:blank`) may load in a window; `https` links open in the system browser; every
other scheme is dropped. If the guard cannot be installed, the app stops (it never starts unprotected).

- **macOS** (`internal/app/nav_darwin.go` + Objective-C): Wails v3.1 has no navigation hook, so the guard hooks WKWebView's
  navigation delegate for the window class; the hidden print web view is excluded by window id and never reaches the
  runtime.
- **Windows** (`internal/app/nav_windows.go`, `internal/winwv2`): WebView2 `NavigationStarting` + `NewWindowRequested`. It reaches
  Wails' private fields by reflection; after a Wails upgrade a startup error "Wails layout changed" means it needs
  updating.
- **Linux** (`internal/app/nav_linux.go` + `.c`, GTK4 default, `-tags gtk3` for GTK3): WebKitGTK `decide-policy`.
- Policy in one place: `internal/app/navpolicy.go` (`navAllowed`, `navDecide`), unit-tested.
- WP Admin opens in the system browser (`OpenWpAdmin`: https, or http on localhost), not in an app window: no Go
  bindings are exposed to foreign pages.

## Secure storage

- `internal/secure`: AES-256-GCM under a random 32-byte key kept in the OS keychain (macOS native Keychain;
  `go-keyring` elsewhere). The keychain is asked once per launch and only success is cached. **No weaker fallback**:
  without a working keychain encryption fails.
- Page side (`src/utils/secureStorage.ts`): values are `enc:v1:`-prefixed. `initSecureStorage()` decrypts all of
  them into memory before `App` is imported; `setItem` updates memory at once and writes encrypted, in order per key
  (two quick saves: the last one wins on disk). An undecryptable value stops the app on a locked screen and is never
  overwritten.
- Tests never touch the real keychain: `keyring.MockInit()` does not cover the macOS native path, so the MCP tests
  inject fake encrypt/decrypt.
- **Upgrade from Electron**: old values cannot be read (different storage, different key). Users export a backup
  with a passphrase in the old app and restore it in the new one; export warns about unsynced offline work
  (`docs/UPGRADE_FROM_ELECTRON.md`).

## Files, printing, fiscal

- `internal/files` (`internal/app/files.go`): scheduled reports and automatic backups. The page supplies only a strictly
  validated file name; the folder is chosen only in a native dialog and remembered in Go. Atomic writes
  (`WriteAtomic`), backups `0600`, a failed write never deletes an older backup. CSV/PDF downloads and manual backups
  go through a native "Save as" (`saveFile`), because Blob downloads do not work in WKWebView.
- `internal/printing` (`internal/app/printing.go`): receipts and labels are HTML from the page, rendered by a hidden, script-less
  native web view per OS and printed to a named printer without a dialog: macOS `WKWebView` + `NSPrintOperation`
  (`runOperationModalForWindow:`, verified to PDF only, no real printer), Windows own WebView2 +
  `ICoreWebView2_16.Print`, Linux `WebKitWebView` + `webkit_print_operation_print`. Paper size comes from the HTML's
  `@page`, not a hard-coded 80 mm. Printer list: `lpstat -e` (macOS/Linux), PowerShell `Get-Printer` (Windows). Cash
  drawer kick `1B 70 00 19 FA` after a successful print to a named printer only (`lp -o raw`; Windows winspool RAW via
  `winrawprint.ps1`, printer and bytes via env).
- `internal/fiscal` (`internal/app/fiscal.go`): Datecs FP protocol and serial driver (`go.bug.st/serial`), a byte-for-byte port of
  the Electron implementation and its tests; one operation at a time, NAK retries, a failed close reports
  `ambiguous: true`.

## Updater

`internal/app/updater.go` uses Wails' GitHub Releases provider (`Open-WP-Club/StoreOS`). Nothing downloads without a click.
Disabled in non-production builds and with `STOREOS_DISABLE_UPDATER=1`. Each release publishes `SHA256SUMS`; an asset
without a matching line is refused. **There is no signature key yet** (`Config.PublicKey` unset): the checksum comes
from the same release, so this is integrity, not authenticity. Closing that needs an Ed25519 key in CI and `.sig`
assets (`docs/WAILS_RELEASE.md`). The updater swaps the running executable, so AppImage/deb installs reinstall
instead.

## CI and packaging

- `.github/workflows/ci.yml`: lint, format check, Vitest, `vite build`, Playwright e2e (Chromium), and the reusable
  `wails-build.yml` (Go vet/test + packages per OS). `release.yml` on a version tag builds and attaches the assets,
  then `SHA256SUMS` last.
- `scripts/wails.sh` (dev and macOS `.app`), `scripts/package.sh` + `build/<os>/` (dmg/zip, NSIS per-user,
  AppImage, deb) → `release-wails/`. Asset naming and signing status: `docs/WAILS_RELEASE.md`.
- macOS builds are ad-hoc signed, Windows is unsigned; release binaries use the `production` tag (no DevTools).
- Linux Go code needs cgo for Wails; `GOOS=linux go vet -tags purego ./...` works for a quick cross check on macOS.

## Known unverified areas

- **Windows and Linux at runtime**: navigation guard, printing, cash drawer, dialogs, `--mcp-stdio` under
  `-H windowsgui`. Only cross-compiled / built in CI (`docs/MANUAL_TEST.md`).
- **Printing on real hardware** (any OS): named printer, thermal paper margins, long receipts, label sizes.
- **Fiscal device**: only fake-port tests.
- **IndexedDB retention**: 5,000 records survived a restart in a packaged app, but `navigator.storage.persisted()` is
  `false`, so WebKit does not promise to keep the data long term.
- **MCP native parts**: native dialogs (incl. the Windows MessageBox fallback mapping and macOS Escape), error text
  pass-through from Go to the page, the real Claude Desktop/Code run.

## Decisions that matter

- Electron was replaced by Wails; the UI stayed; `window.electronAPI` kept its shape and name.
- e2e moved from Playwright-on-Electron to Chromium + fake bridge; native behaviour is a manual checklist.
- WP Admin in the system browser, not an isolated app window.
- Old Electron-encrypted data is not migrated; backup + passphrase is the path.
- Folder paths only ever come from native dialogs; the page passes file names only.
- Validation regexes and limits for files, notifications, notes and fiscal data were ported literally from the JS.

## MCP design (see `docs/MCP.md` for use and the threat model)

- **Relay, no keys in Go.** Store keys stay only in the page, as before. Each tool call goes Go → page (`mcp:call`
  event: an op from a fixed enum of 11 + validated args, random 32-hex id) → `WooCommerceService` → `McpRespond` → Go.
  The page uses a `switch` on the op (no dynamic method names), re-validates the args, and never queues. Go accepts
  one answer per id, ≤ 2 MiB, decodes it into whitelisted Go structs (unknown fields vanish) and refuses anything that
  looks like a WooCommerce key (`(ck|cs)_[0-9a-f]{40}`). Consequence, by design: MCP works only while the window is
  open and unlocked; a lock or window close stops it.
- **Raw data to Go, whitelist only in Go**: one field table (`internal/mcp/shape.go`), one place to test. Exception:
  `stores` is projected to `{id, name}` already in TS, because the store object holds the keys.
- **Config in Go**: `<UserConfigDir>/com.storeos.desktop/mcp.json` (`0600`, atomic writes, fails closed: a failed save
  removes the file = off). Not in `appSettingsStore`, so backups, restores and upgrades never carry it. Token: 32 bytes
  from `crypto/rand`; memory only, or encrypted with `internal/secure` with start-at-launch, bound to a digest of the
  settings.
- **Confirmation model**: off by default; enabling and every widening (store, personal data, writes, start at launch,
  new fixed port), every token reveal and every write is a native Go dialog (Cancel default, timeout = refusal, late
  click ignored, one dialog at a time, 10 s cooldown after a refusal). Narrowing applies at once. Writes re-read the
  state after approval and write once; 3 refusals suspend writes until the next explicit enable.
- **Transport**: Streamable HTTP, `POST /mcp` only, JSON responses (no SSE, no sessions), versions 2025-11-25 /
  2025-06-18 / 2025-03-26, no JSON-RPC batches; bind `127.0.0.1` (constant); random port by default, fixed
  1024–65535 optional and weaker. No Unix socket (Claude clients speak stdio or HTTP, no Windows support, no gain over
  token + loopback + Host/Origin). Browser requests refused by presence of `Origin`/`Sec-Fetch-*`, no allow-list.
- **stdio shim** (`--mcp-stdio`, `internal/mcp/stdio.go`): Claude Desktop runs only stdio commands; the alternative
  (`npx mcp-remote`) is a third-party package holding the token. The shim runs before Wails (no window), accepts only
  `http://127.0.0.1:<port>/mcp`, and checks the server's identity (HMAC proof bound to port and nonce) before sending
  the token on the same connection. A proof relay attack was judged impractical (port- and connection-bound);
  direct-HTTP clients skip the check, so docs recommend the shim.
- **Brute force**: 5 wrong tokens in 60 s → 429 for 60 s (global, not per client: a local DoS of MCP only); 20 → stop,
  token revoked, fixed port reset to random, notification.
- **Other features in the same release** (no Go side): POS scanner settings and shared lookup, customer CSV import
  (orders are export-only: creating orders in a live store moves stock, sends emails and has no idempotency key),
  dashboard insights from cached data. See `CLAUDE.md` → Recent Additions.
