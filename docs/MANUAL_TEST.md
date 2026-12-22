# Manual Test Checklist

Features that unit tests cannot fully prove (OS dialogs, printers, real WooCommerce behaviour). Use a
**staging** WooCommerce store (never production) and a packaged build (`pnpm run wails:build`).
Automated coverage of a few of these flows lives in `e2e/` (offline POS sale, offline product
placeholder, refund, CSV import, cross-store copy) against a mock server; real stores still need this list.

"Go offline" = turn off Wi-Fi (or block the store host). "Online" = restore it and wait about 5 s.

## 1. POS offline sales + sync

1. POS: add 2 products, pay by card, go offline, click the finish button.
   Expect: warning toast "saved, will sync"; cart cleared; recent transactions shows the sale as pending; cached stock decreased.
2. Make a second offline sale. Reload the app while still offline.
   Expect: both sales are still pending (offline indicator shows 2 pending).
3. Go online.
   Expect: indicator syncs; each sale becomes exactly one order in WP admin (completed, with `_storeos_client_id` meta); pending flags clear; stock matches on the store.
4. Retry sync twice (indicator "sync") after success.
   Expect: no duplicate orders.
5. Offline, queue a sale, then discard it from the indicator panel.
   Expect: it disappears from recent transactions and never reaches the store.
6. Known issue to verify: while offline the fixed offline badge may cover the "finish" button; confirm it is still clickable.

## 2. Scheduled reports and auto-backup

1. Settings > Scheduled reports: choose a folder (native dialog), set frequency/time a few minutes ahead, enable.
   Expect: the chosen path is shown; at the scheduled time a file (CSV/PDF per setting) appears in the folder; `lastRun` updates; no duplicate on restart in the same slot.
2. Settings > Backup: enable scheduled backup, set a passphrase, choose a folder, run now.
   Expect: an encrypted backup file is written; restoring it with the right passphrase works, a wrong one fails with an error.
3. Restart the app.
   Expect: the passphrase is gone (memory only); the next backup omits credentials and says so.

## 3. Receipt print (80 mm), logo, cash drawer

1. Settings > Printer: pick the thermal printer, enable auto-print and (optional) cash drawer, set the VAT rate.
2. Finish a cash POS sale.
   Expect: an 80 mm receipt prints with store name, items, discount, total, payment, tendered/change, VAT line, order id; special characters in product names are escaped; store logo prints (or is skipped without error when missing).
3. Drawer enabled + cash sale: drawer opens (ESC/POS via CUPS `lp`, untested on hardware). Card sale: drawer stays shut.
4. Printer off or unplugged.
   Expect: warning toast; the sale itself still completes.

## 4. Refund

1. Order detail > Refund. Refund 1 of 2 units of a line with a reason, restock on.
   Expect: dialog total matches; "Refund created" toast; order shows the refund; WP admin has the refund and stock +1.
2. Refund the remaining amount.
   Expect: Refund button disappears (fully refunded). Over-refunding is blocked by the dialog.
3. Go offline and open Refund.
   Expect: it fails with an error and is never queued.

## 5. CSV import

1. Products > Export > Import CSV with a file mixing existing SKUs, new SKUs, an invalid row, and a row starting with `=`.
2. Map columns, click Preview (dry run).
   Expect: counts create/update/unchanged/invalid correct, changes listed, nothing sent to the store yet.
3. Import.
   Expect: progress bar; "Imported N products"; list refreshes; per-item batch errors are reported as "X of N failed".
4. Offline: import rows with SKUs (queued, replays on reconnect); rows without SKU are refused.

## 6. Tracking + note templates

1. Order detail: add carrier + tracking number.
   Expect: saved on the order, link opens the carrier page; customer note/order note created.
2. Notes > Templates: create, edit, apply a template to an order.
3. Orders: select several processing orders > "Mark shipped".
   Expect: status changes, tracking applied, partial failures reported.

## 7. Cross-store copy (category hierarchy)

Need two configured stores; the target lacks the categories.

