import { EventEmitter } from 'node:events';
import crypto from 'node:crypto';
import { createWriteStream, promises as fs } from 'node:fs';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export const RELEASE_OWNER = '17hwliao';
export const RELEASE_REPO = 'zebot';
export const LATEST_RELEASE_API = `https://api.github.com/repos/${RELEASE_OWNER}/${RELEASE_REPO}/releases/latest`;
export const RELEASES_PAGE_URL = `https://github.com/${RELEASE_OWNER}/${RELEASE_REPO}/releases`;
const RELEASE_URL_PREFIX = `/${RELEASE_OWNER}/${RELEASE_REPO}/releases`;
const DOWNLOAD_URL_PREFIX = `/${RELEASE_OWNER}/${RELEASE_REPO}/releases/download/`;

const ASSET_NAME_RE = /^Zenbot-v\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?-win32-x64-portable\.zip$/;
const SHA_SUMS_RE = /^SHA256SUMS(?:\.txt)?$/i;
const ALLOWED_API_HOSTS = new Set(['api.github.com']);
const ALLOWED_DOWNLOAD_HOSTS = new Set([
  'github.com',
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com',
]);

const CHECK_TIMEOUT_MS = 12000;
const DOWNLOAD_TIMEOUT_MS = 180000;
const MAX_DOWNLOAD_BYTES = 512 * 1024 * 1024;
const MAX_SHA_SUMS_BYTES = 256 * 1024;
const MAX_REDIRECTS = 5;

export function normalizeVersion(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim().replace(/^v/i, '');
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(trimmed);
  if (!match) return null;
  const core = [Number(match[1]), Number(match[2]), Number(match[3])];
  if (!core.every(Number.isSafeInteger)) return null;
  const pre = match[4] ? match[4].split('.').filter(Boolean) : [];
  return { raw: `${core.join('.')}${pre.length ? `-${pre.join('.')}` : ''}`, core, pre };
}

export function compareVersions(left, right) {
  const a = normalizeVersion(left);
  const b = normalizeVersion(right);
  if (!a || !b) return 0;
  for (let i = 0; i < 3; i += 1) {
    if (a.core[i] !== b.core[i]) return a.core[i] > b.core[i] ? 1 : -1;
  }
  if (!a.pre.length && !b.pre.length) return 0;
  if (!a.pre.length) return 1;
  if (!b.pre.length) return -1;
  const count = Math.max(a.pre.length, b.pre.length);
  for (let i = 0; i < count; i += 1) {
    if (i >= a.pre.length) return -1;
    if (i >= b.pre.length) return 1;
    const x = a.pre[i];
    const y = b.pre[i];
    if (x === y) continue;
    const xNum = /^\d+$/.test(x);
    const yNum = /^\d+$/.test(y);
    if (xNum && yNum) return Number(x) > Number(y) ? 1 : -1;
    if (xNum !== yNum) return xNum ? -1 : 1;
    return x > y ? 1 : -1;
  }
  return 0;
}

export function isAllowedReleaseUrl(raw) {
  try {
    if (typeof raw !== 'string') return false;
    const url = new URL(raw);
    return url.protocol === 'https:'
      && !url.username
      && !url.password
      && url.hostname.toLowerCase() === 'github.com'
      && (url.pathname === RELEASE_URL_PREFIX || url.pathname.startsWith(`${RELEASE_URL_PREFIX}/`));
  } catch {
    return false;
  }
}

export function isAllowedDownloadUrl(raw) {
  try {
    if (typeof raw !== 'string') return false;
    const url = new URL(raw);
    const host = url.hostname.toLowerCase();
    if (url.protocol !== 'https:' || url.username || url.password) return false;
    if (!ALLOWED_DOWNLOAD_HOSTS.has(host)) return false;
    if (host === 'github.com' && !url.pathname.startsWith(DOWNLOAD_URL_PREFIX)) return false;
    return true;
  } catch {
    return false;
  }
}

