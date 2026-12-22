// Turns raw Windows readings into the same data the Linux service writes.
'use strict';

const MAX_GAP = 30;          // a longer silence means the PC was asleep
const MAX_WATTS = 500;
const CHARGER_EFFICIENCY = 0.88;
const SERIES_STEP = 5;
const SERIES_LEN = 720;

function newTotals(now, uptime) {
  return {
    boot_id: `win-${Math.round(now - uptime)}`, boot_time: now - uptime, tracking_since: now,
    untracked_start_s: uptime, tracked_s: 0, sleep_s: 0, gap_s: 0, sleep_battery_wh: 0,
    total_wh: 0, wall_wh: 0, domain_wh: {}, ac_s: 0, ac_wh: 0, battery_s: 0, battery_wh: 0, charged_wh: 0,
    min_w: null, max_w: null, max_at: null, hours: {}, apps_wh: {}, series: [],
    net_rx: 0, net_tx: 0, net_last: {}, net_hours: {}, net_series: [], usage_series: [],
  };
}

const known = (x) => (x > 0 && x < 0xffffffff ? x : null);  // Windows uses all ones for "unknown"

function battery(b) {
  if (!b) return { ac: null, batteries: [] };
  const status = b.discharging ? 'Discharging' : b.charging ? 'Charging' : 'Not charging';
  const mw = known(b.discharging ? b.dischargeMw : b.chargeMw);
  const wh = (x) => (known(x) === null ? null : x / 1000);
  return {
    ac: b.online,
    batteries: [{
      name: 'BAT0', status, percent: b.percent, watts: mw === null ? null : mw / 1000, volts: wh(b.millivolts),
      now_wh: wh(b.remainingMwh), full_wh: wh(b.fullMwh), design_wh: wh(b.designMwh), cycles: null, charge_limit: null,
    }],
  };
}

function domains(meters) {
  const out = {};
  for (const [name, mw] of Object.entries(meters || {})) {
    const key = /_PKG$/i.test(name) ? 'package' : /_DRAM$/i.test(name) ? 'dram' : null;
    const watts = mw / 1000;
    if (key && watts > 0 && watts <= MAX_WATTS) out[key] = (out[key] || 0) + watts;
  }
  return out;
}

function memory(r) {
  if (!r || !(r.totalKb > 0)) return null;
  return {
    used: (r.totalKb - r.freeKb) * 1024, total: r.totalKb * 1024,
    swap_used: Math.max(r.pageTotalKb - r.pageFreeKb, 0) * 1024 || 0, swap_total: (r.pageTotalKb || 0) * 1024,
  };
}

// Windows does not tie the counters to card names, so names are used only when the numbers match
function graphics(cards, names) {
  const list = [].concat(cards || []).filter((c) => c);
  const known = [].concat(names || []).filter((n) => n);
  return list.map((c, i) => ({
    name: list.length === known.length ? known[i] : `Graphics ${i + 1}`,
    percent: c.percent, mem_used: c.memUsed, mem_total: null,
  }));
}

function systemPower(watts, batteries) {
  const draining = batteries.filter((b) => b.status === 'Discharging' && b.watts);
  if (draining.length) return [draining.reduce((a, b) => a + b.watts, 0), 'battery sensor (measured)'];
  const parts = Object.values(watts);
  if (parts.length) return [parts.reduce((a, b) => a + b, 0), 'CPU + RAM only (screen, disk etc. NOT included)'];
  return [null, 'no power sensor available on this PC'];
}

const hourKey = (now) => {
  const d = new Date(now * 1000);
  const two = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:00`;
};
const push = (series, row) => (series.length && row[0] - series[series.length - 1][0] < SERIES_STEP
  ? series : [...series, row].slice(-SERIES_LEN));

// Adds one reading to the totals and returns the "now" part. `previous` is the time of the last one.
function step(t, previous, sample, now) {
  const { ac, batteries } = battery(sample.battery);
  const watts = domains(sample.meters);
  const [total, source] = systemPower(watts, batteries);
  const dt = previous === null ? null : now - previous;
  const awake = dt !== null && dt > 0 && dt <= MAX_GAP;

  let rx = 0, tx = 0, liveRx = 0, liveTx = 0;
  for (const [name, [got, sent]] of Object.entries(sample.net || {})) {
    const last = t.net_last[name];
    const [oldRx, oldTx] = last || [0, 0];
    const down = got >= oldRx ? got - oldRx : got, up = sent >= oldTx ? sent - oldTx : sent;
    rx += down;
    tx += up;
    if (last) { liveRx += down; liveTx += up; }
    t.net_last[name] = [got, sent];
  }
  t.net_rx += rx;
  t.net_tx += tx;
  const hour = hourKey(now);
  if (liveRx || liveTx) {
    const [a, b] = t.net_hours[hour] || [0, 0];
    t.net_hours[hour] = [a + liveRx, b + liveTx];
  }

  const current = {
    ac, batteries, domain_w: watts, total_w: total, wall_w: null, source, cpu_percent: sample.cpu,
    apps_w: {}, ram: memory(sample.ram), gpus: graphics(sample.gpus, sample.gpuNames), net_down_bps: null, net_up_bps: null, net_interfaces: Object.keys(sample.net || {}).sort(),
  };
  if (dt !== null && dt > MAX_GAP) t.sleep_s += dt;
  if (!awake) return current;

  const busiest = Math.max(0, ...current.gpus.map((g) => g.percent || 0));
  const ramPercent = current.ram ? 100 * current.ram.used / current.ram.total : 0;
  t.usage_series = push(t.usage_series, [Math.round(now), current.cpu_percent || 0, busiest, ramPercent]);
  current.net_down_bps = liveRx / dt;
  current.net_up_bps = liveTx / dt;
  t.net_series = push(t.net_series, [Math.round(now), Math.round(liveRx / dt), Math.round(liveTx / dt)]);
  for (const [name, w] of Object.entries(watts)) t.domain_wh[name] = (t.domain_wh[name] || 0) + w * dt / 3600;
  if (total === null) { t.gap_s += dt; return current; }

  const wh = total * dt / 3600;
  const charging = batteries.reduce((a, b) => a + (b.status === 'Charging' ? b.watts || 0 : 0), 0);
  const onBattery = ac === false || source.startsWith('battery');
  const wall = onBattery ? 0 : (total + charging) / CHARGER_EFFICIENCY;
  current.wall_w = wall;
  t.tracked_s += dt;
  t.total_wh += wh;
  t.wall_wh += wall * dt / 3600;
  t.charged_wh += charging * dt / 3600;
  const side = onBattery ? 'battery' : 'ac';
  t[`${side}_s`] += dt;
  t[`${side}_wh`] += wh;
  if (t.min_w === null || total < t.min_w) t.min_w = total;
  if (t.max_w === null || total > t.max_w) { t.max_w = total; t.max_at = now; }
  t.hours[hour] = (t.hours[hour] || 0) + wh;
  t.series = push(t.series, [Math.round(now), Math.round(total * 100) / 100, Math.round((watts.package || 0) * 100) / 100]);
  return current;
}

module.exports = { newTotals, step, CHARGER_EFFICIENCY };
