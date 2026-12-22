'use strict';
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { check, download, INSTALL_SCRIPT } = require('./updater');

(async () => {
  const info = await check('0.0.0', process.platform);
  if (!info.available) throw new Error('no release found for this system');
  const got = await download(info, path.join(os.tmpdir(), 'wattnet-update'));
  console.log('downloaded and verified', info.name, got.sha);
  if (process.platform === 'linux') {
    execFileSync('sudo', ['/bin/sh', '-c', INSTALL_SCRIPT, 'wattnet-update', got.file, got.sha], { stdio: 'inherit' });
    console.log(execFileSync('wattnet', ['version']).toString());
  }
})().catch((e) => { console.error(e); process.exit(1); });