export function parseSha256Sums(content, filename) {
  if (typeof content !== 'string' || typeof filename !== 'string' || !filename.trim()) return null;
  const target = path.basename(filename).toLowerCase();
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const match = /^([0-9a-f]{64})\s+\*?(.+)$/i.exec(line);
    if (!match) continue;
    const candidate = path.basename(match[2].trim()).toLowerCase();
    if (candidate === target) return match[1].toLowerCase();
  }
  return null;
}

export function summarizeReleaseNotes(body, maxLength = 360) {
  if (typeof body !== 'string') return '';
  const cleaned = body
    .replace(/\r/g, '')
    .replace(/```[\s\S]*?```/g, '')
    .replace(/^#{1,6}\s*/gm, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[*_`>]/g, '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .join('\n')
    .trim();
  if (cleaned.length <= maxLength) return cleaned;
  return `${cleaned.slice(0, Math.max(0, maxLength - 1)).trimEnd()}…`;
}

export function isPortableBuild({ execPath = '', appPath = '' } = {}) {
  if (typeof execPath !== 'string' || !execPath.trim()) return false;
  if (path.basename(execPath).toLowerCase() !== 'zenbot.exe') return false;
  if (typeof appPath !== 'string' || !appPath.trim()) return false;
  const installDir = path.resolve(path.dirname(execPath));
  const expectedApp = path.resolve(installDir, 'resources', 'app');
  const resolvedApp = path.resolve(appPath);
  const normalize = (value) => (process.platform === 'win32' ? value.toLowerCase() : value);
  return normalize(resolvedApp) === normalize(expectedApp);
}

function psLiteral(value) {
  return `'${String(value).replaceAll("'", "''")}'`;
}

export function buildPortableApplyScript({
  pid,
  stagedDir,
  installDir,
  exeName = 'Zenbot.exe',
  scriptPath = '',
}) {
  if (!Number.isInteger(pid) || pid <= 0) throw new TypeError('invalid pid');
  if (!stagedDir || !installDir) throw new TypeError('stagedDir and installDir are required');
  return [
    '$ErrorActionPreference = "Stop"',
    `$targetPid = ${pid}`,
    `$staged = ${psLiteral(stagedDir)}`,
    `$install = ${psLiteral(installDir)}`,
    `$exe = Join-Path $install ${psLiteral(exeName)}`,
    `$self = ${psLiteral(scriptPath)}`,
    'for ($i = 0; $i -lt 60; $i++) {',
    '  if (-not (Get-Process -Id $targetPid -ErrorAction SilentlyContinue)) { break }',
    '  Start-Sleep -Milliseconds 500',
    '}',
    '& robocopy $staged $install /E /R:4 /W:1 /NFL /NDL /NJH /NJS /NC /NS | Out-Null',
    'if ($LASTEXITCODE -ge 8) { exit $LASTEXITCODE }',
    'Remove-Item -LiteralPath $staged -Recurse -Force -ErrorAction SilentlyContinue',
    'if (Test-Path -LiteralPath $exe) {',
    '  Start-Process -FilePath $exe -ArgumentList "--chat" -WorkingDirectory $install',
    '}',
    'if ($self -and (Test-Path -LiteralPath $self)) {',
    '  Remove-Item -LiteralPath $self -Force -ErrorAction SilentlyContinue',
    '}',
    '',
  ].join('\r\n');
}

async function defaultExtractZip(zipPath, destination) {
  await fs.rm(destination, { recursive: true, force: true });
  await fs.mkdir(destination, { recursive: true });
  await execFileAsync('powershell.exe', [
    '-NoProfile',
    '-ExecutionPolicy',
    'Bypass',
    '-Command',
    `Expand-Archive -LiteralPath ${psLiteral(zipPath)} -DestinationPath ${psLiteral(destination)} -Force`,
  ], { windowsHide: true, timeout: 120000 });
}

function defaultSpawnUpdater(scriptPath) {
  const child = spawn('powershell.exe', [
    '-NoProfile',
    '-ExecutionPolicy',
    'Bypass',
    '-WindowStyle',
    'Hidden',
    '-File',
    scriptPath,
  ], {
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
  });
  child.unref();
}

async function fetchWithValidatedRedirects(fetchImpl, url, options, allowUrl, signal) {
  let current = url;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    if (!allowUrl(current)) throw new Error('下载地址不在允许的 GitHub 域名白名单内');
    const response = await fetchImpl(current, { ...options, redirect: 'manual', signal });
    const status = Number(response?.status ?? 0);
    if ([301, 302, 303, 307, 308].includes(status)) {
      const location = response.headers?.get?.('location');
      if (!location) throw new Error('更新重定向缺少目标地址');
      current = new URL(location, current).toString();
      continue;
    }
    return response;
  }
  throw new Error('更新下载重定向次数过多');
}

