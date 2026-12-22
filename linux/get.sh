#!/usr/bin/env bash
# Downloads the latest WattNet .deb from GitHub and installs it.
#   curl -fsSL https://raw.githubusercontent.com/faizanahmadu67/wattnet/main/linux/get.sh | bash
set -euo pipefail
main() {
    command -v apt-get >/dev/null || { echo "This installer needs a Debian or Ubuntu based system."; exit 1; }
    [ "$(dpkg --print-architecture)" = amd64 ] || { echo "Only 64-bit x86 (amd64) is supported."; exit 1; }
    url="$(curl -fsSL https://api.github.com/repos/faizanahmadu67/wattnet/releases/latest |
        grep -o 'https://[^"]*_amd64\.deb' | head -n1)"
    [ -n "$url" ] || { echo "No .deb found in the latest release."; exit 1; }
    dir="$(mktemp -d)"
    trap 'rm -rf "$dir"' EXIT
    chmod 755 "$dir"
    echo "Downloading $url"
    curl -fL --progress-bar "$url" -o "$dir/${url##*/}"
    sudo apt-get install -y "$dir/${url##*/}"
    echo "Done. Run 'wattnet' for a summary or open WattNet from the app menu."
}
main
