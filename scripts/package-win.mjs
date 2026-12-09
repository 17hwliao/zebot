import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const pkg = JSON.parse(await fs.readFile(path.join(ROOT, 'package.json'), 'utf8'));
const VERSION = pkg.version || '0.1.0';
const DIST_DIR = path.join(ROOT, 'dist');
const STAGE_NAME = `Zenbot-v${VERSION}-win32-x64`;
const STAGE_DIR = path.join(DIST_DIR, STAGE_NAME);
const APP_DIR = path.join(STAGE_DIR, 'resources', 'app');
const ELECTRON_DIST = path.join(ROOT, 'node_modules', 'electron', 'dist');
const ZIP_PATH = path.join(DIST_DIR, `${STAGE_NAME}-portable.zip`);

function shouldSkip(srcPath) {
  const rel = path.relative(ROOT, srcPath).replace(/\\/g, '/');
  if (rel.startsWith('assets/characters/zenbot/rig/_build')) return true;
  if (rel.startsWith('assets/characters/zenbot/source')) return true;
  if (rel.startsWith('assets/characters/xingyin')) return true;
  if (rel.endsWith('.pyc') || rel.includes('__pycache__')) return true;
  return false;
}

async function copyFiltered(src, dst) {
  const stat = await fs.stat(src);
  if (shouldSkip(src)) return;
  if (stat.isDirectory()) {
    await fs.mkdir(dst, { recursive: true });
    for (const entry of await fs.readdir(src)) {
      await copyFiltered(path.join(src, entry), path.join(dst, entry));
    }
    return;
  }
  await fs.mkdir(path.dirname(dst), { recursive: true });
  await fs.copyFile(src, dst);
}

console.log(`[package:win] cleaning ${STAGE_DIR}`);
await fs.rm(STAGE_DIR, { recursive: true, force: true });
await fs.rm(ZIP_PATH, { force: true });
await fs.mkdir(STAGE_DIR, { recursive: true });

console.log('[package:win] copying Electron runtime...');
await fs.cp(ELECTRON_DIST, STAGE_DIR, { recursive: true });
await fs.rename(path.join(STAGE_DIR, 'electron.exe'), path.join(STAGE_DIR, 'Zenbot.exe'));
await fs.rm(path.join(STAGE_DIR, 'resources', 'default_app.asar'), { force: true });

console.log('[package:win] staging application payload...');
await fs.mkdir(APP_DIR, { recursive: true });

const runtimePkg = {
  name: pkg.name,
  version: pkg.version,
  private: true,
  license: pkg.license,
  type: pkg.type,
  description: pkg.description,
  main: pkg.main,
};
await fs.writeFile(path.join(APP_DIR, 'package.json'), `${JSON.stringify(runtimePkg, null, 2)}\n`, 'utf8');

for (const file of ['LICENSE', 'README.md']) {
  await fs.copyFile(path.join(ROOT, file), path.join(APP_DIR, file));
}

await copyFiltered(path.join(ROOT, 'src'), path.join(APP_DIR, 'src'));
await copyFiltered(path.join(ROOT, 'assets'), path.join(APP_DIR, 'assets'));
await fs.mkdir(path.join(APP_DIR, 'scripts'), { recursive: true });
await fs.copyFile(
  path.join(ROOT, 'scripts', 'transcribe-windows.ps1'),
  path.join(APP_DIR, 'scripts', 'transcribe-windows.ps1'),
);

console.log(`[package:win] creating portable zip ${path.basename(ZIP_PATH)}...`);
execFileSync('powershell.exe', [
  '-NoProfile',
  '-ExecutionPolicy',
  'Bypass',
  '-Command',
  `Compress-Archive -Path '${STAGE_DIR}\\*' -DestinationPath '${ZIP_PATH}' -Force`,
], { stdio: 'inherit' });

const zipBytes = await fs.readFile(ZIP_PATH);
const sha256 = crypto.createHash('sha256').update(zipBytes).digest('hex');
const sizeMb = (zipBytes.length / (1024 * 1024)).toFixed(2);
console.log(JSON.stringify({
  ok: true,
  exe: path.join(STAGE_DIR, 'Zenbot.exe'),
  zip: ZIP_PATH,
  sizeMb: Number(sizeMb),
  sha256,
}, null, 2));