1. Source store: category Parent > Child, product in Child (also try a variable product and a coupon).
2. Products: select it > Copy to store > choose target > Preview.
   Expect: "N will be created", new categories listed indented (Parent, then Child), warnings for attributes/variations.
3. Copy.
   Expect: target has Parent and Child with correct parent link; the product is in Child; images/prices intact.
4. Copy again with "Skip" then "Update" on SKU collision.
   Expect: skipped vs updated, no duplicates. Repeat for coupons (category restrictions remapped by slug).

## 8. Webhooks and payment gateways

1. Integrations: create a webhook (topic, https URL, secret); invalid URL/topic is rejected.
2. Edit status (pause/active); delete it. Expect: WP admin matches.
3. Gateways list: enable/disable one; expect the change in WP admin.

## 9. Offline queue and placeholders

For each: go offline, perform the action, check the placeholder, go online, check the result and that nothing is duplicated.

| Item                  | Offline action              | Expect while offline            | Expect after sync                |
| --------------------- | --------------------------- | ------------------------------- | -------------------------------- |
| Product               | Clone a product             | "Pending sync" row, queue count | One new product, badge gone      |
| Product update/delete | Edit price / delete         | Queued                          | Applied on the store             |
| Coupon                | Create / edit / delete      | Pending coupon                  | Exists once (matched by code)    |
| Category              | Create, with a child        | Pending items                   | Created once, parent link intact |
| Attribute + terms     | Create attribute, add terms | Pending                         | Created once                     |
| Tax rate / class      | Create                      | Pending                         | Created once                     |
| Variation             | Add to a variable product   | Pending                         | Created once                     |
| Review                | Approve / spam              | Queued                          | Applied                          |

Also: restart while offline (queue and placeholders survive); discard an op (placeholder vanishes); retry a failing op 3 times (marked failed, can be discarded).

## 10. Sorting, columns, saved views

For Orders, Products and Customers:

1. Click column headers.
   Expect: asc/desc toggles with an indicator; sort is stable across pagination.
2. Columns menu: hide/show columns; click outside or press Escape.
   Expect: menu closes, selection persists after reload.
3. Save a view (filters + sort + columns), reset, re-apply it from the filter bar and the command palette.
   Expect: filters, sort and hidden columns all restored.

## 11. Low-stock notifications

1. Set the low-stock threshold in settings; lower a product's stock to exactly the threshold (rule is `<=`).
   Expect: one notification (sound/toast per settings) when it crosses; none again until it recovers above and crosses again.
2. Out-of-stock and unmanaged-stock products behave sensibly.

## 12. Reorder report

1. Inventory > Reorder report.
   Expect: lists low-stock items with suggested quantities; totals correct.
2. Export it (CSV/PDF).
   Expect: file downloads and opens; formula-like text cells are neutralized in CSV.

## Checks that used to be Electron e2e (now manual: Playwright cannot drive WKWebView/WebView2)
1. **WP Admin** (the WP Admin button): opens the store's wp-admin in the system browser, not in the app window; the app window
   stays on the app (`location.href` / `window.open` to another origin in DevTools never navigate it).
   Rejected inputs (`http://` non-local, `file://`, `javascript:`) are unit-tested in Go (`TestAllowedExternal`, `TestNavAllowed`).
2. **Production CSP in the real shell**: in a `WAILS_DEVTOOLS=1` build, the console shows no CSP violation while visiting every page;
   `document.head.appendChild` of an inline `<script>` is blocked (securitypolicyviolation).
3. **Keychain**: add a store, quit, relaunch: the store loads and the API keys work. `localStorage.getItem('woocommerce-stores')` in DevTools starts with `enc:v1:` and has no key text.

## Upgrade from the Electron app
1. Old app with a store, a PIN, an offline POS sale left queued (go offline, sell, stay offline). Settings > Backup shows the amber
   "not synced yet" note; Create Backup (with a passphrase) ends in a warning toast naming the counts.
2. Go online, let it sync: the note disappears, Create Backup ends in the plain success toast.
3. New app, first run: the screen says the old Electron data cannot be read and offers "Restore from Backup".
   Restore the file with the passphrase: store, keys (store loads), PIN and language are back. With a wrong passphrase: "Wrong passphrase", nothing changes.
