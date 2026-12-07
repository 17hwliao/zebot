import { promises as fs } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { normalizePetScale } from './pocket-layout.js';

export const DEFAULT_CONFIG = {
  adapter: 'local',
  window: {
    height: 420,
    petScale: 0.7,
  },
  api: {
    preset: 'openai',
    protocol: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    apiKey: '',
    model: 'gpt-4o-mini',
    systemPrompt: '',
    temperature: 0.7,
    maxTokens: 2048,
    timeoutMs: 90000,
  },
  gateway: {
    enabled: false,
    url: 'ws://127.0.0.1:3426/pet',
    token: '',
  },
  voice: {
    enabled: false,
    modelsDir: '',
    keywordsFile: '',
    autostart: false,
  },
  privacy: {
    persistAudio: false,
    showFullAgentText: false,
  },
  character: {
    figure: 'zenbot',
    skin: 'muse',
    zenbotRenderer: 'auto',
    calibration: { x: 0, y: 0, scale: 1 },
  },
};

function merge(base, patch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return base;
  const out = { ...base };
  for (const [key, value] of Object.entries(patch)) {
    out[key] = value && typeof value === 'object' && !Array.isArray(value) && base[key] && typeof base[key] === 'object'
      ? merge(base[key], value)
      : value;
  }
  return out;
}

function finite(value, fallback) {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function text(value, fallback, max = 4000) {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : fallback;
}

export function normalizeApiConfig(value) {
  const api = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const protocol = ['openai', 'anthropic', 'gemini'].includes(api.protocol) ? api.protocol : 'openai';
  const preset = text(api.preset, 'openai', 64).toLowerCase();
  let baseUrl = text(api.baseUrl, DEFAULT_CONFIG.api.baseUrl, 2048);
  try {
    const parsed = new URL(baseUrl);
    if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) throw new Error('invalid');
    baseUrl = parsed.toString().replace(/\/+$/, '');
  } catch {
    baseUrl = DEFAULT_CONFIG.api.baseUrl;
  }
  const temperature = Math.max(0, Math.min(2, finite(api.temperature, 0.7)));
  const maxTokens = Math.round(Math.max(1, Math.min(32768, finite(api.maxTokens, 2048))));
  const timeoutMs = Math.round(Math.max(5000, Math.min(300000, finite(api.timeoutMs, 90000))));
  const keyEncrypted = typeof api.keyEncrypted === 'string'
    ? api.keyEncrypted.slice(0, 20000)
    : '';
  return {
    preset: /^[a-z0-9][a-z0-9_-]{0,63}$/i.test(preset) ? preset : 'openai',
    protocol,
    baseUrl,
    apiKey: typeof api.apiKey === 'string' ? api.apiKey.slice(0, 10000) : '',
    ...(keyEncrypted ? { keyEncrypted } : {}),
    model: text(api.model, DEFAULT_CONFIG.api.model, 200),
    systemPrompt: typeof api.systemPrompt === 'string' ? api.systemPrompt.slice(0, 20000) : '',
    temperature: Math.round(temperature * 100) / 100,
    maxTokens,
    timeoutMs,
  };
}

export function normalizeCalibration(value) {
  const calibration = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const scale = finite(calibration.scale, 1);
  return {
    x: finite(calibration.x, 0),
    y: finite(calibration.y, 0),
    scale: scale > 0 ? scale : 1,
  };
}

export function normalizeCharacterConfig(value) {
  const character = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const figure = character.figure === 'whale' || character.figure === 'zenbot'
    ? character.figure
    : 'zenbot';
  const zenbotRenderer = ['zenbot', 'whale'].includes(character.figure) && ['sprite', 'rig', 'auto'].includes(character.zenbotRenderer)
    ? character.zenbotRenderer
    : 'auto';
  const skin = typeof character.skin === 'string'
    && /^[a-z0-9][a-z0-9_-]{0,63}$/i.test(character.skin)
    ? character.skin
    : 'muse';
  const rawSkins = character.skins && typeof character.skins === 'object' && !Array.isArray(character.skins)
    ? character.skins
    : {};
  const skins = {};
  for (const key of ['zenbot', 'whale']) {
    if (typeof rawSkins[key] === 'string' && /^[a-z0-9][a-z0-9_-]{0,63}$/i.test(rawSkins[key])) {
      skins[key] = rawSkins[key];
    }
  }
  return {
    figure,
    skin,
    ...(Object.keys(skins).length ? { skins } : {}),
    zenbotRenderer,
    calibration: normalizeCalibration(character.calibration),
  };
}

