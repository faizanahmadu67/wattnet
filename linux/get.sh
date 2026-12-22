#!/usr/bin/env bash
# Downloads the latest WattNet .deb from GitHub and installs it.
#   curl -fsSL https://raw.githubusercontent.com/faizanahmadu67/wattnet/main/linux/get.sh | bash
set -euo pipefail
main() {
    command -v apt-get >/dev/null || { echo "This installer needs a Debian or Ubuntu based system."; exit 1; }
    [ "$(dpkg --print-architecture)" = amd64 ] || { echo "Only 64-bit x86 (amd64) is supported."; exit 1; }
    releases="https://github.com/faizanahmadu67/wattnet/releases"
    sums="$(curl -fsSL --proto '=https' "$releases/latest/download/SHA256SUMS-linux.txt")"
    read -r sha name <<<"$sums"
    [[ "$sha" =~ ^[0-9a-f]{64}$ && "$name" =~ ^wattnet_([0-9]+\.[0-9]+\.[0-9]+)_amd64\.deb$ ]] ||
        { echo "The latest release has no .deb and checksum yet."; exit 1; }
    url="$releases/download/v${BASH_REMATCH[1]}/$name"
    dir="$(mktemp -d)"
    trap 'rm -rf "$dir"' EXIT
    echo "Downloading $url"
    curl -fL --proto '=https' --progress-bar "$url" -o "$dir/$name"
    # checked again as root in a folder only root can write, so the file cannot be swapped
    sudo /bin/sh -c 'set -e
        dir=$(mktemp -d); trap "rm -rf \"$dir\"" EXIT; chmod 755 "$dir"
        cp -- "$1" "$dir/wattnet.deb"
        echo "$2  $dir/wattnet.deb" | sha256sum -c - >/dev/null
        apt-get install -y "$dir/wattnet.deb"' wattnet-install "$dir/$name" "$sha"
    echo "Done. Run 'wattnet' for a summary or open WattNet from the app menu."
}
main
