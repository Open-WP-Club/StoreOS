#!/bin/sh
# Wails build/dev for macOS (the .app). Release packaging for all OSes: scripts/package.sh.
# Release builds are `production` only; WAILS_DEVTOOLS=1 adds the devtools tag (View > Developer Tools) for local debugging.
# build honours GOARCH (arm64|amd64, default: this machine), APP_OUT (default bin) and SKIP_FRONTEND=1.
set -eu
cd "$(dirname "$0")/.."

case "${1:-build}" in
  dev)
    pnpm exec vite -c config/vite.config.ts --port 5173 --strictPort &
    vite=$!
    trap 'kill "$vite" 2>/dev/null || true' EXIT INT TERM
    until curl -so /dev/null http://localhost:5173; do
      kill -0 "$vite" || exit 1
      sleep 0.3
    done
    # go:embed needs dist/ to exist even though the dev server supplies the assets.
    [ -f dist/index.html ] || pnpm run build
    FRONTEND_DEVSERVER_URL=http://localhost:5173 go run .
    ;;
  build)
    app="${APP_OUT:-bin}/StoreOS - Built for WooCommerce.app"
    version=$(node -p 'require("./package.json").version')
    [ "${SKIP_FRONTEND:-}" = 1 ] || pnpm run build
    rm -rf "$app"
    mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
    CGO_ENABLED=1 MACOSX_DEPLOYMENT_TARGET=12.0 CGO_CFLAGS=-mmacosx-version-min=12.0 CGO_LDFLAGS=-mmacosx-version-min=12.0 \
      go build -tags "production${WAILS_DEVTOOLS:+,devtools}" -trimpath -ldflags="-w -s" \
      -o "$app/Contents/MacOS/storeos" .
    cp build/darwin/Info.plist "$app/Contents/Info.plist"
    plutil -replace CFBundleVersion -string "$version" "$app/Contents/Info.plist"
    plutil -replace CFBundleShortVersionString -string "$version" "$app/Contents/Info.plist"
    cp assets/icon.icns "$app/Contents/Resources/icons.icns"
    codesign --force --deep --sign - "$app"
    codesign --verify --deep --strict "$app"
    echo "$app"
    ;;
  *)
    echo "usage: $0 [build|dev]" >&2
    exit 2
    ;;
esac
