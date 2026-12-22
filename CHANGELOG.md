# Changelog

## 1.3.0

**New features** (since 1.1.0)

- CPU, GPU and RAM usage on Linux and Windows, with a 15 minute graph
- Check for updates and install them from the app, on Linux and Windows
- Optional automatic installation
- `wattnet update` command on Linux

**Security**

- Removed the source install script, which made a file in a user-writable folder setuid root
- The background service runs in a much tighter systemd sandbox
- Published energy readings are rounded, and the program list has a size limit
- Command line update and installer verify the checksum as root before installing
- Release builds use pinned actions and fewer permissions

**Fixes**

- "GitHub answered 403" when checking for updates
- Saving the unit price no longer overwrites other settings

**Downloads:** `.deb` for Linux, `setup.exe` for Windows (beta), each with a SHA-256 checksum file.

**Contact:** Faizan Ahmad, [GitHub profile](https://github.com/faizanahmadu67). Questions and bugs: [open an issue](https://github.com/faizanahmadu67/wattnet/issues). Security: [report privately](https://github.com/faizanahmadu67/wattnet/security/advisories/new).

## 1.2.0

- Check for updates and install them from the app, on Linux and Windows
- Optional automatic installation
- `wattnet update` command on Linux
- Fixed: saving the unit price no longer overwrites other settings

## 1.1.0

- Windows app (beta) with installer
- Linux package unchanged apart from the version number

## 1.0.0

First public release, for Linux.

- Desktop dashboard and tray icon
- Background service measuring energy and internet data
- `wattnet` command line tool
- `.deb` package and terminal installer
