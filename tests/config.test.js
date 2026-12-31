import test from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  DEFAULT_CONFIG,
  normalizePetGravity,
  normalizeCharacterConfig,
  loadConfig,
  normalizeApiConfig,
  normalizeChatScene,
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

test('first meeting survives preference writes and screen observation requires an explicit boolean', async t => {
  const root = await temporaryConfig(t);
  const config = await loadConfig(root);
  assert.equal(config.companion.firstMetAt, '');
  assert.equal(config.privacy.parachuteScreenGlance, false);
  const first = '2020-07-01T12:00:00.000Z';
  config.companion.firstMetAt = first;
  config.privacy.parachuteScreenGlance = true;
  await saveConfig(root, config);
  const restored = await loadConfig(root);
  assert.equal(restored.companion.firstMetAt, first);
  assert.equal(restored.privacy.parachuteScreenGlance, true);
  assert.equal(DEFAULT_CONFIG.privacy.parachuteScreenGlance, false);
  for (const invalid of ['true', 1, null, {}]) {
    const bad = await temporaryConfig(t, { privacy: { parachuteScreenGlance: invalid }, companion: { firstMetAt: 'bad' } });
    const normalized = await loadConfig(bad);
    assert.equal(normalized.privacy.parachuteScreenGlance, false);
    assert.equal(normalized.companion.firstMetAt, '');
  }
});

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
    zenbotRenderer: 'rig',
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
    zenbotRenderer: 'rig',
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
    zenbotRenderer: 'rig',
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

test('chat scene round trips on disk and bad or absent window values recover safely', async t => {
  const dir = await temporaryConfig(t, { window: null });
  const config = await loadConfig(dir);
  assert.equal(config.window.chatScene, 'aurora');
  for (const value of ['studio', 'reading', 'aurora', 'unknown', null, {}, 0]) {
    const expected = ['reading', 'studio'].includes(value) ? value : 'aurora';
    assert.equal(normalizeChatScene(value), expected);
    config.window = { ...config.window, chatScene: value, chatMuted: true, petScale: .8 };
    await saveConfig(dir, config);
    const file = path.join(dir, 'config.json');
    const disk = JSON.parse(await fs.readFile(file, 'utf8'));
    assert.equal(disk.window.chatScene, expected);
    assert.deepEqual((await loadConfig(dir)).window, { ...config.window, chatScene: expected });
  }
  assert.equal(DEFAULT_CONFIG.window.chatScene, 'aurora');
});

test('legacy or malformed API settings never transfer credentials to a fallback address', async t => {
  const dir = await temporaryConfig(t);
  for (const patch of [{ preset:'unknown' }, { baseUrl: 'http://remote.invalid' },
    { baseUrl: 'https://api.example.com/v1' }, { baseUrl: 'https://x.test/?token=bad' }, { baseUrl: '' }]) {
    const api = { ...DEFAULT_CONFIG.api, ...patch, apiKey: 'test-only', keyEncrypted: 'test-cipher' };
    await saveConfig(dir, { ...DEFAULT_CONFIG, api });
    const loaded = await loadConfig(dir);
    assert.equal(loaded.api.apiKey, '');
    assert.equal(loaded.api.keyEncrypted, undefined);
  }
  assert.equal(normalizeApiConfig({ preset: 'anthropic', temperature: 2 }).temperature, 1);
});

test('window.chatMuted defaults to false and normalizes non-boolean values strictly', async t => {
  assert.equal(DEFAULT_CONFIG.window.chatMuted, false);
  for (const [raw, expected] of [
    [undefined, false],
    [null, false],
    [0, false],
    ['', false],
    [false, false],
    [1, true],
    ['yes', true],
    [{}, true],
    [true, true],
  ]) {
    const dir = await temporaryConfig(t, { window: { chatMuted: raw } });
    const loaded = await loadConfig(dir);
    assert.strictEqual(typeof loaded.window.chatMuted, 'boolean');
    assert.strictEqual(loaded.window.chatMuted, expected);

    await saveConfig(dir, { ...DEFAULT_CONFIG, window: { ...DEFAULT_CONFIG.window, chatMuted: raw } });
    const disk = JSON.parse(await fs.readFile(path.join(dir, 'config.json'), 'utf8'));
    assert.strictEqual(typeof disk.window.chatMuted, 'boolean');
    assert.strictEqual(disk.window.chatMuted, expected);
  }
});

test('protected writes reject unavailable storage and never persist a plaintext key', async t => {
  const dir = await temporaryConfig(t);
  const config = await loadConfig(dir);
  await saveConfig(dir, config);
  const file = path.join(dir, 'config.json');
  const before = await fs.readFile(file, 'utf8');
  config.api.apiKey = 'test-secret';
  const storage = { isAsyncEncryptionAvailable: () => false };
  await assert.rejects(saveConfig(dir, config, { storage }), /加密/);
  assert.equal(await fs.readFile(file, 'utf8'), before);
  storage.isAsyncEncryptionAvailable = () => true;
  storage.encryptStringAsync = () => Buffer.from('protected');
  await saveConfig(dir, config, { storage });
  const contents = await fs.readFile(file, 'utf8');
  assert.doesNotMatch(contents, /test-secret/);
  assert.equal(JSON.parse(contents).api.keyEncrypted, Buffer.from('protected').toString('base64'));
  assert.equal(config.api.apiKey, 'test-secret');
});

test('pet gravity clamps, rounds and persists independently of scale', async t => {
  for (const value of [undefined, NaN, null, '1.4', Infinity]) assert.equal(normalizePetGravity(value), 1);
  assert.equal(normalizePetGravity(-1), .4);
  assert.equal(normalizePetGravity(5), 2.5);
  assert.equal(normalizePetGravity(.678), .68);
  const dir = await temporaryConfig(t, {});
  const config = await loadConfig(dir);
  assert.equal(config.window.petGravity, 1);
  config.window.petGravity = 1.7;
  await saveConfig(dir, config);
  assert.equal((await loadConfig(dir)).window.petGravity, 1.7);
});

test('updates.autoCheck defaults to true and persists explicit false safely', async t => {
  const dir = await temporaryConfig(t, {});
  const config = await loadConfig(dir);
  assert.equal(config.updates.autoCheck, true);
  config.updates = { autoCheck: false };
  await saveConfig(dir, config);
  assert.equal((await loadConfig(dir)).updates.autoCheck, false);
});

test('renderer preference is allowlisted independently of skin', () => {
  for (const zenbotRenderer of ['rig', 'sprite', 'auto', 'invalid', null, undefined]) {
    const expected = ['auto', 'sprite'].includes(zenbotRenderer) ? zenbotRenderer : 'rig';
    assert.equal(normalizeCharacterConfig({ zenbotRenderer }).zenbotRenderer, expected);
  }
});
