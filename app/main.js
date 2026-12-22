'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { app, BrowserWindow, ipcMain, Menu, Tray, nativeImage, Notification } = require('electron');
const updater = require('./updater');
const nvidia = require('./nvidia');
const { calculate, breakdown, parseNet, allData } = require('./model');

const WINDOWS = process.platform === 'win32';
const arg = (name, fallback) => app.commandLine.getSwitchValue(name) || fallback;
const LIVE = arg('live', '/run/wattnet/live.json');
const STATE = arg('state-dir', WINDOWS ? path.join(app.getPath('userData'), 'history') : '/var/lib/wattnet');
const SHOT = arg('shot', '');          // save a picture of the window and quit
const CONFIG = path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'wattnet.json');

const load = (file) => {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
};
// Linux has a system service that writes LIVE; on Windows the app collects the readings itself
let collector = null;
let nvidiaGpus = [];
function readLive() {
  const data = collector ? collector.live() : load(LIVE);
  if (data && !WINDOWS && nvidiaGpus.length) data.now = { ...data.now, gpus: [...(data.now.gpus || []), ...nvidiaGpus] };
  return data;
}
// highest of all cards, for the graph
const busiest = (now) => Math.max(0, ...(now?.gpus || []).map((g) => g.percent || 0));
const ramPercent = (now) => (now?.ram?.total ? 100 * now.ram.used / now.ram.total : 0);
const usage = (now) => [now?.cpu_percent || 0, busiest(now), ramPercent(now)];
const settings = () => ({ rate: 0, autoCheck: true, autoInstall: false, ...load(CONFIG) });
const rate = () => Number(settings().rate) || 0;
function saveSettings(change) {
  fs.mkdirSync(path.dirname(CONFIG), { recursive: true });
  fs.writeFileSync(CONFIG, JSON.stringify({ ...settings(), ...change }));
}

// finished boots change rarely: parse a file again only when it was modified
const cache = new Map();
function history(currentBoot) {
  let names = [];
  try { names = fs.readdirSync(STATE).filter((n) => /^boot-.*\.json$/.test(n)); } catch { return []; }
  const out = [];
  for (const name of names) {
    const file = path.join(STATE, name);
    let mtime;
    try { mtime = fs.statSync(file).mtimeMs; } catch { continue; }
    if (cache.get(file)?.mtime !== mtime) {
      const h = load(file);
      cache.set(file, {
        mtime,
        row: h && {
          boot_id: h.boot_id, boot_time: h.boot_time, tracked_s: h.tracked_s, wh: h.total_wh,
          rx: h.net_rx ?? null, tx: h.net_tx ?? null, net_rx: h.net_rx, net_tx: h.net_tx,
        },
      });
    }
    const { row } = cache.get(file);
    if (row && row.boot_id !== currentBoot) out.push(row);
  }
  return out.sort((a, b) => b.boot_time - a.boot_time);
}

// one sample a second for the live graphs, taken here so it goes on while the window is hidden
const WINDOW_S = 15 * 60;
const samples = [];  // [time, watts, cpu watts, download B/s, upload B/s]
let previous = null;
function sample() {
  if (WINDOWS) {
    const d = readLive();
    if (!d) return;
    samples.push([Date.now() / 1000, d.now.total_w || 0, d.now.domain_w.package || 0,
      d.now.net_down_bps || 0, d.now.net_up_bps || 0, ...usage(d.now)]);
    while (samples.length && samples[0][0] < Date.now() / 1000 - WINDOW_S) samples.shift();
    return;
  }
  let net = null;
  try { net = { ...parseNet(fs.readFileSync('/proc/net/dev', 'utf8')), at: process.hrtime.bigint() }; } catch { return; }
  const data = readLive();
  const now = data && Date.now() / 1000 - data.time < 10 ? data.now : null;
  if (previous) {
    const seconds = Number(net.at - previous.at) / 1e9;
    samples.push([Date.now() / 1000, now?.total_w || 0, now?.domain_w?.package || 0,
      Math.max(net.rx - previous.rx, 0) / seconds, Math.max(net.tx - previous.tx, 0) / seconds, ...usage(now)]);
    while (samples.length && samples[0][0] < Date.now() / 1000 - WINDOW_S) samples.shift();
  }
  previous = net;
}

