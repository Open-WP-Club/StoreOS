# Release hardening checklist

The app is a Wails (Go) binary with the web build embedded; there is no Node or Electron runtime to harden.

## What the code enforces (tests: `go test ./...`)

- Navigation guard (`internal/app/nav*.go`, `internal/app/navguard*.go`, `internal/app/navpolicy.go`): the main window stays on the app; only `https` links
  open, in the system browser (`internal/app/links.go`); WP Admin opens in the system browser (`internal/app/notify.go`: https, or http on localhost; the app's guard blocks remote pages in the app window).
- `internal/app/guard.go` blocks the Wails runtime's `Browser.OpenURL` call from the page (it would open http:, mailto: and custom schemes).
- Production CSP in the `index.html` meta (`config/vite.config.ts`; `TestBuiltPageHasCSP` fails on a build without it): no inline/eval scripts, `frame-src 'none'`, `object-src 'none'`.
- Secrets: `internal/secure` encrypts with AES-256-GCM under a random key in the OS keychain; no plaintext fallback.
  The renderer decrypts once at start (`initSecureStorage`); an undecryptable value keeps the app on a locked screen.
- Store requests go through `internal/app/proxy.go` (`/__store`): the target travels in a header, nothing is logged.
- AI access (MCP, `docs/MCP.md`): off in a fresh install and after any backup restore or upgrade (settings and token live
  only in Go's `mcp.json`, never in backups; a Go test checks `backup.ts`/`appSettingsStore.ts` never mention it). It binds
  `127.0.0.1` only, refuses browser requests (Host/Origin/Sec-Fetch), needs a bearer token, and every widening of access,
  token reveal and write is a native dialog the page cannot open (`internal/app/guard.go` blocks the runtime's Dialog calls).
  Release check: a clean install shows AI access off; File > Stop AI Access (MCP) works; `docs/MANUAL_TEST.md` MCP rows.
- Release binaries are built with the `production` tag only (no DevTools); `WAILS_DEVTOOLS=1` is for local debugging.

## Code signing / notarization (NOT configured - needs your credentials)

See `docs/WAILS_RELEASE.md` ("Not done"): macOS Developer ID + notarization, Windows Authenticode / Azure Trusted Signing,
and an Ed25519 key for update signatures. Without them macOS builds are ad-hoc signed, Windows shows SmartScreen,
and updates are only checked against the `SHA256SUMS` of the same release (integrity, not authenticity).

## Verify manually (see docs/MANUAL_TEST.md)

- Navigation guard and Windows/Linux parts: nobody has run them on those systems.
- Packaged app starts with the production CSP (a `WAILS_DEVTOOLS=1` build shows no CSP violation in the console).
- A fresh install starts empty; users coming from the Electron version restore a backup (`docs/UPGRADE_FROM_ELECTRON.md`).
  Old Electron-encrypted values are never read: different storage and a different key.
