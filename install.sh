#!/usr/bin/env bash
# Run as your normal user:  bash ~/power-monitor/install.sh   (asks for your password)
set -euo pipefail
[ "$(id -u)" -ne 0 ] || { echo "Run this WITHOUT sudo; it asks for the password itself."; exit 1; }
HERE="$(cd "$(dirname "$0")" && pwd)"

ELECTRON="$HERE/app/node_modules/electron/dist/electron"
[ -x "$ELECTRON" ] || { echo "Electron is missing. Run first:  cd $HERE/app && npm install && npx install-electron"; exit 1; }
# all root steps run in one go, so the password is asked only once.
# In a terminal that is sudo; without one (started by another program) a desktop dialog.
if [ -t 0 ]; then asroot=sudo; else asroot=pkexec; fi
$asroot bash -s "$HERE" "$ELECTRON" <<'ROOT'
set -euo pipefail
HERE="$1" ELECTRON="$2"

# the root service runs a root-owned copy, so a normal user cannot change what root runs
install -D -o root -g root -m 755 "$HERE/powerd.py" /usr/local/lib/power-monitor/powerd.py
# the old GTK window is replaced by the Electron app
rm -f /usr/local/lib/power-monitor/widget.py
tee /etc/systemd/system/power-monitor.service >/dev/null <<'EOF'
[Unit]
Description=Power Monitor (energy used since boot)
StartLimitIntervalSec=0

[Service]
ExecStart=/usr/bin/python3 -I /usr/local/lib/power-monitor/powerd.py
Restart=always
RestartSec=10
Nice=10
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
PrivateNetwork=yes
StateDirectory=power-monitor
StateDirectoryMode=0755
RuntimeDirectory=power-monitor
RuntimeDirectoryMode=0755

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable power-monitor
systemctl restart power-monitor

# Ubuntu blocks Chromium's sandbox unless this helper belongs to root
chown root:root "$(dirname "$ELECTRON")/chrome-sandbox"
chmod 4755 "$(dirname "$ELECTRON")/chrome-sandbox"
ROOT

# app menu entry, and open the window automatically at login
pkill -u "$(id -u)" -f '/usr/local/lib/power-monitor/widget.py' || true  # old window
run="\"$ELECTRON\" \"$HERE/app\""
entry="[Desktop Entry]
Type=Application
Name=Power Monitor
Comment=Electricity and internet used since power on
Exec=$run
Icon=battery
Categories=System;Monitor;
StartupWMClass=local.PowerMonitor
Terminal=false"
for dir in "$HOME/.local/share/applications" "$HOME/.config/autostart"; do
    mkdir -p "$dir"
    printf '%s\n' "$entry" > "$dir/local.PowerMonitor.desktop"
done

sleep 7
systemctl --no-pager --lines=5 status power-monitor
echo
echo "Installed. Open 'Power Monitor' from the app menu, or run:"
echo "  $run"
