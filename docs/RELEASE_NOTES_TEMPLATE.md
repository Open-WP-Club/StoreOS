## StoreOS <version>

<what changed>

### Upgrading from the Electron version (1.x)

The new app cannot read the old app's saved stores and API keys (they are encrypted with the old app's own key).
Before installing, in the old app:

1. Let everything sync (offline queue and offline POS sales; Settings > Backup must show no "not synced yet" warning).
2. Settings > Backup > enter a passphrase > Create Backup.

Then install this version and choose "Restore from Backup" on the first screen. Details: `docs/UPGRADE_FROM_ELECTRON.md`.
