#!/bin/sh
# Release packaging of the Wails app. Usage: scripts/package.sh darwin <arm64|amd64> | windows | linux (tar.gz, deb) | linux-appimage
# Output (release-wails/), names are what pkg/updater's GitHub asset matcher needs (see docs/WAILS_RELEASE.md):
#   StoreOS-<v>-<os>-<arch>.zip|.tar.gz            update payload: one top-level entry (.app / .exe / binary)
#   StoreOS-<v>-<os>-<arch>-installer.<dmg|exe|AppImage|deb>   first-install packages ("-installer." is skipped by the matcher)
# Signing and notarization are NOT done (no credentials): macOS is ad-hoc signed, Windows is unsigned.
set -eu
cd "$(dirname "$0")/.."
version=$(node -p 'require("./package.json").version')
out=release-wails
mkdir -p "$out"
# makensis is a native Windows program: its File command does not find "D:/a/..." (forward slashes) and Git Bash
# would also rewrite -D... arguments. On the Windows runner pass real Windows paths and switch the rewriting off.
native() { if command -v cygpath >/dev/null 2>&1; then cygpath -w "$1"; else printf '%s\n' "$1"; fi; }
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
    MSYS2_ARG_CONV_EXCL='*' makensis -V2 -DARG_WAILS_AMD64_BINARY="$(native "$(pwd)/$stage/storeos.exe")" \
      -DARG_OUTFILE="$(native "$(pwd)/$out/StoreOS-$version-windows-amd64-installer.exe")" \
      -DWAILS_INSTALL_SCOPE=user -DINFO_PROJECTNAME=storeos -DINFO_PRODUCTVERSION="$version" \
      -DINFO_PRODUCTNAME="StoreOS - Built for WooCommerce" -DINFO_COMPANYNAME="Open-WP-Club" \
      -DINFO_COPYRIGHT="OpenWPClub.com" "$(native build/windows/nsis/project.nsi)"
  elif [ "${REQUIRE_INSTALLER:-}" = 1 ]; then
    echo "makensis not found" >&2; exit 1
  else
    echo "makensis not found: installer skipped (zip only)" >&2
  fi
  rm -rf "$stage"
  ;;
linux|linux-appimage)
  frontend
  stage="$out/stage-linux"; rm -rf "$stage"; mkdir -p "$stage"
  CGO_ENABLED=1 GOOS=linux GOARCH=amd64 go build -tags production -trimpath -buildvcs=false \
    -ldflags="-w -s" -o "$stage/storeos" .
  if [ "$1" = linux ]; then
    tar -czf "$out/StoreOS-$version-linux-amd64.tar.gz" -C "$stage" storeos
    # .deb: nfpm, built into wails3
    mkdir -p "$stage/deb" bin
    cp "$stage/storeos" bin/storeos # nfpm.yaml's fixed source path (it does not expand env vars in contents)
    VERSION=$version GOARCH=amd64 wails3 tool package -name storeos -format deb \
      -config build/linux/nfpm/nfpm.yaml -out "$stage/deb"
    mv "$stage"/deb/*.deb "$out/StoreOS-$version-linux-amd64-installer.deb"
  else
    # wails3 downloads linuxdeploy ("continuous", unverified) unless it is already in the build dir:
    # put a pinned release there first and check it against the hash committed in build/linux/linuxdeploy.sha256.
    build="$stage/appimage-build"; mkdir -p "$build" "$stage/appimage"
    curl -fsSL --retry 3 -o "$build/linuxdeploy-x86_64.AppImage" \
      "https://github.com/linuxdeploy/linuxdeploy/releases/download/1-alpha-20250213-2/linuxdeploy-x86_64.AppImage"
    # The AppImage runtime (type2-runtime) is pinned the same way; linuxdeploy's appimage plugin would
    # otherwise download "continuous" at build time. LDAI_RUNTIME_FILE is documented in linuxdeploy-plugin-appimage;
    # that the plugin bundled in the pinned linuxdeploy honours it is NOT verified (needs a Linux run).
    curl -fsSL --retry 3 -o "$build/runtime-x86_64" \
      "https://github.com/AppImage/type2-runtime/releases/download/20251108/runtime-x86_64"
    (cd "$build" && sha256sum -c "$OLDPWD/build/linux/linuxdeploy.sha256")
    chmod +x "$build/linuxdeploy-x86_64.AppImage"
    export LDAI_RUNTIME_FILE="$(pwd)/$build/runtime-x86_64"
    cp assets/icon.png "$build/storeos.png" # linuxdeploy needs the file named like Icon= in the .desktop
    wails3 generate appimage -binary "$stage/storeos" -icon "$build/storeos.png" -desktopfile build/linux/storeos.desktop \
      -outputdir "$stage/appimage" -builddir "$build"
    mv "$stage"/appimage/*.AppImage "$out/StoreOS-$version-linux-amd64-installer.AppImage"
  fi
  rm -rf "$stage" bin/storeos
  ;;
*)
  echo "usage: $0 darwin <arm64|amd64> | windows | linux | linux-appimage" >&2
  exit 2
  ;;
esac
