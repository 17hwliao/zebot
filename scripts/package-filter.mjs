import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));

export function shouldSkip(srcPath, { includeSprite = false } = {}) {
  const rel = path.relative(root, path.resolve(root, srcPath)).replace(/\\/g, '/');
  if (rel.endsWith('.pyc') || rel.includes('__pycache__')) return true;
  if (/^assets\/characters\/xingyin(?:\/|$)/.test(rel)) return true;
  if (rel.startsWith('assets/characters/zenbot/')) {
    const asset = rel.slice('assets/characters/zenbot/'.length);
    if (includeSprite && (asset === 'manifest.json' ||
        /^(expressions|motions)(?:\/(?!_draft)[\w-]+\.png)?$/.test(asset))) return false;
    return !/^assets\/characters\/zenbot\/rig(?:\/|$)/.test(rel)
      || /^assets\/characters\/zenbot\/rig\/_build(?:\/|$)/.test(rel);
  }
  return false;
}
