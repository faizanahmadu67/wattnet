<div align="center">

<img src="app/icon.png" width="96" alt="WattNet icon">

# WattNet

**See how much electricity and internet your computer has used since you switched it on.**

[![CI](https://github.com/faizanahmadu67/wattnet/actions/workflows/ci.yml/badge.svg)](https://github.com/faizanahmadu67/wattnet/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/faizanahmadu67/wattnet)](https://github.com/faizanahmadu67/wattnet/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/faizanahmadu67/wattnet/total)](https://github.com/faizanahmadu67/wattnet/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

</div>

![WattNet dashboard showing power, cost, internet speed and battery](docs/screenshot.png)

<sub>Screenshot uses demo data.</sub>

## Why

Your electricity bill counts units and your internet plan counts gigabytes, but your computer does not tell you how much of either it used. WattNet does.

## Features

- **Live readings:** power draw in watts, download and upload speed, 15 minute graphs
- **Since power on:** units (kWh) used, cost at your own rate (shown in Rs), data downloaded and uploaded
- **Battery:** charge, health, cycles, time left
- **Per program estimate:** which programs used the CPU energy
- **History:** totals of earlier power-ons, forecast for a day or a month
- **Terminal and tray:** `wattnet status`, plus a tray icon with current readings
- **Private:** readings stay on your computer; the app sends nothing anywhere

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

## Command line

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
| `wattnet json` | Raw live data, for scripts |
| `wattnet version` | Version |

## How it measures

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

Tests:

```bash
python3 -m unittest discover -s linux
(cd app && npm test)
```

## Project layout

```text
app/       desktop window (Electron)
linux/     service, command line tool, packaging
docs/      screenshot and the scripts that make it
.github/   tests and release builds
```

## Contributing

Bug reports and pull requests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE) © Faizan Ahmad
