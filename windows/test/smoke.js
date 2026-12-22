// Runs the real collector on a Windows machine and checks that readings arrive.
'use strict';
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { start } = require('../src/collector');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wattnet-'));
const collector = start(dir);
const began = Date.now();
let first = null;
const timer = setInterval(() => {
  const data = collector.live();
  first = first || data?.time;
  if (data && data.time > first) {
    clearInterval(timer);
    console.log(JSON.stringify(data.now, null, 2));
    assert.ok(data.now.net_interfaces.length > 0, 'no network adapter read');
    assert.strictEqual(typeof data.now.net_down_bps, 'number');
    assert.ok(data.now.ram && data.now.ram.total > 0, 'memory not read');
    assert.ok(Array.isArray(data.now.gpus));
    collector.stop();
    assert.ok(fs.readdirSync(dir).some((n) => n.startsWith('boot-')), 'totals not saved');
    process.exit(0);
  } else if (Date.now() - began > 90000) {
    console.error('no readings within 90 s');
    collector.stop();
    process.exit(1);
  }
}, 500);