export class AppUpdater extends EventEmitter {
  constructor({
    currentVersion = '0.1.0',
    userData,
    execPath = process.execPath,
    appPath = '',
    apiUrl = LATEST_RELEASE_API,
    fetchImpl = globalThis.fetch,
    now = Date.now,
    onQuitForUpdate = null,
    extractZip = defaultExtractZip,
    spawnUpdater = defaultSpawnUpdater,
    showItemInFolder = null,
    allowCustomApiHost = false,
  } = {}) {
    super();
    this.currentVersion = normalizeVersion(currentVersion)?.raw ?? '0.1.0';
    this.userData = userData;
    this.execPath = execPath;
    this.appPath = appPath;
    this.apiUrl = apiUrl;
    this.fetchImpl = fetchImpl;
    this.now = now;
    this.onQuitForUpdate = onQuitForUpdate;
    this.extractZip = extractZip;
    this.spawnUpdater = spawnUpdater;
    this.showItemInFolder = showItemInFolder;
    this.allowCustomApiHost = allowCustomApiHost;
    this.portableMode = isPortableBuild({ execPath, appPath });
    this.activeController = null;
    this.busy = false;
    this.state = {
      status: 'idle',
      currentVersion: this.currentVersion,
      latestVersion: null,
      hasUpdate: false,
      releaseUrl: RELEASES_PAGE_URL,
      publishedAt: null,
      notes: '',
      asset: null,
      downloadedPath: null,
      sha256: null,
      sha256Verified: false,
      progress: 0,
      downloadedBytes: 0,
      totalBytes: 0,
      portableMode: this.portableMode,
      checkedAt: null,
      error: null,
    };
  }

  status() {
    return structuredClone(this.state);
  }

  updateState(patch) {
    this.state = { ...this.state, ...patch };
    const snap = this.status();
    this.emit('status', snap);
    return snap;
  }

  isAllowedApi(raw) {
    try {
      const url = new URL(raw);
      if (this.allowCustomApiHost) return ['http:', 'https:'].includes(url.protocol);
      return url.protocol === 'https:' && ALLOWED_API_HOSTS.has(url.hostname.toLowerCase());
    } catch {
      return false;
    }
  }

