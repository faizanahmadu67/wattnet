'use strict';
const $ = (id) => document.getElementById(id);
const COLOR = { amber: '#f5a524', green: '#2fce8a', red: '#ff6b6b', blue: '#4ea1ff', violet: '#a98bff', line: '#232c48' };

const val = (x, unit = '', digits = 1) => (x === null || x === undefined) ? '—' :
  `${x.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })} ${unit}`.trim();
function bytes(n) {
  if (n === null || n === undefined) return '—';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  while (n >= 1000 && i < units.length - 1) { n /= 1000; i += 1; }
  return `${n.toFixed(i ? (n < 10 ? 2 : 1) : 0)} ${units[i]}`;
}
const speed = (n) => (n === null || n === undefined) ? '—' : `${bytes(n)}/s`;
function dur(s) {
  const m = Math.floor(s / 60);
  return m >= 60 ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m` : `${m}m ${String(Math.floor(s % 60)).padStart(2, '0')}s`;
}
const when = (t) => new Date(t * 1000).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });

// all text goes in through textContent: program names come from the system
function el(tag, props = {}, parent) {
  const node = document.createElement(tag);
  Object.assign(node, props);
  if (parent) parent.append(node);
  return node;
}
function svg(tag, attrs, parent, text) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  if (text !== undefined) node.textContent = text;
  parent.append(node);
  return node;
}
function table(id, rows, head) {
  const t = $(id);
  t.replaceChildren();
  if (head) { const tr = el('tr', {}, t); head.forEach((c) => el('th', { textContent: c }, tr)); }
  if (!rows.length) el('td', { textContent: 'No data yet' }, el('tr', {}, t));
  for (const row of rows) { const tr = el('tr', {}, t); row.forEach((c) => el('td', { textContent: c }, tr)); }
}

function frame(id) {
  const node = $(id);
  node.replaceChildren();
  return { node, w: node.clientWidth, h: node.clientHeight };
}
function grid(g, top, format) {
  for (const f of [0, 0.5, 1]) {
    const y = 8 + (g.h - 26) * (1 - f);
    svg('line', { x1: 52, x2: g.w, y1: y, y2: y, stroke: COLOR.line }, g.node);
    svg('text', { x: 0, y: y + 3 }, g.node, format(top * f));
  }
}

// the time axis always covers the last 15 minutes, ending now
const WINDOW_S = 15 * 60;
function lines(id, series, columns, format, floor) {
  const g = frame(id);
  const top = Math.max(floor, ...series.flatMap((p) => columns.map(([c]) => p[c]))) * 1.15;
  grid(g, top, format);
  if (series.length < 2) return;
  const span = WINDOW_S, start = series[series.length - 1][0] - span;
  const x = (time) => 52 + Math.max(time - start, 0) / span * (g.w - 52);
  for (const [column, color] of columns) {
    const points = series.map((p) => `${x(p[0])},${8 + (g.h - 26) * (1 - p[column] / top)}`).join(' ');
    svg('polygon', { points: `${x(series[0][0])},${g.h - 18} ${points} ${g.w},${g.h - 18}`, fill: color, opacity: 0.12 }, g.node);
    svg('polyline', { points, fill: 'none', stroke: color, 'stroke-width': 2 }, g.node);
  }
  svg('text', { x: 52, y: g.h - 3 }, g.node, '15 min ago');
  svg('text', { x: g.w, y: g.h - 3, 'text-anchor': 'end' }, g.node, 'now');
}

function bars(id, rows, colors, format) {
  const g = frame(id);
  const top = Math.max(1e-9, ...rows.flatMap((r) => r.values)) * 1.1;
  grid(g, top, format);
  const slot = (g.w - 52) / Math.max(rows.length, 12);
  rows.forEach((r, i) => {
    const x = 52 + i * slot, width = Math.min(slot * 0.7 / r.values.length, 28);
    r.values.forEach((v, j) => {
      const height = (g.h - 26) * v / top;
      const rect = svg('rect', { x: x + j * width, y: g.h - 18 - height, width: Math.max(width - 1, 1), height, rx: 2, fill: colors[j] }, g.node);
      svg('title', {}, rect, `${r.hour}  ${format(v)}`);
    });
    if (i % Math.ceil(rows.length / 8 || 1) === 0) svg('text', { x, y: g.h - 3 }, g.node, r.hour.slice(11, 16));
  });
}

function donut(id, legendId, slices, centre, format) {
  const node = $(id), legend = $(legendId);
  node.replaceChildren();
  legend.replaceChildren();
  const total = slices.reduce((a, s) => a + s.value, 0);
  const length = 2 * Math.PI * 46;
  svg('circle', { cx: 60, cy: 60, r: 46, fill: 'none', stroke: COLOR.line, 'stroke-width': 16 }, node);
  let used = 0;
  slices.forEach((s) => {
    const share = total ? s.value / total : 0;
    svg('circle', {
      cx: 60, cy: 60, r: 46, fill: 'none', stroke: COLOR[s.color], 'stroke-width': 16,
      'stroke-dasharray': `${share * length} ${length}`, 'stroke-dashoffset': -used * length, transform: 'rotate(-90 60 60)',
    }, node);
    used += share;
    const li = el('li', {}, legend);
    el('i', { className: `c-${s.color}` }, li);
    li.append(`${s.name}: ${format(s.value)} (${Math.round(share * 100)}%)`);
  });
  svg('text', { x: 60, y: 65, 'text-anchor': 'middle', class: 'center' }, node, centre);
}

// add up the samples of the last 15 minutes; a gap (sleep) counts for at most 10 seconds
function recentTotals(samples) {
  const sum = { wh: 0, cpu: 0, rx: 0, tx: 0 };
  for (let i = 1; i < samples.length; i += 1) {
    const [time, watts, cpu, down, up] = samples[i];
    const dt = Math.min(time - samples[i - 1][0], 10);
    sum.wh += watts * dt / 3600;
    sum.cpu += cpu * dt / 3600;
    sum.rx += down * dt;
    sum.tx += up * dt;
  }
  return sum;
}

function usage(now) {
  const box = $('usage');
  box.replaceChildren();
  const row = (name, percent, detail) => {
    const head = el('div', { className: 'meter-head' }, box);
    el('span', { textContent: name }, head);
    el('b', { textContent: detail }, head);
    const bar = el('div', { className: 'bar' }, box);
    const fill = svg('svg', {}, bar);
    svg('rect', { width: `${Math.min(Math.max(percent || 0, 0), 100)}%`, height: '100%', fill: percent > 90 ? COLOR.red : COLOR.green }, fill);
  };
  row('CPU', now.cpu_percent, val(now.cpu_percent, '%', 0));
  const r = now.ram;
  if (r?.total) row('RAM', 100 * r.used / r.total, `${bytes(r.used)} of ${bytes(r.total)}`);
  if (r?.swap_total) row('Swap', 100 * r.swap_used / r.swap_total, `${bytes(r.swap_used)} of ${bytes(r.swap_total)}`);
  for (const g of now.gpus || []) {
    const memory = g.mem_used === null || g.mem_used === undefined ? '' : `  •  ${bytes(g.mem_used)}${g.mem_total ? ` of ${bytes(g.mem_total)}` : ''}`;
    row(g.name, g.percent, `${val(g.percent, '%', 0)}${memory}`);
  }
  if (!(now.gpus || []).length) el('p', { className: 'dim', textContent: 'No graphics usage reported on this computer.' }, box);
}

function battery(now) {
  const box = $('battery');
  box.replaceChildren();
  const charger = { true: 'Charger connected', false: 'On battery', null: 'Charger unknown' }[now.ac ?? null];
  if (!now.batteries?.length) { el('p', { className: 'dim', textContent: `No battery. ${charger}` }, box); return; }
  for (const b of now.batteries) {
    el('div', { className: 'battery-top', textContent: val(b.percent, '%', 0) }, box);
    const bar = el('div', { className: 'bar' }, box);
    const fill = svg('svg', {}, bar);
    svg('rect', { width: `${Math.min(b.percent || 0, 100)}%`, height: '100%', fill: b.percent < 20 ? COLOR.red : COLOR.green }, fill);
    let left = null;
    if (b.watts && b.status === 'Discharging' && b.now_wh !== null) left = b.now_wh / b.watts * 3600;
    else if (b.watts && b.status === 'Charging' && b.full_wh) left = Math.max(b.full_wh * (b.charge_limit || 100) / 100 - b.now_wh, 0) / b.watts * 3600;
    const t = el('table', {}, box);
    t.id = `bat-${b.name}`;
    table(t.id, [
      ['Status', `${b.status}, ${charger.toLowerCase()}`], ['Power in/out', val(b.watts, 'W')],
      ['Energy now / full', `${val(b.now_wh)} / ${val(b.full_wh, 'Wh')}`],
      ['Health', val(b.full_wh && b.design_wh ? 100 * b.full_wh / b.design_wh : null, '%', 0)],
      ['Charge cycles', val(b.cycles, '', 0)], ['Charge limit', val(b.charge_limit, '%', 0)],
      ['Voltage', val(b.volts, 'V', 2)], ['Time left / to limit', left === null ? '—' : dur(left)],
    ]);
  }
}

function updates(u) {
  const text = {
    idle: '', checking: 'Checking…', current: 'You have the latest version.',
    available: `Version ${u.version} is available.`, downloading: `Downloading ${u.version}: ${u.progress}%`,
    installing: `Installing ${u.version}…`, error: u.message,
  }[u.status];
  $('version').textContent = `Version ${u.installed}`;
  if ($('update-text').textContent !== text) $('update-text').textContent = text;
  $('updates').classList.toggle('new', u.status === 'available');
  $('update-install').hidden = !(u.status === 'available' || (u.status === 'error' && u.version));
  $('update-check').disabled = ['checking', 'downloading', 'installing'].includes(u.status);
  $('autoCheck').checked = u.autoCheck;
  $('autoInstall').checked = u.autoInstall;
}

let last = null;
function draw() {
  if (!last) return;
  updates(last.update);
  const { data, calc, rate, age, slices, history, samples, allData, platform } = last;
  const windows = platform === 'win32';
  if (document.activeElement !== $('rate')) $('rate').value = rate;
  if (!data) {
    $('status').textContent = windows ? 'Starting…' : 'No data: the service is not running. Run: sudo systemctl start wattnet';
    return;
  }
  const { now, totals: t, hardware: hw } = data;
  $('status').textContent = age > 30 ? (windows ? 'Data is old.' : 'Data is old. Check: sudo systemctl status wattnet') : `Live • ${now.source}`;

  $('units').textContent = calc.units.toFixed(4);
  $('units-sub').textContent = `${val(calc.estimate, 'Wh', 2)} (measured ${val(calc.measured, '', 1)} + estimated ${val(calc.extra, '', 1)})`;
  $('cost').textContent = `Rs ${val(calc.cost, '', 2)}`;
  $('cost-sub').textContent = `average ${val(calc.avg, 'W')}`;
  $('watts').textContent = val(now.total_w, 'W');
  $('watts-sub').textContent = `wall socket ≈ ${val(now.wall_w, 'W')}`;
  const counted = t.net_rx !== undefined;  // false while the old service is still running
  const live = samples[samples.length - 1];
  $('down').textContent = speed(live?.[3]);
  $('down-sub').textContent = counted ? `${bytes(t.net_rx)} since power on` : 'not counted yet';
  $('up').textContent = speed(live?.[4]);
  $('up-sub').textContent = counted ? `${bytes(t.net_tx)} since power on` : 'not counted yet';

  lines('power-graph', samples, [[1, COLOR.amber], [2, COLOR.blue]], (v) => `${v.toFixed(0)} W`, 10);
  lines('net-graph', samples, [[3, COLOR.blue], [4, COLOR.violet]], speed, 1000);

  const recentSum = recentTotals(samples);
  donut('donut', 'donut-legend', [
    { name: 'CPU', value: recentSum.cpu, color: 'blue' },
    { name: 'Screen, RAM, disk, other', value: Math.max(recentSum.wh - recentSum.cpu, 0), color: 'amber' },
  ], `${recentSum.wh.toFixed(2)} Wh`, (v) => `${v.toFixed(3)} Wh`);
  donut('data-donut', 'data-legend', [{ name: 'Download', value: allData.rx, color: 'blue' }, { name: 'Upload', value: allData.tx, color: 'violet' }],
    bytes(allData.rx + allData.tx), bytes);
  $('donut-total').textContent = `Since power on: ${val(calc.measured, 'Wh', 2)} (${slices.map((x) => `${x.name.split(',')[0]} ${x.wh.toFixed(1)}`).join(', ')})`;
  $('data-total').textContent = allData.since === null ? '' : `Counted since ${when(allData.since)}. Wi-Fi, LAN cable and tethering.`;
  battery(now);
  usage(now);
  lines('usage-graph', samples.filter((s) => s[5] !== null), [[5, COLOR.green], [6, COLOR.violet], [7, COLOR.blue]], (v) => `${v.toFixed(0)}%`, 87);

  const recent = (o) => Object.entries(o || {}).sort().slice(-24);
  bars('hours-graph', recent(t.hours).map(([hour, wh]) => ({ hour, values: [wh] })), [COLOR.amber], (v) => `${v.toFixed(0)} Wh`);
  bars('data-hours-graph', recent(t.net_hours).map(([hour, v]) => ({ hour, values: v })), [COLOR.blue, COLOR.violet], bytes);

  table('since', [
    ['Powered on at', when(t.boot_time)], ['Uptime', dur(data.uptime)], ['Tracking since', when(t.tracking_since)],
    ['Tracked time', dur(t.tracked_s)], ['Not tracked (estimated)', dur(calc.missed)], ['Sleep time', dur(t.sleep_s)],
    ['Lowest', val(t.min_w, 'W')], ['Highest', val(t.max_w, 'W') + (t.max_at ? ` at ${when(t.max_at).slice(-5)}` : '')],
    ['On charger', `${dur(t.ac_s)}  •  ${val(t.ac_wh, 'Wh', 2)}`], ['On battery', `${dur(t.battery_s)}  •  ${val(t.battery_wh, 'Wh', 2)}`],
    ['Battery used in sleep', val(t.sleep_battery_wh, 'Wh', 2)], ['Put into battery', val(t.charged_wh, 'Wh', 2)],
    ['Wall socket total ≈', val(calc.wallTotal, 'Wh', 2)],
  ]);
  table('forecast', calc.forecast.map((f) => [f.label, val(f.units, 'units', 3), `Rs ${val(f.cost, '', 2)}`]));
  table('apps', Object.entries(t.apps_wh).sort((a, b) => b[1] - a[1]).slice(0, 12)
    .map(([name, wh]) => [name, val(now.apps_w?.[name] || 0, 'W', 2), val(wh, 'Wh', 3)]), ['Program', 'Now', 'Total']);
  table('hardware', [
    ['CPU load', val(now.cpu_percent, '%')], ['Load average', hw.load.join(' ')],
    ['Clock average / highest', `${val(hw.freq_avg_mhz, '', 0)} / ${val(hw.freq_max_mhz, 'MHz', 0)}`],
    ['Power profile', hw.profile || '—'], ['Governor', hw.governor || '—'],
    ['CPU limit long / short', `${val(hw.limit_long_w, '', 0)} / ${val(hw.limit_short_w, 'W', 0)}`],
    ['Overheat slowdowns', val(hw.throttles, '', 0)], ['Screen brightness', val(hw.brightness, '%', 0)],
    ['Network', (now.net_interfaces || []).join(', ') || '—'],
    ...Object.entries(hw.fans).map(([k, v]) => [`Fan ${k}`, val(v, 'RPM', 0)]),
    ...Object.entries(hw.temps).map(([k, v]) => [k, val(v, '°C', 0)]),
  ]);
  table('history', history.map((h) => [when(h.boot_time), dur(h.tracked_s), val(h.wh, '', 1), val(h.wh / 1000, '', 3),
    h.rx === null ? '—' : bytes(h.rx + h.tx)]), ['Power on', 'Tracked', 'Wh', 'Units', 'Data']);
}

async function refresh() {
  try { last = await window.monitor.read(); draw(); } catch (e) { console.error(e); $('status').textContent = 'Could not read the data.'; }
}
$('rate').addEventListener('change', async (e) => { await window.monitor.setRate(e.target.value); refresh(); });
$('update-check').addEventListener('click', async () => { await window.monitor.checkUpdate(); refresh(); });
$('update-install').addEventListener('click', () => window.monitor.installUpdate());
for (const name of ['autoCheck', 'autoInstall']) {
  $(name).addEventListener('change', async (e) => { await window.monitor.setUpdateSetting(name, e.target.checked); refresh(); });
}
window.addEventListener('resize', draw);
refresh();
setInterval(() => { if (!document.hidden) refresh(); }, 1000);
document.addEventListener('visibilitychange', refresh);
