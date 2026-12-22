# TODO

Open work for whoever picks the project up next. Items marked **OWNER** need a decision or an account
(keys, certificates) that code cannot supply. Everything under "Verify on real systems" has only been
covered by unit tests, fakes or CI builds; nothing below has been run against real hardware or a real
WooCommerce server unless it says so. Manual checklist: `docs/MANUAL_TEST.md`.

## Before the first Wails release

- [ ] **OWNER** Old Electron installs only auto-update through `electron-updater` (`latest*.yml`), which Wails
      releases do not publish. Decide whether to ship a final Electron 1.2.x (built from the last pre-migration
      commit, `42c9e33`) that tells users to export a backup and install the new app. See
      `docs/UPGRADE_FROM_ELECTRON.md` (OWNER DECISION block). That release should also store `pinLength` in backups.
- [ ] **OWNER** Updater signing: generate an Ed25519 key and set `Config.PublicKey`. Today the updater only checks the
      SHA-256 from the release's `SHA256SUMS`. Do this before the first public release (old builds cannot verify
      signatures later).
- [ ] **OWNER** macOS: Apple Developer ID signing and notarization (`docs/SECURITY_RELEASE.md`). Without it Gatekeeper
      blocks downloads. Also check that the Wails `.app` is at least ad-hoc signed and starts on Apple Silicon.
- [ ] **OWNER** Windows code signing (SmartScreen "Unknown publisher").
- [ ] **OWNER** Version number of the first Wails release (`package.json` is still 1.2.0, the last Electron version).
- [ ] The release workflow creates a draft release, uploads assets and publishes it in `publish-release`. The
      `gh release upload/edit` calls on a draft by tag have never run; test with a throwaway pre-release tag.
- [ ] pnpm 13 will stop reading `peerDependencyRules` in `pnpm-workspace.yaml`; move them to `overrides` with `:peer`.

## Verify on real systems (manual, `docs/MANUAL_TEST.md`)

- [ ] macOS Keychain prompts, notifications, native dialogs, the title bar, light/dark UI of every new screen.
- [ ] Printing: receipts, labels (alignment on a real label printer), cash drawer pulse, logo. Windows and Linux
      printing code is written but never run on hardware.
- [ ] Fiscal device (`internal/fiscal`, `src/utils/fiscal`): Datecs protocol written from documentation, only tested
      with a fake port. VAT letter defaults are assumptions, "other" payments are not fiscalised (legal question),
      not a certified integration.
- [ ] Windows: NSIS installer, updater swap, drawer via PowerShell (`internal/printing/winrawprint.ps1`), the
      navigation guard (it reflects on Wails private fields: re-check on every Wails upgrade).
- [ ] Linux: AppImage/deb start, WebKitGTK navigation guard, printing. AppImage/deb cannot self-update.
- [ ] A real WooCommerce server (Docker is not available on the dev machine; `test/docker/woocommerce`,
      `pnpm run test:woo` have never run): barcode lookup by SKU and `global_unique_id`, customer CSV import
      (batch result mapping is by index, `/customers` role filter), refunds/profit endpoints, POS prices without VAT.
- [ ] Updater end to end (download, SHA-256 check, swap, restart) and linuxdeploy honouring `LDAI_RUNTIME_FILE`.
- [ ] The WebView2 bootstrapper download is not hash-pinned.

## MCP server (`docs/MCP.md`)

The in-app MCP server is opt-in, loopback-only, read-only by default, and every write needs a native confirmation.
The adversarial review found no way around the gates; the follow-ups below are hardening and unverified platform behaviour.

- [ ] Confirm that every item of the adversarial review fix wave landed (`task-17-review` findings): Windows dialog
      default, one dialog at a time and stale dialogs, store allow-list bound to store id + URL, keep-alive
      limits, tombstone on failed disable, idle-timeout widening, `localhost` host.
- [ ] Native dialogs on Windows (fallback button mapping), Linux, and macOS (Escape = refusal by timeout; the main
      thread is blocked while a dialog is open, so store reads can time out and fail closed).
- [ ] `--mcp-stdio` from Claude Desktop on macOS/Windows (also under `-H windowsgui`).
- [ ] How Wails v3 passes Go errors to the page: the UI maps messages by matching Go's English `errMcp*` strings.
      Replace with error codes if they do not arrive intact.
- [ ] A write that the relay gives up on (19 s) is not cancelled and may still reach the store.
- [ ] The copied token stays on the clipboard after the UI hides it; consider clearing it.
- [ ] The Claude Code snippet uses POSIX quoting (not valid in Windows `cmd.exe`); direct HTTP clients skip the
      server identity check and any same-user local process can read the token from the client config.
