// Finds, downloads and installs new WattNet releases from GitHub. Free of Electron, so it can be tested.
'use strict';
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { execFile, spawn } = require('child_process');

const REPO = 'faizanahmadu67/wattnet';
// Plain release downloads, not the GitHub API: the API allows only 60 requests an hour per address.
const LATEST = `https://github.com/${REPO}/releases/latest/download/`;
const DOWNLOADS = `https://github.com/${REPO}/releases/download/`;
const PLATFORMS = {
  linux: { file: /^wattnet_(\d+\.\d+\.\d+)_amd64\.deb$/, sums: 'SHA256SUMS-linux.txt' },
  win32: { file: /^wattnet_(\d+\.\d+\.\d+)_setup\.exe$/, sums: 'SHA256SUMS-windows.txt' },
};

// Runs as root. The file is copied to a folder only root can write and checked there,
// so it cannot be swapped between the check and the install.
const INSTALL_SCRIPT = `set -e
dir=$(mktemp -d)
trap 'rm -rf "$dir"' EXIT
chmod 755 "$dir"
cp -- "$1" "$dir/wattnet.deb"
echo "$2  $dir/wattnet.deb" | sha256sum -c - >/dev/null
apt-get install -y "$dir/wattnet.deb"`;

function newer(a, b) {
  const x = a.split('.').map(Number), y = b.split('.').map(Number);
  for (let i = 0; i < 3; i += 1) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
}

async function get(url, fetcher) {
  const res = await fetcher(url, { headers: { 'User-Agent': 'wattnet' } });
  if (!res.ok) throw Object.assign(new Error(`GitHub answered ${res.status}`), { status: res.status });
  return res;
}

// the checksum file of the latest release names the package, and so its version
async function check(current, platform, fetcher = fetch) {
  const none = { available: false, version: current };
  const want = PLATFORMS[platform];
  if (!want) return none;
  let sums;
  try {
    sums = await (await get(LATEST + want.sums, fetcher)).text();
  } catch (e) {
    if (e.status === 404) return none;  // the files are still being built
    throw e;
  }
  for (const [sha, name] of sums.split('\n').map((l) => l.trim().split(/\s+\*?/))) {
    const version = want.file.exec(name || '')?.[1];
    if (version && /^[0-9a-f]{64}$/.test(sha) && newer(version, current)) {
      return { available: true, version, name, sha, url: `${DOWNLOADS}v${version}/${name}` };
    }
  }
  return none;
}

async function download(info, dir, onProgress = () => {}, fetcher = fetch) {
  const res = await get(info.url, fetcher);
  const size = Number(res.headers.get('content-length')) || 0;
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, info.name);
  const hash = crypto.createHash('sha256');
  const out = fs.openSync(file, 'w');
  let done = 0;
  try {
    for await (const chunk of res.body) {
      hash.update(chunk);
      fs.writeSync(out, chunk);
      done += chunk.length;
      if (size) onProgress(Math.round(100 * done / size));
    }
  } finally {
    fs.closeSync(out);
  }
  const sha = hash.digest('hex');
  if (sha !== info.sha) {
    fs.rmSync(file, { force: true });
    throw new Error('The download does not match its checksum');
  }
  return { file, sha };
}

function install(platform, { file, sha }) {
  return new Promise((resolve, reject) => {
    if (platform === 'win32') {
      // silent installer; it closes the app and starts the new version
      const child = spawn(file, ['--updated', '/S', '--force-run'], { detached: true, stdio: 'ignore' });
      child.on('error', reject);
      child.on('spawn', () => { child.unref(); resolve(); });
      return;
    }
    execFile('/usr/bin/pkexec', ['/bin/sh', '-c', INSTALL_SCRIPT, 'wattnet-update', file, sha], (error, _out, stderr) => {
      if (!error) resolve();
      else if (error.code === 126) reject(new Error('Cancelled: the password was not given'));
      else reject(new Error(stderr.trim().split('\n').pop() || error.message));
    });
  });
}

module.exports = { newer, check, download, install, INSTALL_SCRIPT };