// fill the graphs from the service's 5-second history, so they are not empty after opening
function seed() {
  const t = readLive()?.totals;
  if (!t) return;
  const from = Date.now() / 1000 - WINDOW_S;
  const net = t.net_series || [];
  const use = t.usage_series || [];
  let i = 0, u = 0;
  const power = new Map(t.series.map(([time, watts, cpu]) => [time, [watts, cpu]]));
  const times = [...new Set([...power.keys(), ...use.map((r) => r[0])])].sort((a, b) => a - b);
  for (const time of times) {
    const [watts, cpu] = power.get(time) || [0, 0];
    if (time < from) continue;
    while (i + 1 < net.length && net[i + 1][0] <= time) i += 1;
    const n = net[i] && Math.abs(net[i][0] - time) <= 10 ? net[i] : [0, 0, 0];
    while (u + 1 < use.length && use[u + 1][0] <= time) u += 1;
    const load = use[u] && Math.abs(use[u][0] - time) <= 10 ? use[u].slice(1) : [null, null, null];
    samples.push([time, watts, cpu, n[1], n[2], ...load]);
  }
}

// updates: idle, checking, current, available, downloading, installing or error
let update = { status: 'idle' };
let found = null;       // the release that can be installed
let announced = '';     // notify and auto-install once per version
const updateState = () => ({ ...update, installed: app.getVersion(), ...settings() });
const busy = () => ['checking', 'downloading', 'installing'].includes(update.status);

async function checkForUpdate() {
  if (busy()) return;
  update = { status: 'checking' };
  try {
    const info = await updater.check(app.getVersion(), process.platform);
    found = info.available ? info : null;
    update = found ? { status: 'available', version: found.version } : { status: 'current' };
  } catch (e) {
    update = { status: 'error', message: `Could not check for updates: ${e.message}` };
    return;
  }
  if (!found || announced === found.version) return;
  announced = found.version;
  if (settings().autoInstall) await installUpdate();
  else if (Notification.isSupported()) {
    new Notification({ title: `WattNet ${found.version} is available`, body: 'Open WattNet to install it.' }).show();
  }
}

async function installUpdate() {
  if (!found || busy()) return;
  const { version } = found;
  update = { status: 'downloading', version, progress: 0 };
  try {
    const file = await updater.download(found, path.join(app.getPath('userData'), 'update'), (progress) => { update.progress = progress; });
    update = { status: 'installing', version };
    await updater.install(process.platform, file);
    // the Windows installer starts the new version itself
    if (!WINDOWS) app.relaunch({ execPath: '/opt/wattnet/wattnet', args: [] });
    app.quit();
  } catch (e) {
    update = { status: 'error', version, message: `Update failed: ${e.message}` };
  }
}

// only an installed app can replace itself
ipcMain.handle('update-check', () => (app.isPackaged ? checkForUpdate() : undefined));
ipcMain.handle('update-install', () => (app.isPackaged ? installUpdate() : undefined));
ipcMain.handle('update-setting', (_event, name, value) => {
  if (name === 'autoCheck' || name === 'autoInstall') saveSettings({ [name]: Boolean(value) });
});

ipcMain.handle('read', () => {
  const data = readLive();
  if (!data) return { data: null, rate: rate(), platform: process.platform, update: updateState() };
  const finished = history(data.totals.boot_id);
  return {
    data, samples, rate: rate(), platform: process.platform, update: updateState(), age: Date.now() / 1000 - data.time,
    calc: calculate(data, rate()), slices: breakdown(data.totals.domain_wh),
    history: finished.slice(0, 15), allData: allData(data.totals, finished),
  };
});

ipcMain.handle('rate', (_event, value) => {
  const n = Number(value);
  if (!(n >= 0 && n <= 1000)) return;
  saveSettings({ rate: n });
});

if (!SHOT && !app.requestSingleInstanceLock()) app.quit();

