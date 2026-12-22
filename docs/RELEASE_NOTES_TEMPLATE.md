## StoreOS <version>

<what changed>

### Upgrading from the Electron version (1.x)

The new app cannot read the old app's saved stores and API keys (they are encrypted with the old app's own key),
and the old app will not offer this update by itself. Before installing, in the old app:

1. Let everything sync: the offline indicator badge ("N pending") must be gone (this includes offline POS sales).
2. Settings > Backup > enter a passphrase > Create Backup.

Then install this version and choose "Restore from Backup" on the first screen. A PIN set in 1.2.0 shows an Unlock button
(press it or Enter). Details: `docs/UPGRADE_FROM_ELECTRON.md`.

**Not carried over** (set up again): fiscal device settings (incl. password), scheduled reports and auto-backup schedules,
notification sound/confetti toggles, customer notes/tags, suppliers, activity log, POS recent transactions, cached data.
Backups made by Electron 1.2.0 also lack the POS/receipt settings and note templates. Check the printer choice on the new machine.