4. Restore a file made without a passphrase: a warning says the stores have no API keys; Stores lets you enter them.

## Fiscal device (Datecs FP) - HARDWARE UNVERIFIED
Code: `internal/fiscal/`, `internal/app/fiscal.go`, `src/utils/fiscal/`. Only the fake-port unit tests exist.
With a real device, check: port/baud open (Settings > Fiscal), X report, a cash sale, a card sale, a split cash+card sale,
a sale with line + sale discount (device total must equal the paid total), VAT letters (`20=Б,9=В,0=А` must match the
device programming), error behaviour (unplug mid-sale -> sale kept, entry in the pending list), Z report.
Confirm command numbers 48/49/53/56/60/69, tab-separated params, and payment mode codes against your model's manual.

## Wails app on Windows and Linux - UNVERIFIED (written on macOS, only cross-compiled / built in CI)
Code: `internal/app/nav_windows.go`, `internal/winwv2`, `internal/app/nav_linux.go`/`.c`, `internal/printing/render_windows.go`, `render_linux.go`/`.c`.
Nobody has run any of it. On a real machine of each OS:

0. **Debug build for the guard test** (release builds have no DevTools): macOS `WAILS_DEVTOOLS=1 pnpm run wails:build`;
   Windows/Linux `pnpm exec vite build && go build -tags production,devtools -o storeos .` (Linux needs libgtk-4-dev + libwebkitgtk-6.0-dev;
   `-tags gtk3` for the GTK3 stack). Do not ship that binary.
1. **Navigation guard.** Start the app (it must start; "could not install the navigation guard" / "navigation guard missing" means the
   guard failed and the app stopped on purpose). In DevTools, run `location.href='https://example.com'`, `window.open('https://example.com')`,
   click a `target=_blank` link, run `location.href='http://localhost:1'`, `location.href='file:///etc/hosts'`.
   Expect: the app stays on its page; the https ones open the system browser, the others do nothing. Reload (F5) still works.
   Windows: after a Wails upgrade the guard reads Wails' private fields by reflection; a startup error naming "Wails layout changed" means it needs updating.
2. **Receipt print** (Settings > Printer): a named printer with the 80 mm roll: one page, Cyrillic correct, no script run, no network except
   the https logo; a long receipt; a label (e.g. 50x30 mm); an A4 sheet of labels. Windows: no printer chosen gives an error (no dialog yet);
   Linux: no printer chosen shows the GTK print dialog; Cancel gives "cancelled".
   Linux: a printer name that is not in `lpstat -e` (e.g. one removed after the list was loaded) must give "unknown printer", not a print to the default.
3. **Cash drawer** after a successful print to a named printer (Linux: `lp -o raw`; Windows: winspool RAW via PowerShell).
4. Linux: if the printed page is blank, the hidden view must be mapped off screen (see the `ponytail:` note in `render_linux.c`).

## AI access (MCP) - native parts UNVERIFIED (Go/unit/e2e tests use fakes; see `docs/MCP.md`)
Code: `internal/app/mcp.go`, `internal/mcp/`, `src/components/settings/SettingsMcp.tsx`, `McpIndicator.tsx`, `McpRelay.tsx`.
Use a staging store and a packaged build. Nothing here has been run in the real Wails app yet.

1. **Enable dialog.** Settings → AI access (MCP): tick one store, Turn on AI access. Expect a native, app-modal dialog listing
   the access and a "Request code: XXXXXX" line; Allow is never the default (Windows/Linux: Enter = Cancel; macOS: Enter does
   nothing). Cancel → stays off, UI shows our "not confirmed" text; a second click within
   10 s is refused without a dialog (cooldown). Allow → badge "AI access · 0" in the title bar and in the POS header.
