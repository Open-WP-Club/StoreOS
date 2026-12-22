# Upgrading from the Electron version

The Wails app is a new application with its own storage. It does **not** read anything the Electron app saved:
store list, API keys and settings were encrypted with the old app's key (Electron `safeStorage`) and live in the old
app's profile. A fresh install therefore starts empty (the first screen says so and offers "Restore from Backup").
Move your data with a backup. Do this **before** installing, while the old app still works.

> **OWNER DECISION (open): ship a final Electron 1.2.x.** Old installs update only through electron-updater, which reads
> `latest*.yml` from the GitHub release; the new releases no longer publish those files, so Electron users will never be
> told about the new app. Old 1.2.0 also has no "not synced yet" warning, does not put the PIN length in the backup and
> shows no notice. Recommended: release one last Electron 1.2.x from `main` (with the unsynced warning, `pinLength` in the
> backup and an in-app notice linking to this page) *and* keep publishing its `latest*.yml` for that release. Until then,
> users only find this page if the release notes or website point them to it.

## Steps (written for the OLD app, which shows no warning of its own)

1. **Sync everything pending** in the old app. Go online. Look at the top-right/bottom badge of the offline indicator: it
   appears only while operations are queued ("N pending"); open it to see the list. It must be gone (or empty) before you continue.
   If it stays, fix the cause (store unreachable, bad keys; failed items can be retried or discarded in the list).
   Offline POS sales are in the same queue; POS > recent transactions should have no sale still marked as not sent.
   A backup also carries the queue, but sending it from the old app is the safe route.
2. **Export**: Settings > Backup > type a **passphrase** (it encrypts the API keys; without it the file has no keys and
   you will have to enter them again) > Create Backup. Keep the file and the passphrase safe; the file holds your PIN hash,
   store URLs and encrypted keys.
3. **Install** the new app (it can sit next to the old one; the old one can be removed afterwards).
4. **Import**: on the first screen choose "Restore from Backup" (or Settings > Backup later), pick the file, enter the
   passphrase, Confirm. The app reloads with your stores, keys, language, theme, PIN and thresholds.
   If the PIN was set in 1.2.0 the lock screen shows an **Unlock** button (the old backup does not record the PIN length):
   type the PIN and press Unlock or Enter; the app remembers the length afterwards.
5. Check one store loads, then remove the old app. Keep the backup file for a while.

## What the backup carries

Stores (with API keys only if you gave a passphrase), current store, language, default printer, PIN hash, PIN timeout,
auto-refresh and notification toggles (new orders / low stock), low-stock threshold, order split days, theme, recent searches
and saved filter presets, the offline queue, optionally cached products of the current store. A backup made by the new app
additionally carries the POS/receipt settings (auto print, logo, VAT %, max discount, cash drawer), customer-profile sync and
order-note templates; a backup made by Electron 1.2.0 does not, so those stay at their defaults.

## What is NOT carried over (set it up again)

- **Fiscal device settings** (port, baud, operator, **password**, VAT map): never in a backup, on purpose.
- **Scheduled reports** and **scheduled auto-backup** settings (schedule, folders: folders are chosen with the native dialog
  anyway; the backup passphrase is memory-only).
- Notification sound / confetti toggles and the notification centre contents.
- Customer notes and tags, suppliers and purchase orders, activity log, POS recent-transactions list.
- Saved/cached orders, customers and coupons (reload from the stores); products only if you ticked "include products".
- Anything not synced in step 1.

The default **printer choice** *is* in the backup, but printer names are per computer: check Settings > Printer on the new machine.
Backups made without a passphrase restore the stores without API keys; the app then says so and you enter the keys under Stores.
