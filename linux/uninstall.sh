#!/usr/bin/env bash
# Removes the service and the app. History in /var/lib/wattnet is kept.
set -u
sudo systemctl disable --now wattnet
sudo rm -f /etc/systemd/system/wattnet.service
sudo rm -f /usr/local/lib/wattnet/powerd.py
sudo rmdir /usr/local/lib/wattnet
sudo systemctl daemon-reload
rm -f "$HOME/.local/share/applications/wattnet.desktop" \
      "$HOME/.config/autostart/wattnet.desktop"
