# Security

## Reporting a problem

Please report security problems privately with [Report a vulnerability](https://github.com/faizanahmadu67/wattnet/security/advisories/new), not in a public issue.

## What runs with higher rights

- On Linux a service runs as root, with no network and a restricted systemd sandbox, because only root can read the CPU energy counters. It publishes rounded values that every local user can read, including totals of CPU energy per program name.
- Installing an update asks for your password on Linux. The file is checked against the release checksum in a folder only root can write.

## Limits

- Updates are not code signed. The checksum comes from the same GitHub release, so it protects against damaged or swapped downloads, not against someone who takes over the publishing account.
- The Windows installer is not code signed.