- [ ] Unlocking with "start at launch" restarts MCP but does not lift a write suspension (only a new explicit
      enable does). Decide whether that is the intended rule.
- [ ] The renderer is the lock authority; a compromised renderer could call `McpAutoStart` while the PIN screen is up
      (only works with start-at-launch already approved and a saved token).
- [ ] No real-relay e2e: the Playwright fake bridge has no MCP; `e2e/mcp.e2e.ts` fakes it inside the test file.

## Features added on this branch: known gaps

- [ ] Customer CSV import creates real customers; "create new" is off by default. Untested against a real store.
- [ ] Order import is intentionally not implemented (creating orders in a live store changes stock, sends e-mails,
      has no idempotency key). If needed: create as `pending`, `set_paid: false`, client-id meta.
- [ ] CSV export: internal `;`/tab/newline formula triggers are not neutralised (it corrupts real text). Mitigation:
      cells with `;` or tab are quoted, composite cells are built safely. Residual risk: semicolon-locale Excel
      opening a comma CSV. Option: first line `sep=,` (and make the importer skip it) or a locale delimiter.
- [ ] The orders CSV now has an ISO date and raw total and a different column order (`docs/CSV_EXPORT_CHANGES.md`).
- [ ] Insights: a brand-new store always shows "not enough history" on the stagnant card until dismissed; dismissals
      are not part of backups; "high refunds" is an approximation.
- [ ] POS scanner: a variable product found by scan opens the picker without a screen-reader announcement; not
      tested with a real HID scanner (USB or Bluetooth).
- [ ] The unused locale key `orders.of` can be removed.

## Known issues and tech debt

- [ ] A success toast can appear before a save-failure toast on file saves.
- [ ] `esbuild.drop` is probably ignored, so `console.log` calls can remain in `dist`.
- [ ] Redirect/loopback checks in `internal/app/proxy.go` do not cover odd loopback spellings; an unparseable `Location` is
      reported as `network`.
- [ ] Fiscal serial `Write` has no timeout of its own; the print dialog holds a lock while open; receipts shorter
      than 81 mm are unverified; the CSP blocks `data:` images.
- [ ] `format:check` does not cover `docs/`, and `docs/MANUAL_TEST.md` is not Prettier-formatted.
- [ ] i18n: mixed Bulgarian/English on several screens (e.g. Shipments, Customer Analytics).
- [ ] `pnpm audit`: findings are in build/lint tooling only; re-run it. Drop `fixupPluginRules` for ESLint 10 and the
      double TypeScript 6/7 setup once the plugins support them.
- [ ] Profit report: refunds and tax settings never checked against a real server; offline orders use a
      proportional refund estimate; margin uses the store address tax rate (no postcode/city rules); variations use
      the parent's cost.
- [ ] POS and VAT: prices without VAT (`addOnTaxRates`) untested on a real server, no fiscal receipt for them, the
      offline total check ignores added VAT, wrongly totalled existing orders are not corrected.
- [ ] Offline conflicts: batch create is protected against duplicates by SKU/code, not by conflict; POS tax-inclusive
      settings refresh only when POS is opened.
- [ ] Design not reviewed by eye: import/copy/label/webhook/bulk-edit/backup modals, ConfirmDialog, POS
      variant picker/numpad/refund, offline panel, PIN screen, charts in dark mode, the load-error state.
- [ ] Flaky tests: rare one-off failures under load (probably timeouts), not reproduced; save the full output when it
      happens again.
- [ ] The CI `Test` job runs `internal/mcp` on three OSes; if `TestStopsAfterTwentyFailures`-style ordering flakes
      return, check the status-publishing order in `internal/mcp/server.go` first.

- [ ] `tsconfig.json` no longer type-checks `config/`, `e2e/` and `scripts/` (about 12 existing errors appear when
      they are included: Vite/Vitest plugin option types for `babel`/`esbuild`, a missing return in
      `config/vite.config.ts`, undefined checks in `e2e/offlineSync.e2e.ts`, `window.electronAPI` not declared in
      a second project, a type mismatch in `scripts/perf-bench.ts`). Add a second tsconfig project and fix them.
- [ ] Insights: focus is lost when the last card is dismissed (the section unmounts); focus move after dismiss
      has no test; the stagnant check still uses the local `date_created` in `reorderReport.ts`.

## Housekeeping

- [ ] Delete the local `.superpowers/` scratch folder when nothing in it is needed (it is git-ignored).
- [ ] Remove merged branches (`wails`, `mcp-insights`) on the remote after the PRs are closed.
