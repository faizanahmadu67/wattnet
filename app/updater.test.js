'use strict';
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { newer, check, download } = require('./updater');

const answer = (text, status = 200) => async () => ({ ok: status === 200, status, text: async () => text });
const sums = (name) => `${'a'.repeat(64)}  ${name}\n`;

test('versions are compared as numbers', () => {
  assert.ok(newer('1.10.0', '1.9.0'));
  assert.ok(!newer('1.2.0', '1.2.0'));
  assert.ok(!newer('1.1.9', '1.2.0'));
});

test('each system gets its own file', async () => {
  const linux = await check('1.2.0', 'linux', answer(sums('wattnet_1.3.0_amd64.deb')));
  assert.strictEqual(linux.url, 'https://github.com/faizanahmadu67/wattnet/releases/download/v1.3.0/wattnet_1.3.0_amd64.deb');
  assert.strictEqual((await check('1.2.0', 'win32', answer(sums('wattnet_1.3.0_setup.exe')))).version, '1.3.0');
});

test('nothing is offered when up to date or while files are still missing', async () => {
  assert.strictEqual((await check('1.3.0', 'linux', answer(sums('wattnet_1.3.0_amd64.deb')))).available, false);
  assert.strictEqual((await check('1.2.0', 'linux', answer('Not Found', 404))).available, false);
  await assert.rejects(check('1.2.0', 'linux', answer('', 500)), /500/);
});

test('an unexpected file name is ignored', async () => {
  assert.strictEqual((await check('1.2.0', 'linux', answer(sums('../../wattnet_9.0.0_amd64.deb')))).available, false);
});

test('a file that does not match its checksum is deleted', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wattnet-test-'));
  const body = Buffer.from('package');
  const good = crypto.createHash('sha256').update(body).digest('hex');
  const fetcher = async () => ({ ok: true, headers: new Map(), body: (async function* () { yield body; }()) });
  const info = { name: 'a.deb', url: 'u', sha: good };
  assert.strictEqual((await download(info, dir, undefined, fetcher)).sha, good);
  await assert.rejects(download({ ...info, sha: '0'.repeat(64) }, dir, undefined, fetcher), /checksum/);
  assert.ok(!fs.existsSync(path.join(dir, 'a.deb')));
  fs.rmSync(dir, { recursive: true });
});
