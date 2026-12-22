#!/usr/bin/env bash
# Removes the service and the app. History in /var/lib/power-monitor is kept.
set -u
sudo systemctl disable --now power-monitor
sudo rm -f /etc/systemd/system/power-monitor.service
sudo rm -f /usr/local/lib/power-monitor/powerd.py
sudo rmdir /usr/local/lib/power-monitor
sudo systemctl daemon-reload
rm -f "$HOME/.local/share/applications/local.PowerMonitor.desktop" \
      "$HOME/.config/autostart/local.PowerMonitor.desktop"
