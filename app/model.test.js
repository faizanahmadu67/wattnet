'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { calculate, breakdown, parseNet, allData } = require('./model');

const totals = { total_wh: 100, tracked_s: 3600, untracked_start_s: 30, gap_s: 6, ac_wh: 80, wall_wh: 100 };

test('estimate adds the untracked time at the average rate', () => {
  const c = calculate({ totals }, 36);
  assert.strictEqual(c.avg, 100);
  assert.strictEqual(c.extra, 1);
  assert.strictEqual(c.estimate, 101);
  assert.ok(Math.abs(c.cost - 3.636) < 1e-9);
  assert.strictEqual(c.forecast[0].units, 0.125);
});

test('nothing tracked yet', () => {
  const c = calculate({ totals: { ...totals, total_wh: 0, tracked_s: 0, ac_wh: 0, wall_wh: 0 } }, 36);
  assert.deepStrictEqual([c.avg, c.estimate, c.forecast, c.wallTotal], [null, 0, [], 0]);
});

test('breakdown slices add up to the platform total', () => {
  const s = breakdown({ psys: 100, package: 40, core: 30, dram: 10 });
  assert.deepStrictEqual(s.map((x) => x.wh), [40, 10, 50]);
});

test('only real network hardware is counted', () => {
  const line = (n) => `  ${n}: 10 1 0 0 0 0 0 0 20 1 0 0 0 0 0 0`;
  assert.deepStrictEqual(parseNet(['head', line('lo'), line('docker0'), line('wlp0s20f3'), line('enp1')].join('\n')), { rx: 20, tx: 40 });
});

test('data is added up over all power-ons, skipping ones without a count', () => {
  const total = allData({ net_rx: 5, net_tx: 1, boot_time: 300 }, [{ net_rx: 10, net_tx: 2, boot_time: 200 }, { boot_time: 100 }]);
  assert.deepStrictEqual(total, { rx: 15, tx: 3, since: 200 });
});
