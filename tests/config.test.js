import test from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  DEFAULT_CONFIG,
  loadConfig,
  normalizeApiConfig,
  normalizeCalibration,
  publicConfig,
  saveConfig,
} from '../src/main/config.js';

async function temporaryConfig(t, contents) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'codex-pet-config-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  if (contents !== undefined) {
    await fs.writeFile(
      path.join(root, 'config.json'),
      typeof contents === 'string' ? contents : JSON.stringify(contents),
    );
  }
  return root;
}

test('broken JSON falls back to the default character', async (t) => {
  const raw = '{ definitely not json';
  const root = await temporaryConfig(t, raw);
  const originalError = console.error;
  console.error = () => {};
  t.after(() => { console.error = originalError; });
  const config = await loadConfig(root);
  assert.deepEqual(config.character, {
    figure: 'zenbot',
    skin: 'muse',
    zenbotRenderer: 'auto',
    calibration: { x: 0, y: 0, scale: 1 },
  });
  const backups = (await fs.readdir(root)).filter((name) => name.startsWith('config.corrupt-'));
  assert.equal(backups.length, 1);
  assert.equal(await fs.readFile(path.join(root, backups[0]), 'utf8'), raw);
  await loadConfig(root);
  assert.equal((await fs.readdir(root)).filter((name) => name.startsWith('config.corrupt-')).length, 1);
});

test('invalid figure, skin and calibration are normalized safely', async (t) => {
  const root = await temporaryConfig(t, {
    character: {
      figure: 'unknown-figure',
      skin: 42,
      calibration: { x: 'left', y: Infinity, scale: 0 },
    },
  });
  const config = await loadConfig(root);
  assert.deepEqual(config.character, {
    figure: 'zenbot',
    skin: 'muse',
    zenbotRenderer: 'auto',
    calibration: { x: 0, y: 0, scale: 1 },
  });

  const partial = normalizeCalibration({ x: 4, y: Number.NaN, scale: 1.25 });
  assert.deepEqual(partial, { x: 4, y: 0, scale: 1.25 });
  assert.equal(normalizeCalibration(null).scale, 1);
});

test('a selected skin survives save and load', async (t) => {
  const root = await temporaryConfig(t);
  const config = structuredClone(DEFAULT_CONFIG);
  config.character = {
    figure: 'zenbot',
    skin: 'crimson-default',
    zenbotRenderer: 'auto',
    calibration: { x: -12, y: 5, scale: 1.1 },
  };
  await saveConfig(root, config);

  const restored = await loadConfig(root);
  assert.deepEqual(restored.character, config.character);
  const stored = JSON.parse(await fs.readFile(path.join(root, 'config.json'), 'utf8'));
  assert.deepEqual(stored.character, config.character);
});

test('loading preserves gateway token generation behavior', async (t) => {
  const root = await temporaryConfig(t, {
    gateway: { enabled: true, url: 'ws://127.0.0.1:4321/pet', token: '' },
  });
  const config = await loadConfig(root);
  assert.match(config.gateway.token, /^[a-f0-9]{64}$/);

  const stored = JSON.parse(await fs.readFile(path.join(root, 'config.json'), 'utf8'));
  assert.equal(stored.gateway.token, config.gateway.token);
});

test('api settings normalize safely and public config redacts the key', async (t) => {
  const normalized = normalizeApiConfig({
    preset: 'deepseek', protocol: 'openai', baseUrl: 'https://api.deepseek.com/v1/',
    apiKey: 'secret-key', model: 'deepseek-chat', temperature: 9, maxTokens: 999999, timeoutMs: 1,
  });
  assert.equal(normalized.baseUrl, 'https://api.deepseek.com/v1');
  assert.equal(normalized.temperature, 2);
  assert.equal(normalized.maxTokens, 32768);
  assert.equal(normalized.timeoutMs, 5000);
  const publicCopy = publicConfig({ ...DEFAULT_CONFIG, api: normalized });
  assert.equal(publicCopy.api.apiKey, undefined);
  assert.equal(publicCopy.api.hasApiKey, true);
  const root = await temporaryConfig(t);
  await saveConfig(root, { ...DEFAULT_CONFIG, api: normalized });
  const restored = await loadConfig(root);
  assert.equal(restored.api.apiKey, 'secret-key');
  assert.equal(restored.api.model, 'deepseek-chat');

  const encrypted = normalizeApiConfig({ ...normalized, apiKey: '' });
  encrypted.keyEncrypted = 'encrypted-placeholder';
  await saveConfig(root, { ...DEFAULT_CONFIG, api: encrypted });
  const withEncrypted = await loadConfig(root);
  assert.equal(withEncrypted.api.keyEncrypted, 'encrypted-placeholder');
  assert.equal(publicConfig(withEncrypted).api.keyEncrypted, undefined);
});

test('config writes use an atomic replacement and preserve the previous file on failure', async (t) => {
  const root = await temporaryConfig(t);
  const original = structuredClone(DEFAULT_CONFIG);
  original.api.model = 'kept-model';
  await saveConfig(root, original);
  const file = path.join(root, 'config.json');
  const previous = await fs.readFile(file, 'utf8');

  const next = structuredClone(original);
  next.api.model = 'replacement-model';
  await assert.rejects(
    saveConfig(root, next, {
      rename: async () => {
        throw Object.assign(new Error('rename failed'), { code: 'EIO' });
      },
    }),
    /rename failed/,
  );

  assert.equal(await fs.readFile(file, 'utf8'), previous);
  assert.deepEqual(await fs.readdir(root), ['config.json']);
  const stored = JSON.parse(await fs.readFile(file, 'utf8'));
  assert.equal(stored.api.model, 'kept-model');
});
