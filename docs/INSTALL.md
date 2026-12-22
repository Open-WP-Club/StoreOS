# Install and update

Builds are attached to each [GitHub release](https://github.com/Open-WP-Club/StoreOS/releases) together with a `SHA256SUMS` file.

| OS                              | Installer (first install)                             | Notes                                       |
| ------------------------------- | ----------------------------------------------------- | ------------------------------------------- |
| macOS (Apple silicon and Intel) | `...-installer.dmg`                                   |                                             |
| Windows (amd64)                 | `...-installer.exe` (NSIS, per user, no admin rights) | `...-windows-amd64.zip` also works          |
| Linux (amd64)                   | `...-installer.AppImage` or `...-installer.deb`       | `...-linux-amd64.tar.gz` is the bare binary |

Details of every asset, signing status and the build pipeline: [WAILS_RELEASE.md](WAILS_RELEASE.md).
The Windows and Linux builds are only compiled in CI so far and are not verified on hardware ([MANUAL_TEST.md](MANUAL_TEST.md)).

## First open of an unsigned build

The builds are not signed or notarized yet, so the OS warns the first time.

- **macOS**: if you see "App is damaged and can't be opened", macOS has quarantined the download. If it came from the
  official release, move the app to Applications and run:

  ```bash
  xattr -dr com.apple.quarantine "/Applications/StoreOS - Built for WooCommerce.app"
  ```

  Then open it again.

- **Windows**: SmartScreen warns about an unknown publisher. Choose "More info" then "Run anyway".
- **Linux**: make the AppImage executable (`chmod +x`) and run it, or install the `.deb`.

## Updates

The app checks for updates itself. The updater only accepts an update when the release has a `SHA256SUMS` entry for the
file (integrity check; update signatures are not set up yet, see [WAILS_RELEASE.md](WAILS_RELEASE.md)). It works on macOS,
on Windows when installed with the per-user installer or from the zip. An AppImage or `.deb` install cannot update itself in place: reinstall.

## Upgrading from the Electron version (1.x)

Its saved data cannot be read by this app. See [UPGRADE_FROM_ELECTRON.md](UPGRADE_FROM_ELECTRON.md).