export async function loadConfig(userData) {
  const file = path.join(userData, 'config.json');
  let stored = {};
  let raw = null;
  try {
    raw = await fs.readFile(file, 'utf8');
  } catch (error) {
    if (error?.code !== 'ENOENT') {
      console.error('[codex-pet] failed to read config.json; using defaults', error);
    }
  }
  if (raw !== null) {
    try {
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('config root must be a JSON object');
      }
      stored = parsed;
    } catch (error) {
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      const backup = path.join(
        userData,
        `config.corrupt-${stamp}-${crypto.randomBytes(4).toString('hex')}.json`,
      );
      try {
        await fs.rename(file, backup);
        console.error(`[codex-pet] config.json is invalid; backup saved to ${backup}`, error);
      } catch (renameError) {
        try {
          await fs.writeFile(backup, raw, { mode: 0o600, flag: 'wx' });
          console.error(`[codex-pet] config.json is invalid; backup copied to ${backup}`, error);
        } catch (backupError) {
          console.error('[codex-pet] config.json is invalid and could not be backed up', error, renameError, backupError);
        }
      }
      stored = {};
    }
  }
  const config = merge(DEFAULT_CONFIG, stored);
  config.api = normalizeApiConfig(config.api);
  config.character = normalizeCharacterConfig(config.character);
  config.window.petScale = normalizePetScale(config.window.petScale);
  if (config.adapter === 'codex-session') config.adapter = 'local';
  if (config.gateway.enabled && !config.gateway.token) {
    config.gateway.token = crypto.randomBytes(32).toString('hex');
    await saveConfig(userData, config);
  }
  return config;
}

async function writeConfigAtomically(file, contents, rename = fs.rename) {
  const directory = path.dirname(file);
  const temporary = path.join(
    directory,
    `.${path.basename(file)}.${process.pid}.${crypto.randomBytes(8).toString('hex')}.tmp`,
  );
  let handle = null;
  try {
    handle = await fs.open(temporary, 'wx', 0o600);
    await handle.writeFile(contents, 'utf8');
    await handle.sync();
    await handle.close();
    handle = null;
    await rename(temporary, file);
  } catch (error) {
    try {
      await handle?.close();
    } catch {}
    try {
      await fs.unlink(temporary);
    } catch (cleanupError) {
      if (cleanupError?.code !== 'ENOENT') {
        console.error('[codex-pet] failed to remove temporary config file', cleanupError);
      }
    }
    throw error;
  }
}

export async function saveConfig(userData, config, { rename = fs.rename } = {}) {
  const file = path.join(userData, 'config.json');
  const api = normalizeApiConfig(config?.api);
  if (typeof config?.api?.keyEncrypted === 'string' && config.api.keyEncrypted.length <= 20000) {
    api.keyEncrypted = config.api.keyEncrypted;
  }
  const next = {
    ...config,
    api,
    character: normalizeCharacterConfig(config?.character),
    window: { ...config.window, petScale: normalizePetScale(config.window?.petScale) },
  };
  await fs.mkdir(userData, { recursive: true });
  await writeConfigAtomically(file, `${JSON.stringify(next, null, 2)}\n`, rename);
}

export function publicConfig(config) {
  const copy = structuredClone(config);
  if (copy.gateway) delete copy.gateway.token;
  if (copy.api) {
    delete copy.api.apiKey;
    delete copy.api.keyEncrypted;
    copy.api.hasApiKey = Boolean(config?.api?.apiKey);
  }
  return copy;
}

