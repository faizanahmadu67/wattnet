<div align="center">

<img src="app/icon.png" width="96" alt="WattNet icon">

# WattNet

**See how much electricity and internet your computer has used since you switched it on.**

[![CI](https://github.com/faizanahmadu67/wattnet/actions/workflows/ci.yml/badge.svg)](https://github.com/faizanahmadu67/wattnet/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/faizanahmadu67/wattnet)](https://github.com/faizanahmadu67/wattnet/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/faizanahmadu67/wattnet/total)](https://github.com/faizanahmadu67/wattnet/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

</div>

![The whole WattNet window: power, cost, internet data, battery, programs, hardware and history](docs/screenshot.png)

<sub>Screenshot uses demo data.</sub>

## Why

Your electricity bill counts units and your internet plan counts gigabytes, but your computer does not tell you how much of either it used. WattNet does.

## Features

- **Live readings:** power draw in watts, download and upload speed, 15 minute graphs
- **Since power on:** units (kWh) used, cost at your own rate (shown in Rs), data downloaded and uploaded
- **CPU, GPU and RAM:** live usage and a 15 minute graph (NVIDIA, AMD, Intel)
- **Battery:** charge, health, cycles, time left
- **Per program estimate:** which programs used the CPU energy
- **History:** totals of earlier power-ons, forecast for a day or a month
- **Terminal and tray:** `wattnet status`, plus a tray icon with current readings
- **Updates:** checks GitHub for new versions and installs them from inside the app
- **Private:** readings stay on your computer; the only connection the app makes is to GitHub, to look for updates

## Download

| System | File | Status |
|---|---|---|
| Linux (Debian, Ubuntu, Mint) | `wattnet_<version>_amd64.deb` | Stable |
| Windows 10 and 11 (64-bit) | `wattnet_<version>_setup.exe` | Beta |

All files are on the [latest release](https://github.com/faizanahmadu67/wattnet/releases/latest) page, with SHA-256 checksums.

WattNet runs on 64-bit x86 computers. A reading your hardware or driver does not provide is shown as not available. ARM computers and non Debian based Linux systems are not supported yet.

## Install on Linux

Debian or Ubuntu based, 64-bit x86, with systemd.

### From the terminal

```bash
curl -fsSL https://raw.githubusercontent.com/faizanahmadu67/wattnet/main/linux/get.sh | bash
```

The [script](linux/get.sh) downloads the latest `.deb` and installs it with `apt`.

### Manual

Download the `.deb` from the [latest release](https://github.com/faizanahmadu67/wattnet/releases/latest), then:

```bash
sudo apt install ./wattnet_*_amd64.deb
```

### Remove

```bash
sudo apt remove wattnet
```

History stays in `/var/lib/wattnet`.

## Install on Windows

1. Download `wattnet_<version>_setup.exe` from the [latest release](https://github.com/faizanahmadu67/wattnet/releases/latest).
2. Run it. The installer is not code signed, so Windows SmartScreen may warn you: choose **More info**, then **Run anyway**.
3. WattNet starts with Windows and stays in the tray.

Remove it from **Settings > Apps > Installed apps**.

The Windows version is new and has been tested only on automated build machines. Please [report](https://github.com/faizanahmadu67/wattnet/issues) what you see on your PC.

| Reading on Windows | Available |
|---|---|
| Internet speed and data | Yes |
| CPU, RAM and GPU usage | Yes (GPU needs Windows 10 1709 or newer drivers) |
| Battery power, charge and health | On laptops that report it |
| CPU and RAM power | Only on PCs with Windows "Energy Meter" counters |
| Temperatures, fans, per program estimate | No |
| Command line tool | No |

Energy is counted while WattNet is running. A desktop PC without a battery or energy meter shows internet usage but no power figures.

## Updates

WattNet looks for a new version when it starts and every six hours. The bar at the top of the window has:

- **Check for updates** and **Install update** buttons
- **Check automatically** (on by default)
- **Install automatically** (off by default)

A download is installed only if it matches the SHA-256 checksum published with the release. Linux asks for your password to install; Windows installs silently and restarts the app. On Linux you can also run `wattnet update`.

Version 1.1.0 and older have no updater: install 1.2.0 once by hand.

## Command line (Linux)

```text
$ wattnet status
Uptime       6h 00m
Power now    19.4 W
Energy used  112.4 Wh measured
Downloaded   3.4 GB
Uploaded     410.0 MB
Battery      76%, Charging
Source       platform sensor (psys)
```

| Command | What it does |
|---|---|
| `wattnet` / `wattnet status` | Summary since power on |
| `wattnet gui` | Open the window |
| `wattnet update` | Install the latest version (`--check` only looks) |
| `wattnet json` | Raw live data, for scripts |
| `wattnet version` | Version |

## How it measures on Linux

A systemd service (`linux/powerd.py`, standard library Python) samples once a second. It runs as root because Linux lets only root read the CPU energy counters, and it has no network access of its own.

Power comes from the best source your hardware has:

| Source | Covers |
|---|---|
| Battery sensor, while discharging | Whole laptop |
| Platform sensor (`psys`) | Whole platform |
| CPU and RAM counters (RAPL) | CPU and RAM only, not screen or disks |

The window shows which source is in use. Wall socket figures are estimates that assume 88% charger efficiency. WattNet is not a calibrated meter.

## Build from source

```bash
git clone https://github.com/faizanahmadu67/wattnet.git
cd wattnet
(cd app && npm ci && npx install-electron)
bash linux/build-deb.sh          # creates dist/wattnet_<version>_amd64.deb
```

On Windows:

```powershell
cd app
npm ci
npx electron-builder --win --config ../windows/electron-builder.yml
```

Tests:

```bash
python3 -m unittest discover -s linux
node --test windows/test/totals.test.js
(cd app && npm test)
```

## Project layout

```text
app/       desktop window (Electron), shared by both systems
linux/     service, command line tool, .deb packaging
windows/   readings collector, installer settings, tests
docs/      screenshot and the scripts that make it
.github/   tests and release builds
```

## Contributing

Bug reports and pull requests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md).

## Contact

Made by **Faizan Ahmad** ([GitHub](https://github.com/faizanahmadu67)).

- Questions, bugs and ideas: [open an issue](https://github.com/faizanahmadu67/wattnet/issues)
- Security problems: see [SECURITY.md](SECURITY.md)

## License

WattNet is open source under the [MIT License](LICENSE). Copyright © 2026 Faizan Ahmad.

| You may | You must | No warranty |
|---|---|---|
| Use it for personal or commercial work | Keep the copyright and license notice in copies | The software is provided "as is" |
| Copy, change and share it | | The author is not liable for damages |
| Sell it or include it in your own product | | |

This table is a summary; the [LICENSE](LICENSE) file is the binding text. The app is built with [Electron](https://github.com/electron/electron), which is also MIT licensed.
