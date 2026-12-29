import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  AppUpdater,
  buildPortableApplyScript,
  compareVersions,
  isAllowedDownloadUrl,
  isAllowedReleaseUrl,
  isPortableBuild,
  normalizeVersion,
  parseSha256Sums,
  summarizeReleaseNotes,
} from '../src/main/updater.js';

async function tempDir(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'zebot-updater-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  return dir;
}

test('SemVer normalization and comparison handles v prefix and prereleases', () => {
  assert.equal(normalizeVersion('v0.2.0')?.raw, '0.2.0');
  assert.equal(normalizeVersion('1.2.3-beta.1')?.raw, '1.2.3-beta.1');
  assert.equal(normalizeVersion('not-a-version'), null);
  assert.equal(compareVersions('0.2.0', '0.1.0'), 1);
  assert.equal(compareVersions('v0.2.0', '0.2.0'), 0);
  assert.equal(compareVersions('0.2.0-beta.1', '0.2.0'), -1);
  assert.equal(compareVersions('0.2.0-beta.2', '0.2.0-beta.10'), -1);
  assert.equal(compareVersions('1.0.0', '0.99.99'), 1);
});

test('release and download URL allowlists block non-GitHub or untrusted origins', () => {
  assert.equal(isAllowedReleaseUrl('https://github.com/17hwliao/zebot/releases/tag/v0.2.0'), true);
  assert.equal(isAllowedReleaseUrl('https://github.com/17hwliao/zebot/releases'), true);
  assert.equal(isAllowedReleaseUrl('https://github.com/other/repo/releases/tag/v1.0.0'), false);
  assert.equal(isAllowedReleaseUrl('http://github.com/17hwliao/zebot/releases'), false);

  assert.equal(isAllowedDownloadUrl('https://github.com/17hwliao/zebot/releases/download/v0.2.0/Zenbot-v0.2.0-win32-x64-portable.zip'), true);
  assert.equal(isAllowedDownloadUrl('https://objects.githubusercontent.com/github-production-release-asset/123'), true);
  assert.equal(isAllowedDownloadUrl('https://release-assets.githubusercontent.com/abc'), true);
  assert.equal(isAllowedDownloadUrl('https://evil.example/Zenbot-v0.2.0-win32-x64-portable.zip'), false);
  assert.equal(isAllowedDownloadUrl('https://github.com/other/repo/releases/download/v1.0.0/x.zip'), false);
});

test('parseSha256Sums extracts matching digest and ignores unrelated entries', () => {
  const hash = 'a'.repeat(64);
  const content = `${'b'.repeat(64)}  other.zip\n${hash.toUpperCase()} *Zenbot-v0.2.0-win32-x64-portable.zip\n`;
  assert.equal(parseSha256Sums(content, 'Zenbot-v0.2.0-win32-x64-portable.zip'), hash);
  assert.equal(parseSha256Sums(content, 'missing.zip'), null);
});

test('isPortableBuild distinguishes packaged Zenbot.exe from Electron dev mode', () => {
  const base = path.resolve('C:/Apps/Zenbot-v0.2.0-win32-x64');
  assert.equal(isPortableBuild({
    execPath: path.join(base, 'Zenbot.exe'),
    appPath: path.join(base, 'resources', 'app'),
  }), true);
  assert.equal(isPortableBuild({
    execPath: path.resolve('C:/repo/node_modules/electron/dist/electron.exe'),
    appPath: path.resolve('C:/repo'),
  }), false);
});

test('summarizeReleaseNotes strips markdown noise and caps length', () => {
  const summary = summarizeReleaseNotes('## Highlights\n- **New** [link](https://example.com)\n```js\ncode\n```', 40);
  assert.ok(!summary.includes('```') && !summary.includes('##'));
  assert.ok(summary.includes('Highlights') && summary.includes('link'));
});

