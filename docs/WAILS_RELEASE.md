# Wails release: packaging, assets, signing

`scripts/package.sh darwin <arm64|amd64> | windows | linux` (`pnpm run wails:package ...`) writes to `release-wails/`.
CI: `.github/workflows/wails-build.yml` (reusable) runs it per OS on every PR (`ci.yml`) and on a version tag (`release.yml`), where `wails-publish` attaches the assets and then `SHA256SUMS` to the release (checksums last: until they exist the updater refuses updates).

## Asset names (what `internal/app/updater.go` / `pkg/updater` look for)

The GitHub provider picks the **first** asset whose lowercase name contains the platform (`darwin`/`windows`/`linux`) **and**
the arch (`arm64`/`amd64`), skipping names containing `-installer.`, `.sig`, `.asc` and checksum files. So:

| Asset                                                                                          | Role                                                                                                                         |
| ---------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `StoreOS-<v>-darwin-arm64.zip`, `...-darwin-amd64.zip`                                         | update payload: the `.app` as the only top-level entry                                                                       |
| `StoreOS-<v>-windows-amd64.zip`                                                                | update payload: `storeos.exe`                                                                                                |
| `StoreOS-<v>-linux-amd64.tar.gz`                                                               | update payload: the `storeos` binary                                                                                         |
| `...-installer.dmg`, `...-installer.exe` (NSIS), `...-installer.AppImage`, `...-installer.deb` | first install only; never picked by the updater                                                                              |
| `SHA256SUMS`                                                                                   | `sha256sum` format (`<hex>  <name>`), covers every asset; without a line for the picked asset the updater refuses the update |

The updater swaps the running executable, so it only works where that is writable: macOS (.app), Windows installed per user
(the NSIS installer is per-user, `%LOCALAPPDATA%\Programs`, no UAC) or the zip. An AppImage or a `.deb` install cannot update itself in place: reinstall.
Windows is amd64 only (the Electron 1.x builds also had ia32 and a portable exe); Linux is amd64 only; no `.rpm`.

## Not done (needs credentials / a decision)

- **macOS**: ad-hoc signed only. Developer ID signing and notarization need `CSC`-style secrets (an Apple Developer ID certificate,
  `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID`). The workflow has a commented placeholder; nothing is read today.
- **Windows**: unsigned (SmartScreen warns). Needs an Authenticode certificate or Azure Trusted Signing; placeholder in the workflow.
- **Update signature**: `Config.PublicKey` is not set in `internal/app/updater.go`, so only the SHA-256 from the same release is checked
  (integrity, not authenticity). To close that: generate an Ed25519 key pair yourself (`wails3 updater genkey`), keep the private
  key in a CI secret, sign each asset in the release job, upload the `.sig` files and set `PublicKey` in `internal/app/updater.go`. No key was
  generated or committed; this is your decision.
- Build-time downloads (third-party code): the WebView2 bootstrapper (Microsoft, via `wails3 generate webview2bootstrapper`, not hash-checked), `wails3` itself (`go install ...@v3.1.0`), NSIS from the runner image / chocolatey, and linuxdeploy for the AppImage: pinned to release `1-alpha-20250213-2` and checked with `sha256sum -c build/linux/linuxdeploy.sha256` (hash computed by downloading that release asset over HTTPS; GitHub publishes no digest for it), plus the AppImage runtime (type2-runtime `20251108`, same checksum file, passed via `LDAI_RUNTIME_FILE`; that the plugin inside the pinned linuxdeploy honours it is unverified). Built in its own job (`linux-appimage`). Release jobs restore no dependency caches; release binaries are `production` only (no devtools). linuxdeploy may fetch more at run time (its appimage plugin); not pinned. `actions/setup-go` is pinned to a commit SHA; the other actions use the repo's existing version tags.

## Untested

Everything Windows and Linux in this pipeline has only been cross-compiled or built in CI, never run on a machine; see `docs/MANUAL_TEST.md`.
macOS: both archs build, the arm64 `.app` from the zip starts, the dmg verifies; the x64 build was only built (this Mac is arm64).