  async check() {
    if (this.busy) return this.status();
    if (typeof this.fetchImpl !== 'function') {
      return this.updateState({ status: 'error', error: '当前运行环境不支持网络检查' });
    }
    if (!this.isAllowedApi(this.apiUrl)) {
      return this.updateState({ status: 'error', error: '更新检查地址无效' });
    }

    this.busy = true;
    const controller = new AbortController();
    this.activeController = controller;
    const timer = setTimeout(() => controller.abort(new Error('检查更新超时，请稍后重试')), CHECK_TIMEOUT_MS);
    this.updateState({ status: 'checking', error: null, progress: 0 });

    try {
      const response = await this.fetchImpl(this.apiUrl, {
        method: 'GET',
        redirect: 'error',
        headers: {
          Accept: 'application/vnd.github+json',
          'User-Agent': `Zenbot/${this.currentVersion}`,
        },
        signal: controller.signal,
      });
      if (response.status === 404) {
        return this.updateState({
          status: 'up-to-date',
          latestVersion: this.currentVersion,
          hasUpdate: false,
          checkedAt: this.now(),
          error: null,
        });
      }
      if (!response.ok) {
        throw new Error(`检查更新失败（HTTP ${response.status}）`);
      }
      const release = await response.json();
      const latest = normalizeVersion(release?.tag_name ?? release?.name ?? '');
      if (!latest) throw new Error('发布版本信息格式无效');

      const releaseUrl = isAllowedReleaseUrl(release?.html_url) ? release.html_url : RELEASES_PAGE_URL;
      const assets = Array.isArray(release?.assets) ? release.assets : [];
      const zipAsset = assets.find((item) => (
        typeof item?.name === 'string'
        && ASSET_NAME_RE.test(item.name)
        && isAllowedDownloadUrl(item.browser_download_url)
      ));
      const sumsAsset = assets.find((item) => (
        typeof item?.name === 'string'
        && SHA_SUMS_RE.test(item.name)
        && isAllowedDownloadUrl(item.browser_download_url)
      ));
      const hasUpdate = compareVersions(latest.raw, this.currentVersion) > 0;
      const sameDownloaded = this.state.latestVersion === latest.raw
        && this.state.downloadedPath
        && this.state.asset?.name === zipAsset?.name;

      return this.updateState({
        status: hasUpdate ? (sameDownloaded ? 'ready' : 'available') : 'up-to-date',
        latestVersion: latest.raw,
        hasUpdate,
        releaseUrl,
        publishedAt: typeof release?.published_at === 'string' ? release.published_at : null,
        notes: summarizeReleaseNotes(release?.body ?? ''),
        asset: zipAsset ? {
          name: zipAsset.name,
          url: zipAsset.browser_download_url,
          size: Number.isFinite(Number(zipAsset.size)) ? Number(zipAsset.size) : 0,
          sha256Url: sumsAsset?.browser_download_url ?? null,
        } : null,
        downloadedPath: sameDownloaded ? this.state.downloadedPath : null,
        sha256: sameDownloaded ? this.state.sha256 : null,
        sha256Verified: sameDownloaded ? this.state.sha256Verified : false,
        checkedAt: this.now(),
        error: null,
      });
    } catch (error) {
      const message = controller.signal.aborted
        ? (controller.signal.reason?.message || '检查更新已取消')
        : (error?.message || '检查更新失败，请检查网络连接');
      return this.updateState({
        status: 'error',
        checkedAt: this.now(),
        error: String(message).slice(0, 240),
      });
    } finally {
      clearTimeout(timer);
      if (this.activeController === controller) this.activeController = null;
      this.busy = false;
    }
  }

