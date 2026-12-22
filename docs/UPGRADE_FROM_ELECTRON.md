# Upgrading from the Electron version

The Wails app is a new application with its own storage. It does **not** read anything the Electron app saved:
store list, API keys and settings were encrypted with the old app's key (Electron `safeStorage`) and live in the old
app's profile. A fresh install therefore starts empty (the first screen says so and offers "Restore from Backup").
Move your data with a backup. Do this **before** installing, while the old app still works.

## Steps

1. **Sync everything pending** in the old app: go online, wait for the offline indicator to clear (queued changes
   and offline POS sales are sent), and check Settings > Backup shows no "not synced yet" warning.
   If it still lists operations, fix the cause (store unreachable, bad keys) first. A backup also carries the queue,
   but sending it from the old app is the safe route.
2. **Export**: Settings > Backup > type a **passphrase** (it encrypts the API keys; without it the file has no keys and
   you will have to enter them again) > Create Backup. Keep the file and the passphrase safe; the file holds your PIN hash,
   store URLs and encrypted keys.
3. **Install** the new app (it can sit next to the old one; the old one can be removed afterwards).
4. **Import**: on the first screen choose "Restore from Backup" (or Settings > Backup later), pick the file, enter the
   passphrase, Confirm. The app reloads with your stores, keys, language, theme, PIN and thresholds.
5. Check one store loads, then remove the old app. Keep the backup file for a while.

## What is not carried over

Cached orders/products reload from the stores. Not in the backup file: scheduled report and auto-backup folders (choose
them again), printer choice per machine, POS recent-transactions list, activity log, and anything you did not sync in step 1.
Backups made without a passphrase restore the stores without API keys; the app then says so and you enter the keys under Stores.