test('AppUpdater check, download, SHA-256 verification and dev/portable install work end-to-end', async (t) => {
  const userData = await tempDir(t);
  const zipPayload = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from('mock-zip-body-v0.3.0')]);
  const digest = crypto.createHash('sha256').update(zipPayload).digest('hex');
  const assetName = 'Zenbot-v0.3.0-win32-x64-portable.zip';
  const zipUrl = `https://github.com/17hwliao/zebot/releases/download/v0.3.0/${assetName}`;
  const cdnUrl = 'https://objects.githubusercontent.com/assets/zenbot-0.3.0.zip';
  const sumsUrl = 'https://github.com/17hwliao/zebot/releases/download/v0.3.0/SHA256SUMS.txt';

  const fetchImpl = async (url) => {
    if (url.includes('/releases/latest')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          tag_name: 'v0.3.0',
          html_url: 'https://github.com/17hwliao/zebot/releases/tag/v0.3.0',
          published_at: '2026-12-29T00:00:00Z',
          body: '### v0.3.0\n- Built-in updater',
          assets: [
            { name: assetName, size: zipPayload.length, browser_download_url: zipUrl },
            { name: 'SHA256SUMS.txt', size: 120, browser_download_url: sumsUrl },
          ],
        }),
      };
    }
    if (url === zipUrl) {
      return {
        ok: false,
        status: 302,
        headers: new Headers({ location: cdnUrl }),
      };
    }
    if (url === cdnUrl) {
      return {
        ok: true,
        status: 200,
        headers: new Headers({ 'content-length': String(zipPayload.length) }),
        arrayBuffer: async () => zipPayload,
      };
    }
    if (url === sumsUrl) {
      return {
        ok: true,
        status: 200,
        headers: new Headers(),
        text: async () => `${digest}  ${assetName}\n`,
      };
    }
    throw new Error(`unexpected url: ${url}`);
  };

  let revealedPath = null;
  const devUpdater = new AppUpdater({
    currentVersion: '0.2.0',
    userData,
    execPath: path.resolve('C:/repo/node_modules/electron/dist/electron.exe'),
    appPath: path.resolve('C:/repo'),
    fetchImpl,
    showItemInFolder: (target) => { revealedPath = target; },
  });

  const checked = await devUpdater.check();
  assert.equal(checked.status, 'available');
  assert.equal(checked.hasUpdate, true);
  assert.equal(checked.latestVersion, '0.3.0');
  assert.equal(checked.asset?.name, assetName);

  const ready = await devUpdater.download();
  assert.equal(ready.status, 'ready');
  assert.equal(ready.sha256, digest);
  assert.equal(ready.sha256Verified, true);
  assert.ok(ready.downloadedPath.endsWith(assetName));

  const devInstall = await devUpdater.install();
  assert.equal(devInstall.mode, 'dev');
  assert.equal(devInstall.restarting, false);
  assert.equal(revealedPath, ready.downloadedPath);

  // Portable install stages files, writes apply-update.ps1, spawns updater and triggers quit
  const installDir = path.join(userData, 'Zenbot-v0.2.0-win32-x64');
  let spawnedScript = null;
  let quitCalled = false;
  const portableUpdater = new AppUpdater({
    currentVersion: '0.2.0',
    userData,
    execPath: path.join(installDir, 'Zenbot.exe'),
    appPath: path.join(installDir, 'resources', 'app'),
    fetchImpl,
    extractZip: async (_zip, dest) => {
      await fs.mkdir(path.join(dest, 'resources', 'app'), { recursive: true });
      await fs.writeFile(path.join(dest, 'Zenbot.exe'), 'exe');
      await fs.writeFile(path.join(dest, 'resources', 'app', 'package.json'), '{"version":"0.3.0"}');
    },
    spawnUpdater: (scriptPath) => { spawnedScript = scriptPath; },
    onQuitForUpdate: () => { quitCalled = true; },
  });
  await portableUpdater.check();
  await portableUpdater.download();
  const applied = await portableUpdater.install();
  assert.equal(applied.mode, 'portable');
  assert.equal(applied.restarting, true);
  assert.ok(spawnedScript && spawnedScript.endsWith('apply-update.ps1'));
  const scriptBody = await fs.readFile(spawnedScript, 'utf8');
  assert.match(scriptBody, /robocopy/);
  assert.match(scriptBody, /Zenbot\.exe/);
  await new Promise((resolve) => setTimeout(resolve, 160));
  assert.equal(quitCalled, true);
});

test('AppUpdater rejects tampered SHA-256 and untrusted redirect targets without leaving partial files', async (t) => {
  const userData = await tempDir(t);
  const zipPayload = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from('corrupt-zip')]);
  const assetName = 'Zenbot-v0.3.0-win32-x64-portable.zip';
  const zipUrl = `https://github.com/17hwliao/zebot/releases/download/v0.3.0/${assetName}`;
  const sumsUrl = 'https://github.com/17hwliao/zebot/releases/download/v0.3.0/SHA256SUMS.txt';

  const mismatchUpdater = new AppUpdater({
    currentVersion: '0.2.0',
    userData,
    fetchImpl: async (url) => {
      if (url.includes('/releases/latest')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            tag_name: 'v0.3.0',
            html_url: 'https://github.com/17hwliao/zebot/releases/tag/v0.3.0',
            assets: [
              { name: assetName, size: zipPayload.length, browser_download_url: zipUrl },
              { name: 'SHA256SUMS.txt', size: 120, browser_download_url: sumsUrl },
            ],
          }),
        };
      }
      if (url === zipUrl) {
        return { ok: true, status: 200, headers: new Headers(), arrayBuffer: async () => zipPayload };
      }
      if (url === sumsUrl) {
        return { ok: true, status: 200, headers: new Headers(), text: async () => `${'0'.repeat(64)}  ${assetName}\n` };
      }
      throw new Error(`unexpected url: ${url}`);
    },
  });
  await mismatchUpdater.check();
  await assert.rejects(mismatchUpdater.download(), /SHA-256 校验不匹配/);
  const remaining = await fs.readdir(path.join(userData, 'updates'));
  assert.deepEqual(remaining, []);

  const redirectUpdater = new AppUpdater({
    currentVersion: '0.2.0',
    userData,
    fetchImpl: async (url) => {
      if (url.includes('/releases/latest')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            tag_name: 'v0.3.0',
            html_url: 'https://github.com/17hwliao/zebot/releases/tag/v0.3.0',
            assets: [{ name: assetName, size: 100, browser_download_url: zipUrl }],
          }),
        };
      }
      return { ok: false, status: 302, headers: new Headers({ location: 'https://evil.example/payload.zip' }) };
    },
  });
  await redirectUpdater.check();
  await assert.rejects(redirectUpdater.download(), /白名单/);
});

test('buildPortableApplyScript safely escapes single quotes in paths', () => {
  const script = buildPortableApplyScript({
    pid: 1234,
    stagedDir: "C:\\Users\\O'Brien\\staged",
    installDir: "C:\\Users\\O'Brien\\Zenbot",
    scriptPath: "C:\\Users\\O'Brien\\apply.ps1",
  });
  assert.ok(script.includes("'C:\\Users\\O''Brien\\staged'"));
  assert.ok(script.includes('$targetPid = 1234'));
});