2. **Escape and timeouts.** macOS: Cancel is only the Escape button (no default), so Escape must refuse and Return must do nothing.
   Windows/Linux: Escape and Return refuse. Leave a dialog open past its timeout (enable/token 2 min, write 60 s): a notification
   "Request XXXXXX was not answered in time. Nothing was changed." appears with the dialog's code; no other MCP dialog opens while it
   is still on screen; clicking Allow on it changes nothing and frees the next dialog.
3. **Windows dialog.** With comctl32 v6 (normal packaged build): "Allow"/"Cancel" map correctly and closing with X refuses. Without
   TaskDialog (hard to reproduce: a build without the manifest) every MCP request is refused with a notification, no MessageBox.
   A wrong mapping is a security bug.
4. **Widening vs narrowing.** Tick a second store / personal data / changes / start at launch / a fixed port / a longer idle time:
   each asks in a native dialog whose first lines are the security-relevant ones; a new store shows as `“Name” (https://host/path)`.
   Cancel reverts the checkbox. Unticking or a shorter idle time applies at once with no dialog. Then edit an allowed store's URL in
   Setup: MCP calls for it fail ("store not allowed") until saving the MCP settings asks again with the new URL. If the UI shows
   "Not changed. Try again." when the store list cannot be read, that is the generic fallback for `errMcpStores`.
5. **Token + snippets.** Show token → native dialog; token and snippets appear, hide after 60 s and on stop/rotate/disable.
   Copy works; note the clipboard keeps it.
6. **`--mcp-stdio` against the built binary.** Put the Claude Desktop snippet into `claude_desktop_config.json` (macOS:
   `~/Library/Application Support/Claude/`), restart Claude Desktop: tools list, `get_orders` works, no StoreOS window opens for the
   shim. With StoreOS off: the client shows an error, no hang. With a wrong token: "not StoreOS with this token" and the shim exits.
   Also run it in a terminal: `STOREOS_MCP_URL=... STOREOS_MCP_TOKEN=... ".../Contents/MacOS/storeos" --mcp-stdio` and paste
   `{"jsonrpc":"2.0","id":1,"method":"ping"}`. Windows (`-H windowsgui`, no console) and Linux: does stdio work at all?
7. **Claude Code command.** macOS/Linux shell and PowerShell: the copied command works as is. Windows `cmd.exe`: single quotes do not
   quote; replace them with double quotes (documented in `docs/MCP.md`).
8. **Writes.** Turn changes on; ask the AI to set an order's status. Dialog names store, order and change, says the customer may be
   emailed, and its button reads "Allow this change". Cancel → nothing on the store; Allow → exactly one change; three Cancels in a row → "changes are off", the write tools
   disappear, Settings shows the suspended alert; turn off + on again → they work.
9. **Stops.** Each of: PIN lock, closing the window, quit, idle (set 5 min), File → Stop AI Access (MCP) / `Cmd/Ctrl+Shift+M`,
   the badge's Stop button: badge gone, client calls fail. With start at launch: unlock / reopen restarts it; after the kill switch it
   does not (also not after a relaunch).
10. **`#/settings#mcp` navigation.** Click the badge from any page and from POS: Settings opens scrolled to the MCP section (HashRouter).
11. **Title bar.** The badge's two buttons are clickable and the rest of the title bar still drags the window (`.drag-region button`).
12. **Light/dark.** The MCP section, alerts, snippets and badge read well in both themes.
13. **Error text from Go.** Refuse a dialog, trigger the cooldown, try enabling while locked: the UI shows its own bg/en text, never a
    raw Go message. The UI matches Go's English `errMcp*` strings by substring (`internal/app/mcp.go`); check that Wails v3 passes the error message
    through to the rejected promise (if not, every case falls back to "Not changed. Try again.").
14. **20 wrong tokens** (`curl` with a bad bearer): server stops, notification, Settings says the token was revoked; a fixed port is reset.
15. **Failed revoke.** Make the settings folder read-only (`chmod 500 ".../com.storeos.desktop"`) with start at launch on, then
    File → Stop AI Access: notification "settings not saved"; quit and relaunch: MCP must not start. Restore the permissions.
16. **Backup.** Create a backup while MCP is on, restore it in a fresh profile: MCP is off and Settings shows nothing configured.
