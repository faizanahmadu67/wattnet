#!/usr/bin/env bash
# Run as your normal user:  bash linux/install.sh   (asks for your password)
set -euo pipefail
[ "$(id -u)" -ne 0 ] || { echo "Run this WITHOUT sudo; it asks for the password itself."; exit 1; }
HERE="$(cd "$(dirname "$0")" && pwd)"
APP="$(dirname "$HERE")/app"

ELECTRON="$APP/node_modules/electron/dist/electron"
[ -x "$ELECTRON" ] || { echo "Electron is missing. Run first:  cd $APP && npm install && npx install-electron"; exit 1; }
# all root steps run in one go, so the password is asked only once.
# In a terminal that is sudo; without one (started by another program) a desktop dialog.
if [ -t 0 ]; then asroot=sudo; else asroot=pkexec; fi
$asroot bash -s "$HERE" "$ELECTRON" <<'ROOT'
set -euo pipefail
HERE="$1" ELECTRON="$2"

# the root service runs a root-owned copy, so a normal user cannot change what root runs
install -D -o root -g root -m 755 "$HERE/powerd.py" /usr/local/lib/wattnet/powerd.py
tee /etc/systemd/system/wattnet.service >/dev/null <<'EOF'
[Unit]
Description=WattNet (energy used since boot)
StartLimitIntervalSec=0

[Service]
ExecStart=/usr/bin/python3 -I /usr/local/lib/wattnet/powerd.py
Restart=always
RestartSec=10
Nice=10
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
PrivateNetwork=yes
StateDirectory=wattnet
StateDirectoryMode=0755
RuntimeDirectory=wattnet
RuntimeDirectoryMode=0755

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable wattnet
systemctl restart wattnet

# Ubuntu blocks Chromium's sandbox unless this helper belongs to root
chown root:root "$(dirname "$ELECTRON")/chrome-sandbox"
chmod 4755 "$(dirname "$ELECTRON")/chrome-sandbox"
ROOT

# app menu entry, and open the window automatically at login
run="\"$ELECTRON\" \"$APP\""
entry="[Desktop Entry]
Type=Application
Name=WattNet
Comment=Electricity and internet used since power on
Exec=$run
Icon=battery
Categories=System;Monitor;
StartupWMClass=wattnet
Terminal=false"
for dir in "$HOME/.local/share/applications" "$HOME/.config/autostart"; do
    mkdir -p "$dir"
    printf '%s\n' "$entry" > "$dir/wattnet.desktop"
done

sleep 7
systemctl --no-pager --lines=5 status wattnet
echo
echo "Installed. Open 'WattNet' from the app menu, or run:"
echo "  $run"
