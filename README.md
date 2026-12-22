# WattNet

See how much electricity and internet your computer has used since it was switched on.

A small background service collects the readings, and an Electron desktop app (shown as **Power Monitor**) displays them.

## Features

- Live power draw and download/upload speed, with graphs of the last 15 minutes
- Energy used since boot, with a cost estimate from your own electricity rate
- History of earlier boots
- Tray icon with the current readings

## Platform support

| Platform | Status |
|---|---|
| Linux (systemd) | Works. Developed on Ubuntu |
| Windows | Planned |

Power readings come from what your hardware exposes under `/sys` (RAPL, battery, sensors), so they differ between machines.

## Install (Linux)

Needs Python 3, Node.js with npm, and systemd.

```bash
git clone https://github.com/faizanahmadu67/wattnet.git
cd wattnet/app
npm install && npx install-electron
cd ..
bash install.sh
```

`install.sh` asks for your password to set up the `power-monitor` service. Keep the folder where it is afterwards, because the app runs from it.

To remove: `bash uninstall.sh` (history in `/var/lib/power-monitor` is kept).

## Tests

```bash
python3 -m unittest test_powerd
cd app && npm test
```

## License

[MIT](LICENSE)
