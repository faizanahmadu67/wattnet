// The calculations of the window, kept free of
// Electron so that `npm test` can check them.
'use strict';

function calculate(data, rate) {
  const t = data.totals;
  const wh = t.total_wh, tracked = t.tracked_s;
  const avg = tracked ? wh * 3600 / tracked : null;
  // time before the service started (or between samples) can only be estimated
  const missed = t.untracked_start_s + t.gap_s;
  const extra = (avg || 0) * missed / 3600;
  const estimate = wh + extra;
  const wallRatio = t.ac_wh ? t.wall_wh / t.ac_wh : 1;
  const forecast = avg === null ? [] :
    [['1 hour', 1], ['8 hours', 8], ['24 hours', 24], ['30 days (24/7)', 720]].map(([label, hours]) => {
      const units = avg * hours / 1000 * wallRatio;
      return { label, units, cost: units * rate };
    });
  return {
    units: estimate / 1000, estimate, cost: estimate / 1000 * rate,
    measured: wh, extra, missed, avg, forecast,
    wallTotal: t.wall_wh * (1 + (wh ? extra / wh : 0)),
  };
}

// where the energy went, as slices that do not overlap
function breakdown(domainWh) {
  const d = domainWh || {};
  const sum = (prefix) => Object.keys(d).filter((k) => k.startsWith(prefix)).reduce((a, k) => a + d[k], 0);
  const cpu = sum('package'), ram = sum('dram'), slices = [];
  if (cpu) slices.push({ name: 'CPU', wh: cpu });
  if (ram) slices.push({ name: 'RAM', wh: ram });
  if (d.psys && cpu && d.psys - cpu - ram > 0) slices.push({ name: 'Screen, disk, GPU, other', wh: d.psys - cpu - ram });
  return slices;
}

// same interfaces as powerd.py, so loopback, Docker and VPN are not counted
function parseNet(text) {
  let rx = 0, tx = 0;
  for (const line of text.split('\n')) {
    const [name, rest] = line.split(':');
    if (rest === undefined || !/^(en|eth|wl|ww|usb|bnep)/.test(name.trim())) continue;
    const v = rest.trim().split(/\s+/);
    rx += Number(v[0]);
    tx += Number(v[8]);
  }
  return { rx, tx };
}

// internet data over every power-on that counted it, the running one included
function allData(current, finished) {
  const sum = { rx: 0, tx: 0, since: null };
  for (const b of [current, ...finished]) {
    if (b.net_rx === undefined) continue;  // from before traffic was counted
    sum.rx += b.net_rx;
    sum.tx += b.net_tx;
    if (sum.since === null || b.boot_time < sum.since) sum.since = b.boot_time;
  }
  return sum;
}

module.exports = { calculate, breakdown, parseNet, allData };
