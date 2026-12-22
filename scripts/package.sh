#!/bin/sh
# Release packaging of the Wails app. Usage: scripts/package.sh darwin <arm64|amd64> | windows | linux
# Output (release-wails/), names are what pkg/updater's GitHub asset matcher needs (see docs/WAILS_RELEASE.md):
#   StoreOS-<v>-<os>-<arch>.zip|.tar.gz            update payload: one top-level entry (.app / .exe / binary)
#   StoreOS-<v>-<os>-<arch>-installer.<dmg|exe|AppImage|deb>   first-install packages ("-installer." is skipped by the matcher)
# Signing and notarization are NOT done (no credentials): macOS is ad-hoc signed, Windows is unsigned.
set -eu
cd "$(dirname "$0")/.."
version=$(node -p 'require("./package.json").version')
out=release-wails
mkdir -p "$out"
frontend() { [ "${SKIP_FRONTEND:-}" = 1 ] || pnpm exec vite build; }
zipdir() { # zipdir <zip> <dir> <entry>: a zip whose only top-level entry is <entry>
  python3 -c 'import sys,zipfile,os
z=zipfile.ZipFile(sys.argv[1],"w",zipfile.ZIP_DEFLATED)
os.chdir(sys.argv[2])
e=sys.argv[3]
if os.path.isfile(e): z.write(e)
for r,_,fs in os.walk(e):
    for f in fs: z.write(os.path.join(r,f))
z.close()' "$(pwd)/$1" "$2" "$3"
}

case "${1:-}" in
darwin)
  arch=${2:?arm64 or amd64}
  stage="$out/stage-darwin-$arch"
  rm -rf "$stage"; mkdir -p "$stage"
  app="$stage/StoreOS - Built for WooCommerce.app"
  GOARCH=$arch APP_OUT="$stage" sh scripts/wails.sh build
  # Update payload: the .app as the only top-level entry; ditto keeps the ad-hoc signature intact.
  ditto -c -k --sequesterRsrc --keepParent "$app" "$out/StoreOS-$version-darwin-$arch.zip"
  mkdir "$stage/dmg"; cp -R "$app" "$stage/dmg/"; ln -s /Applications "$stage/dmg/Applications"
  n=0; until hdiutil create -volname "StoreOS" -srcfolder "$stage/dmg" -ov -format UDZO \
      "$out/StoreOS-$version-darwin-$arch-installer.dmg"; do
    n=$((n+1)); [ $n -lt 4 ] || exit 1; sleep 5 # hdiutil is flaky on busy CI runners
  done
  rm -rf "$stage"
  ;;
windows)
  frontend
  stage="$out/stage-windows"; rm -rf "$stage"; mkdir -p "$stage"
  info=$(mktemp)
  sed "s/__VERSION__/$version/g" build/windows/info.json > "$info"
  wails3 generate syso -arch amd64 -icon assets/icon.ico -manifest build/windows/wails.exe.manifest \
    -info "$info" -out wails_windows_amd64.syso
  rm -f "$info"
  trap 'rm -f wails_windows_amd64.syso' EXIT
  CGO_ENABLED=0 GOOS=windows GOARCH=amd64 go build -tags production -trimpath -buildvcs=false \
    -ldflags="-w -s -H windowsgui" -o "$stage/storeos.exe" .
  zipdir "$out/StoreOS-$version-windows-amd64.zip" "$stage" storeos.exe
  if command -v makensis >/dev/null 2>&1; then
    # The WebView2 bootstrapper (Microsoft's evergreen setup) is embedded; the installer runs it only if the runtime is missing.
    [ -f build/windows/nsis/MicrosoftEdgeWebview2Setup.exe ] || wails3 generate webview2bootstrapper -dir build/windows/nsis
    # Per-user install (no UAC), so the in-app updater can replace the .exe.
    makensis -V2 -DARG_WAILS_AMD64_BINARY="$(pwd)/$stage/storeos.exe" \
      -DARG_OUTFILE="$(pwd)/$out/StoreOS-$version-windows-amd64-installer.exe" \
      -DWAILS_INSTALL_SCOPE=user -DINFO_PROJECTNAME=storeos -DINFO_PRODUCTVERSION="$version" \
      -DINFO_PRODUCTNAME="StoreOS - Built for WooCommerce" -DINFO_COMPANYNAME="Open-WP-Club" \
      -DINFO_COPYRIGHT="OpenWPClub.com" build/windows/nsis/project.nsi
  elif [ "${REQUIRE_INSTALLER:-}" = 1 ]; then
    echo "makensis not found" >&2; exit 1
  else
    echo "makensis not found: installer skipped (zip only)" >&2
  fi
  rm -rf "$stage"
  ;;
linux)
  frontend
  stage="$out/stage-linux"; rm -rf "$stage"; mkdir -p "$stage" bin
  CGO_ENABLED=1 GOOS=linux GOARCH=amd64 go build -tags production -trimpath -buildvcs=false \
    -ldflags="-w -s" -o "$stage/storeos" .
  cp "$stage/storeos" bin/storeos
  tar -czf "$out/StoreOS-$version-linux-amd64.tar.gz" -C "$stage" storeos
  # .deb: nfpm, built into wails3
  mkdir "$stage/deb"
  VERSION=$version GOARCH=amd64 wails3 tool package -name storeos -format deb \
    -config build/linux/nfpm/nfpm.yaml -out "$stage/deb"
  mv "$stage"/deb/*.deb "$out/StoreOS-$version-linux-amd64-installer.deb"
  # AppImage: wails3 downloads linuxdeploy (third-party tool) at build time
  mkdir "$stage/appimage"
  wails3 generate appimage -binary "$stage/storeos" -icon assets/icon.png -desktopfile build/linux/storeos.desktop \
    -outputdir "$stage/appimage" -builddir "$stage/appimage-build"
  mv "$stage"/appimage/*.AppImage "$out/StoreOS-$version-linux-amd64-installer.AppImage"
  rm -rf "$stage" bin/storeos
  ;;
*)
  echo "usage: $0 darwin <arm64|amd64> | windows | linux" >&2
  exit 2
  ;;
esac
