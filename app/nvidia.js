// NVIDIA's driver reports usage only through nvidia-smi (Linux; Windows has counters for all vendors).
'use strict';
const fs = require('fs');
const { execFile } = require('child_process');

const QUERY = ['--query-gpu=name,utilization.gpu,memory.used,memory.total', '--format=csv,noheader,nounits'];

function parse(text) {
  const num = (x, scale = 1) => (Number.isFinite(Number(x)) && x !== '' ? Number(x) * scale : null);
  return String(text).split('\n').map((l) => l.split(',').map((x) => x.trim())).filter((c) => c.length === 4 && c[0])
    .map(([name, percent, used, total]) => ({ name, percent: num(percent), mem_used: num(used, 1048576), mem_total: num(total, 1048576) }));
}

// asking a sleeping laptop GPU would wake it and drain the battery
function awake(drm = '/sys/class/drm') {
  try {
    return fs.readdirSync(drm).filter((n) => /^card\d+$/.test(n)).some((card) => {
      try {
        return fs.readFileSync(`${drm}/${card}/device/vendor`, 'utf8').trim() === '0x10de'
          && fs.readFileSync(`${drm}/${card}/device/power/runtime_status`, 'utf8').trim() !== 'suspended';
      } catch { return false; }
    });
  } catch { return false; }
}

function read(done) {
  if (!awake()) { done([]); return; }
  execFile('nvidia-smi', QUERY, { timeout: 4000 }, (error, out) => done(error ? [] : parse(out)));
}

module.exports = { parse, awake, read };
