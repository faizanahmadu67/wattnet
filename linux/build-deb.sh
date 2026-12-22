#!/usr/bin/env bash
# Builds dist/wattnet_<version>_amd64.deb. Run first:  (cd app && npm ci && npx install-electron)
set -euo pipefail
umask 022
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
VERSION="$(python3 -c 'import json,sys;print(json.load(open(sys.argv[1]))["version"])' "$ROOT/app/package.json")"
DIST="$ROOT/app/node_modules/electron/dist"
[ -x "$DIST/electron" ] || { echo "Electron is missing: cd app && npm ci && npx install-electron"; exit 1; }
PKG="$(mktemp -d)"
trap 'rm -rf "$PKG"' EXIT
chmod 755 "$PKG"

mkdir -p "$PKG/opt/wattnet" "$PKG/usr/bin" "$PKG/usr/lib/wattnet" "$PKG/lib/systemd/system" \
    "$PKG/usr/share/applications" "$PKG/usr/share/icons/hicolor/512x512/apps" \
    "$PKG/usr/share/doc/wattnet" "$PKG/etc/xdg/autostart" "$PKG/DEBIAN"

cp -r "$DIST/." "$PKG/opt/wattnet/"
mv "$PKG/opt/wattnet/electron" "$PKG/opt/wattnet/wattnet"
rm -f "$PKG/opt/wattnet/resources/default_app.asar"
mkdir -p "$PKG/opt/wattnet/resources/app/renderer"
cp "$ROOT"/app/{package.json,main.js,preload.js,model.js,updater.js,nvidia.js,icon.png} "$PKG/opt/wattnet/resources/app/"
cp "$ROOT"/app/renderer/* "$PKG/opt/wattnet/resources/app/renderer/"

install -m 644 "$ROOT/linux/powerd.py" "$PKG/usr/lib/wattnet/powerd.py"
sed "s/@VERSION@/$VERSION/" "$ROOT/linux/wattnet" > "$PKG/usr/bin/wattnet"
chmod 755 "$PKG/usr/bin/wattnet"
install -m 644 "$ROOT/linux/wattnet.service" "$PKG/lib/systemd/system/"
install -m 644 "$ROOT/linux/wattnet.desktop" "$PKG/usr/share/applications/"
install -m 644 "$ROOT/linux/wattnet.desktop" "$PKG/etc/xdg/autostart/"
install -m 644 "$ROOT/app/icon.png" "$PKG/usr/share/icons/hicolor/512x512/apps/wattnet.png"
install -m 644 "$ROOT/LICENSE" "$PKG/usr/share/doc/wattnet/copyright"

cat > "$PKG/DEBIAN/control" <<CONTROL
Package: wattnet
Version: $VERSION
Section: utils
Priority: optional
Architecture: amd64
Depends: python3, libgtk-3-0 | libgtk-3-0t64, libnss3, libasound2 | libasound2t64, libgbm1, libxss1, libxtst6, libnotify4, xdg-utils
Installed-Size: $(du -sk "$PKG" | cut -f1)
Maintainer: Faizan Ahmad <92433709+faizanahmadu67@users.noreply.github.com>
Homepage: https://github.com/faizanahmadu67/wattnet
Description: Electricity and internet used since power on
 A background service reads the hardware energy counters and network counters,
 and a desktop app and command line tool show them.
CONTROL

cat > "$PKG/DEBIAN/postinst" <<'POST'
#!/bin/sh
set -e
# Electron's sandbox helper has to belong to root
chmod 4755 /opt/wattnet/chrome-sandbox
if [ -d /run/systemd/system ]; then
    # a unit left by an old source install would hide the packaged one
    if grep -qs /usr/local/lib/wattnet /etc/systemd/system/wattnet.service; then
        rm -f /etc/systemd/system/wattnet.service
    fi
    # a source install of the same app under its earlier name: stop it and keep its history
    if [ -f /etc/systemd/system/power-monitor.service ]; then
        systemctl disable --now power-monitor || true
        mkdir -p /var/lib/wattnet
        cp -n /var/lib/power-monitor/boot-*.json /var/lib/wattnet/ 2>/dev/null || true
    fi
    systemctl daemon-reload
    systemctl enable wattnet
    systemctl restart wattnet
fi
POST
cat > "$PKG/DEBIAN/prerm" <<'PRERM'
#!/bin/sh
set -e
if [ "$1" = remove ] && [ -d /run/systemd/system ]; then
    systemctl disable --now wattnet || true
fi
PRERM
chmod 755 "$PKG/DEBIAN/postinst" "$PKG/DEBIAN/prerm"

mkdir -p "$ROOT/dist"
dpkg-deb --root-owner-group -Zxz --build "$PKG" "$ROOT/dist/wattnet_${VERSION}_amd64.deb"
