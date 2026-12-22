'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { newTotals, step } = require('../src/totals');

const battery = { online: false, charging: false, discharging: true, dischargeMw: 18000, chargeMw: 0,
  remainingMwh: 40000, fullMwh: 50000, designMwh: 60000, millivolts: 12000, percent: 80 };

test('battery discharge is counted as energy', () => {
  const t = newTotals(1000, 100);
  step(t, null, { battery }, 1000);
  const now = step(t, 1000, { battery }, 1010);
  assert.strictEqual(now.total_w, 18);
  assert.ok(Math.abs(t.total_wh - 0.05) < 1e-9);
  assert.strictEqual(t.battery_s, 10);
});

test('on mains the CPU and RAM meters are used', () => {
  const t = newTotals(1000, 100);
  const sample = { meters: { RAPL_Package0_PKG: 9000, RAPL_Package0_DRAM: 1000, RAPL_Package0_PP0: 5000 } };
  step(t, null, sample, 1000);
  assert.strictEqual(step(t, 1000, sample, 1002).total_w, 10);
});

test('traffic since boot is counted once and speed only between readings', () => {
  const t = newTotals(1000, 100);
  assert.strictEqual(step(t, null, { net: { Wi: [1000, 100] } }, 1000).net_down_bps, null);
  assert.strictEqual(step(t, 1000, { net: { Wi: [3000, 300] } }, 1002).net_down_bps, 1000);
  assert.deepStrictEqual([t.net_rx, t.net_tx], [3000, 300]);
});

test('memory and graphics are passed on, and missing ones are fine', () => {
  const t = newTotals(1000, 100);
  const now = step(t, null, { ram: { totalKb: 100, freeKb: 40 }, gpus: [{ percent: 7, memUsed: 5 }], gpuNames: 'Card' }, 1000);
  assert.strictEqual(now.ram.used, 60 * 1024);
  assert.deepStrictEqual(now.gpus, [{ name: 'Card', percent: 7, mem_used: 5, mem_total: null }]);
  const empty = step(t, 1000, {}, 1002);
  assert.deepStrictEqual([empty.ram, empty.gpus, empty.total_w], [null, [], null]);
});

test('a long silence is sleep, not energy', () => {
  const t = newTotals(1000, 100);
  step(t, null, { battery }, 1000);
  step(t, 1000, { battery }, 4600);
  assert.deepStrictEqual([t.total_wh, t.sleep_s], [0, 3600]);
});