  async download() {
    if (this.busy) throw new Error('正在处理更新任务，请稍候');
    if (!this.state.hasUpdate || !this.state.asset) {
      throw new Error('当前没有可下载的更新安装包，请先检查更新');
    }
    if (!this.userData) throw new Error('本地更新目录不可用');
    if (!ASSET_NAME_RE.test(this.state.asset.name) || !isAllowedDownloadUrl(this.state.asset.url)) {
      throw new Error('更新包名称或来源未通过安全校验');
    }

    this.busy = true;
    const controller = new AbortController();
    this.activeController = controller;
    const timer = setTimeout(() => controller.abort(new Error('下载超时，请重试')), DOWNLOAD_TIMEOUT_MS);

    const updatesDir = path.join(this.userData, 'updates');
    const finalPath = path.join(updatesDir, this.state.asset.name);
    const partPath = `${finalPath}.${process.pid}.${Date.now()}.part`;
    let writer = null;

    this.updateState({
      status: 'downloading',
      progress: 0,
      downloadedBytes: 0,
      totalBytes: this.state.asset.size || 0,
      error: null,
    });

    try {
      await fs.mkdir(updatesDir, { recursive: true });
      const response = await fetchWithValidatedRedirects(
        this.fetchImpl,
        this.state.asset.url,
        {
          method: 'GET',
          headers: { 'User-Agent': `Zenbot/${this.currentVersion}` },
        },
        isAllowedDownloadUrl,
        controller.signal,
      );
      if (!response.ok) throw new Error(`下载失败（HTTP ${response.status}）`);

      const headerLength = Number(response.headers?.get?.('content-length') ?? 0);
      const totalBytes = headerLength > 0 ? headerLength : (this.state.asset.size || 0);
      if (totalBytes > MAX_DOWNLOAD_BYTES) throw new Error('安装包体积超过安全上限');

      const hash = crypto.createHash('sha256');
      writer = createWriteStream(partPath, { flags: 'wx', mode: 0o600 });
      let downloadedBytes = 0;
      let headerBytes = Buffer.alloc(0);
      let lastReportAt = 0;

      const writeChunk = (rawChunk) => new Promise((resolve, reject) => {
        const chunk = Buffer.isBuffer(rawChunk) ? rawChunk : Buffer.from(rawChunk);
        downloadedBytes += chunk.length;
        if (downloadedBytes > MAX_DOWNLOAD_BYTES) {
          reject(new Error('安装包体积超过安全上限'));
          return;
        }
        if (headerBytes.length < 4) {
          headerBytes = Buffer.concat([headerBytes, chunk.subarray(0, 4 - headerBytes.length)]);
        }
        hash.update(chunk);
        const now = this.now();
        if (now - lastReportAt >= 120) {
          lastReportAt = now;
          const progress = totalBytes > 0 ? Math.min(99, Math.round((downloadedBytes / totalBytes) * 100)) : 0;
          this.updateState({ status: 'downloading', downloadedBytes, totalBytes, progress });
        }
        if (writer.write(chunk)) resolve();
        else writer.once('drain', resolve);
      });

      if (response.body && typeof response.body.getReader === 'function') {
        const reader = response.body.getReader();
        try {
          for (;;) {
            if (controller.signal.aborted) throw controller.signal.reason || new Error('下载已取消');
            const { done, value } = await reader.read();
            if (done) break;
            if (value) await writeChunk(value);
          }
        } finally {
          reader.releaseLock?.();
        }
      } else if (response.body && typeof response.body[Symbol.asyncIterator] === 'function') {
        for await (const chunk of response.body) {
          if (controller.signal.aborted) throw controller.signal.reason || new Error('下载已取消');
          await writeChunk(chunk);
        }
      } else if (typeof response.arrayBuffer === 'function') {
        const bytes = Buffer.from(await response.arrayBuffer());
        await writeChunk(bytes);
      } else {
        throw new Error('下载响应体不可读取');
      }

      await new Promise((resolve, reject) => {
        writer.once('error', reject);
        writer.end(resolve);
      });
      writer = null;

      if (downloadedBytes < 4 || headerBytes[0] !== 0x50 || headerBytes[1] !== 0x4b || headerBytes[2] !== 0x03 || headerBytes[3] !== 0x04) {
        throw new Error('下载文件不是有效的 ZIP 安装包');
      }

      const actualSha256 = hash.digest('hex');
      let sha256Verified = false;
      this.updateState({ status: 'verifying', progress: 100, downloadedBytes, totalBytes: totalBytes || downloadedBytes });

      if (this.state.asset.sha256Url && isAllowedDownloadUrl(this.state.asset.sha256Url)) {
        const sumsRes = await fetchWithValidatedRedirects(
          this.fetchImpl,
          this.state.asset.sha256Url,
          { method: 'GET', headers: { 'User-Agent': `Zenbot/${this.currentVersion}` } },
          isAllowedDownloadUrl,
          controller.signal,
        );
        if (!sumsRes.ok) throw new Error(`校验文件下载失败（HTTP ${sumsRes.status}）`);
        const sumsText = await sumsRes.text();
        if (sumsText.length > MAX_SHA_SUMS_BYTES) throw new Error('校验文件体积异常');
        const expected = parseSha256Sums(sumsText, this.state.asset.name);
        if (!expected) throw new Error('SHA256SUMS.txt 中未找到该安装包的摘要');
        if (expected !== actualSha256) {
          throw new Error('安装包 SHA-256 校验不匹配，已拦截安装');
        }
        sha256Verified = true;
      }

      await fs.rm(finalPath, { force: true }).catch(() => {});
      await fs.rename(partPath, finalPath);

      return this.updateState({
        status: 'ready',
        progress: 100,
        downloadedBytes,
        totalBytes: totalBytes || downloadedBytes,
        downloadedPath: finalPath,
        sha256: actualSha256,
        sha256Verified,
        error: null,
      });
    } catch (error) {
      if (writer) {
        try { writer.destroy(); } catch {}
      }
      await fs.rm(partPath, { force: true }).catch(() => {});
      const message = controller.signal.aborted
        ? (controller.signal.reason?.message || '下载已取消')
        : (error?.message || '下载更新失败');
      this.updateState({ status: 'error', error: String(message).slice(0, 240) });
      throw new Error(String(message).slice(0, 240));
    } finally {
      clearTimeout(timer);
      if (this.activeController === controller) this.activeController = null;
      this.busy = false;
    }
  }

