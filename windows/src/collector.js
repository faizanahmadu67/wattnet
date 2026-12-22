// Runs sampler.ps1 while the app is open and keeps the totals of this power-on.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { newTotals, step, CHARGER_EFFICIENCY } = require('./totals');

// the full path: a bare name would also be looked for in the app's own folder
const POWERSHELL = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
const INTERVAL = 2;
const SAVE_EVERY = 30;

// continue this power-on's totals after the app was closed and opened again
function load(dir, now, uptime) {
  for (const name of fs.readdirSync(dir)) {
    if (!/^boot-.*\.json$/.test(name)) continue;
    try {
      const saved = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
      if (Math.abs(saved.boot_time - (now - uptime)) < 180) return { ...newTotals(now, uptime), ...saved };
    } catch { /* a damaged file is skipped */ }
  }
  return newTotals(now, uptime);
}

function start(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const totals = load(dir, Date.now() / 1000, os.uptime());
  const file = path.join(dir, `boot-${totals.boot_id}.json`);
  let previous = null, latest = null, saved = 0, buffer = '', child = null, stopped = false;

  const save = () => {
    try {
      fs.writeFileSync(`${file}.tmp`, JSON.stringify(totals));
      fs.renameSync(`${file}.tmp`, file);
    } catch (e) { console.error(e); }
  };

  const take = (line) => {
    let sample;
    try { sample = JSON.parse(line); } catch { return; }
    const now = Date.now() / 1000;
    const current = step(totals, previous, sample, now);
    previous = now;
    latest = { time: now, now: current };
    if (now - saved >= SAVE_EVERY) { save(); saved = now; }
  };

  const run = () => {
    child = spawn(POWERSHELL, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
      '-File', path.join(__dirname, 'sampler.ps1'), '-Interval', String(INTERVAL)], { windowsHide: true });
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (text) => {
      const lines = (buffer + text).split('\n');
      buffer = lines.pop();
      lines.forEach(take);
    });
    child.stderr.on('data', (text) => console.error(String(text)));
    child.on('error', (e) => console.error(e));
    child.on('close', () => { if (!stopped) setTimeout(run, 5000); });
  };
  run();

  return {
    live: () => latest && {
      ...latest, uptime: os.uptime(), interval: INTERVAL, efficiency: CHARGER_EFFICIENCY, totals,
      hardware: { temps: {}, fans: {}, load: [], freq_avg_mhz: os.cpus()[0]?.speed ?? null },
    },
    stop: () => { stopped = true; child.kill(); if (previous !== null) save(); },
  };
}

module.exports = { start };