let quitting = false;
let tray = null;  // kept here, or it would be garbage collected and vanish
app.on('before-quit', () => { quitting = true; });

const short = (n) => n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB/s` : `${(n / 1e3).toFixed(0)} KB/s`;
function makeTray(show) {
  tray = new Tray(nativeImage.createFromPath(path.join(__dirname, 'icon.png')));
  const update = () => {
    const s = samples[samples.length - 1];
    const text = s ? `${s[1].toFixed(1)} W   ↓ ${short(s[3])}   ↑ ${short(s[4])}` : 'Reading…';
    tray.setToolTip(`WattNet: ${text}`);
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: text, enabled: false },
      { type: 'separator' },
      { label: 'Open WattNet', click: show },
      found
        ? { label: `Install update ${found.version}`, click: () => { show(); installUpdate(); } }
        : { label: 'Check for updates', click: () => { show(); checkForUpdate(); }, enabled: app.isPackaged },
      { label: WINDOWS ? 'Quit (stops counting)' : 'Quit (monitoring continues)', click: () => app.quit() },
    ]));
  };
  tray.on('click', show);
  update();
  setInterval(update, 2000);
}

app.whenReady().then(() => {
  if (WINDOWS && !process.argv.some((a) => a.startsWith('--live='))) {
    const source = app.isPackaged ? path.join(process.resourcesPath, 'windows') : path.join(__dirname, '..', 'windows', 'src');
    collector = require(path.join(source, 'collector')).start(STATE);
    app.on('will-quit', () => collector.stop());
  }
  // start with Windows, in the tray, so that energy is counted from power on
  if (WINDOWS && app.isPackaged && !SHOT) app.setLoginItemSettings({ openAtLogin: true, args: ['--hidden'] });
  const win = new BrowserWindow({
    width: SHOT ? 2360 : 1180, height: SHOT ? 3800 : 820, useContentSize: Boolean(SHOT), enableLargerThanScreen: true, minWidth: 720, minHeight: 560,
    title: 'WattNet', backgroundColor: '#0b1020', autoHideMenuBar: true,
    show: !SHOT && !process.argv.includes('--hidden'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'), offscreen: Boolean(SHOT),
      contextIsolation: true, sandbox: true, nodeIntegration: false,
    },
  });
  win.removeMenu();
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.on('console-message', (e) => { if (SHOT) console.log('page:', e.message); });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  const show = () => { win.show(); win.restore(); win.focus(); };
  app.on('second-instance', show);
  if (!WINDOWS && !SHOT) {
    const poll = () => nvidia.read((gpus) => { nvidiaGpus = gpus; });
    poll();
    // only while someone is looking
    setInterval(() => { if (win.isVisible()) poll(); }, 3000);
  }
  seed();
  sample();
  setInterval(sample, 1000);
  if (!SHOT) {
    // some desktops have no tray; the window still works without it
    try { makeTray(show); } catch (e) { console.error(e); }
    // the close button only hides the window
    win.on('close', (e) => { if (!quitting) { e.preventDefault(); win.hide(); } });
  }
  if (!SHOT && app.isPackaged) {
    const auto = () => { if (settings().autoCheck) checkForUpdate(); };
    setTimeout(auto, 10_000);
    setInterval(auto, 6 * 3600 * 1000);
  }
  if (SHOT) {
    win.webContents.on('dom-ready', () => win.webContents.insertCSS('::-webkit-scrollbar { display: none }'));
    win.webContents.once('did-finish-load', () => setTimeout(async () => {
      win.webContents.setZoomFactor(2);  // twice the pixels, for a sharp picture
      await new Promise((done) => setTimeout(done, 500));
      const height = await win.webContents.executeJavaScript('Math.ceil(document.querySelector("main").getBoundingClientRect().bottom) + 22');
      win.setContentSize(2360, height * 2);
      await new Promise((done) => setTimeout(done, 1500));
      fs.writeFileSync(SHOT, (await win.webContents.capturePage()).toPNG());
      app.quit();
    }, 1500));
  }
});

app.on('window-all-closed', () => app.quit());
