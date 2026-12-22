'use strict';
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { newer, check, download } = require('./updater');

const base = 'https://github.com/faizanahmadu67/wattnet/releases/download/v1.3.0/';
const release = (names, from = base) => ({ tag_name: 'v1.3.0', assets: names.map((name) => ({ name, browser_download_url: from + name })) });
const files = ['wattnet_1.3.0_amd64.deb', 'SHA256SUMS-linux.txt', 'wattnet_1.3.0_setup.exe', 'SHA256SUMS-windows.txt'];
const answer = (body) => async () => ({ ok: true, json: async () => body });

test('versions are compared as numbers', () => {
  assert.ok(newer('1.10.0', '1.9.0'));
  assert.ok(!newer('1.2.0', '1.2.0'));
  assert.ok(!newer('1.1.9', '1.2.0'));
});

test('each system gets its own file', async () => {
  assert.strictEqual((await check('1.2.0', 'linux', answer(release(files)))).name, files[0]);
  assert.strictEqual((await check('1.2.0', 'win32', answer(release(files)))).name, files[2]);
});

test('nothing is offered when up to date or while files are still missing', async () => {
  assert.strictEqual((await check('1.3.0', 'linux', answer(release(files)))).available, false);
  assert.strictEqual((await check('1.2.0', 'win32', answer(release(files.slice(0, 2))))).available, false);
});

test('a download from anywhere else is refused', async () => {
  await assert.rejects(check('1.2.0', 'linux', answer(release(files, 'https://example.com/'))), /Unexpected/);
});

test('a file that does not match its checksum is deleted', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wattnet-test-'));
  const body = Buffer.from('package');
  const good = crypto.createHash('sha256').update(body).digest('hex');
  const fetcher = (sum) => async (url) => ({
    ok: true, headers: new Map(), text: async () => `${sum}  a.deb\n`, body: (async function* () { yield body; }()),
  });
  const info = { name: 'a.deb', url: 'u', sumsUrl: 's' };
  assert.strictEqual((await download(info, dir, undefined, fetcher(good))).sha, good);
  await assert.rejects(download(info, dir, undefined, fetcher('0'.repeat(64))), /checksum/);
  assert.ok(!fs.existsSync(path.join(dir, 'a.deb')));
  fs.rmSync(dir, { recursive: true });
});