  async install() {
    if (this.busy) throw new Error('正在处理更新任务，请稍候');
    if (this.state.status !== 'ready' || !this.state.downloadedPath) {
      throw new Error('请先下载并校验更新安装包');
    }
    await fs.access(this.state.downloadedPath);

    if (!this.portableMode) {
      if (typeof this.showItemInFolder === 'function') {
        this.showItemInFolder(this.state.downloadedPath);
      }
      return {
        ok: true,
        mode: 'dev',
        restarting: false,
        path: this.state.downloadedPath,
        message: '源码开发模式不覆盖本地工作树，已为您打开已校验的安装包位置',
      };
    }

    this.busy = true;
    this.updateState({ status: 'applying', error: null });
    const updatesDir = path.join(this.userData, 'updates');
    const stagedDir = path.join(updatesDir, `staged-${this.state.latestVersion || 'next'}`);
    const scriptPath = path.join(updatesDir, 'apply-update.ps1');
    const installDir = path.resolve(path.dirname(this.execPath));

    try {
      await this.extractZip(this.state.downloadedPath, stagedDir);
      await fs.access(path.join(stagedDir, 'Zenbot.exe'));
      await fs.access(path.join(stagedDir, 'resources', 'app', 'package.json'));

      const script = buildPortableApplyScript({
        pid: process.pid,
        stagedDir,
        installDir,
        exeName: 'Zenbot.exe',
        scriptPath,
      });
      await fs.writeFile(scriptPath, script, 'utf8');
      this.spawnUpdater(scriptPath);
      if (typeof this.onQuitForUpdate === 'function') {
        setTimeout(() => this.onQuitForUpdate(), 120);
      }
      return {
        ok: true,
        mode: 'portable',
        restarting: true,
        version: this.state.latestVersion,
        message: `正在退出并自动替换至 v${this.state.latestVersion}…`,
      };
    } catch (error) {
      await fs.rm(stagedDir, { recursive: true, force: true }).catch(() => {});
      const message = error?.message || '应用更新失败，可手动解压下载的便携包';
      this.updateState({ status: 'ready', error: String(message).slice(0, 240) });
      throw new Error(String(message).slice(0, 240));
    } finally {
      this.busy = false;
    }
  }

  abort() {
    if (this.activeController && !this.activeController.signal.aborted) {
      this.activeController.abort(new Error('更新任务已取消'));
    }
  }

  cleanup() {
    this.abort();
  }
}
