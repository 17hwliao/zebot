import test from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { normalizePetScale, pocketBounds, pocketSide } from '../src/main/pocket-layout.js';
import { WorkspaceStore } from '../src/main/workspaces.js';
import { CompanionService } from '../src/main/companion-service.js';
import { PetRuntime } from '../src/main/runtime.js';
import { loadConfig, saveConfig } from '../src/main/config.js';

async function fixture(context) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'zenbot-pocket-test-'));
  context.after(() => fs.rm(directory, { recursive: true, force: true }));
  return directory;
}

test('pocket opens beside the pet, flips at the right edge, and stays on offset displays', () => {
  const area = { x: -1920, y: 40, width: 1920, height: 1040 };
  const beside = pocketBounds({ x: -1600, y: 820, width: 150, height: 200 }, area);
  assert.equal(beside.width, 352); assert.equal(beside.height, 488);
  assert.equal(beside.x, -1438); assert.equal(beside.y, 532);
  const flipped = pocketBounds({ x: -180, y: 820, width: 150, height: 200 }, area);
  assert.equal(flipped.x, -544);
  const tiny = { x: 0, y: 0, width: 320, height: 400 };
  const clamped = pocketBounds({ x: 100, y: 20, width: 120, height: 140 }, tiny);
  assert.ok(clamped.x >= 8 && clamped.y >= 8);
  assert.ok(clamped.x + clamped.width <= 312 && clamped.y + clamped.height <= 392);
});

test('pocket keeps its chosen side while it fits and only flips when forced', () => {
  const area = { x: 0, y: 0, width: 1920, height: 1080 };
  const middle = { x: 900, y: 800, width: 150, height: 200 };
  assert.equal(pocketBounds(middle, area, 'right').x, 1062);
  assert.equal(pocketBounds(middle, area, 'left').x, 536);
  const nearRight = { x: 1780, y: 800, width: 150, height: 200 };
  assert.equal(pocketBounds(nearRight, area, 'right').x, 1416);
  const nearLeft = { x: 10, y: 800, width: 150, height: 200 };
  assert.equal(pocketSide(nearLeft, area, 'left'), 'right');
  assert.equal(pocketBounds(nearLeft, area, 'left').x, 172);
});

test('pet scale clamps safely and persists independently of character calibration', async (context) => {
  assert.equal(normalizePetScale(NaN), 0.7);
  assert.equal(normalizePetScale(-9), 0.4);
  assert.equal(normalizePetScale(9), 1.4);
  const userData = await fixture(context);
  const config = await loadConfig(userData);
  config.window.petScale = 0.85;
  const calibration = structuredClone(config.character.calibration);
  await saveConfig(userData, config);
  const restored = await loadConfig(userData);
  assert.equal(restored.window.petScale, 0.85);
  assert.deepEqual(restored.character.calibration, calibration);
  await fs.writeFile(path.join(userData, 'config.json'), JSON.stringify({ adapter: 'codex-session' }));
  assert.equal((await loadConfig(userData)).adapter, 'local');
});

test('workspace search finds nearby projects, ignores dependency trees and remembers selection', async (context) => {
  const root = await fixture(context);
  const current = path.join(root, 'current');
  const nearby = path.join(root, 'target-project');
  await fs.mkdir(current); await fs.mkdir(nearby);
  await fs.mkdir(path.join(root, 'node_modules', 'target-hidden'), { recursive: true });
  const store = new WorkspaceStore({ userData: path.join(root, 'settings'), defaultCwd: current, searchRoots: [root] });
  const found = await store.search('target');
  assert.deepEqual(found.map((entry) => entry.name), ['target-project']);
  const selected = await store.use(nearby);
  const next = new WorkspaceStore({ userData: path.join(root, 'settings'), defaultCwd: current });
  await next.ready;
  assert.equal(next.projects[0].id, selected.id);
  assert.equal(next.projects[0].roots[0].path, await fs.realpath(nearby));
  await assert.rejects(store.use(path.join(root, 'missing')));
  assert.equal(store.projects[0].id, selected.id);
});

test('local shell loads projects and images without connecting a network provider', async (context) => {
  const userData = await fixture(context);
  const service = new CompanionService({ userData, defaultCwd: userData });
  context.after(() => service.cleanup());
  let starts = 0;
  service.files.bootstrap = async () => { starts++; throw new Error('must not connect'); };
  const boot = await service.bootstrap();
  assert.equal(boot.backend.connected, true);
  assert.equal(boot.backend.ready, false);
  assert.equal(boot.projects.length, 1);
  service.api.uncertain.add('uncertain-thread');
  assert.equal(service.isUncertain('uncertain-thread'), true);
  service.api.uncertain.delete('uncertain-thread');
  assert.equal(service.isUncertain('uncertain-thread'), false);
  const image = await service.importBytes({ name: 'image.png', bytes: Buffer.from('89504e470d0a1a0a', 'hex') });
  assert.ok(image.id);
  await assert.rejects(async () => service.send({ threadId: 'missing', text: 'local draft' }));
  assert.equal(starts, 0);
  assert.equal(service.files.client.process, null);
});

test('a registered conversation provider uses the same folder and message contract', async (context) => {
  const userData = await fixture(context);
  const petEvents = [];
  const service = new CompanionService({ userData, defaultCwd: userData, onPetEvent: (event) => petEvents.push(event) });
  context.after(() => service.cleanup());
  const provider = new EventEmitter();
  const calls = [];
  provider.active = new Map(); provider.requests = new Map();
  provider.bootstrap = async () => ({ projects: [], models: [], label: '测试适配器' });
  provider.threads = async (payload) => { calls.push(payload); return { data: [], nextCursor: null }; };
  provider.create = async (payload) => { calls.push(payload); return { id: 'conversation' }; };
  provider.cleanup = async () => {};
  provider.select = () => {};
  provider.send = async (payload) => { calls.push(payload); return { turn: { id: 'turn', status: 'completed', items: [] } }; };
  let suppliedAttachments;
  service.registerProvider('test-provider', ({ attachments }) => { suppliedAttachments = attachments; return provider; });
  assert.equal((await service.bootstrap()).backend.connected, true);
  const connected = await service.connect({ providerId: 'test-provider' });
  assert.equal(connected.backend.label, '测试适配器');
  assert.equal(suppliedAttachments, service.files);
  const projectId = connected.projects[0].id;
  await service.threads({ projectId }); await service.create({ projectId });
  assert.equal(calls[0].projectId, undefined);
  assert.equal(calls[0].cwd, await fs.realpath(userData));
  assert.equal(calls[1].cwd, await fs.realpath(userData));
  const events = []; service.on('event', (event) => events.push(event));
  service.select('conversation');
  await service.send({ threadId: 'conversation', text: 'hello' });
  assert.equal(calls.at(-1).text, 'hello');
  provider.emit('event', { method: 'item/agentMessage/delta', params: { delta: 'hello' } });
  assert.equal(events[0].params.delta, 'hello');
  provider.emit('event', { method: 'turn/started', params: { threadId: 'conversation', turn: { id: 'turn' } } });
  assert.equal(service.active.get('conversation'), 'turn');
  await assert.rejects(service.disconnect(), /停止当前任务/);
  provider.emit('event', { method: 'item/completed', params: { threadId: 'conversation', item: { type: 'agentMessage', text: 'hello' } } });
  assert.equal(petEvents.at(-1).type, 'agent.message');
  provider.emit('event', { method: 'turn/completed', params: { threadId: 'conversation', turn: { id: 'turn', status: 'completed' } } });
  assert.equal(petEvents.at(-1).type, 'turn.completed');
  await service.disconnect();
  assert.equal((await service.bootstrap()).backend.connected, true);
  assert.equal((await service.bootstrap()).backend.id, 'api');
});

test('standalone runtime runs its idle state without attaching an agent or gateway', () => {
  const runtime = new PetRuntime({ config: { adapter: 'local' } });
  runtime.start();
  try { assert.equal(runtime.adapter, null); assert.equal(runtime.stopped, false); }
  finally { runtime.stop(); }
});

test('saving API preferences preserves event routing for the selected conversation', async t => {
  const userData = await fixture(t);
  const events = [];
  const config = { preset: 'ollama', model: 'local' };
  const service = new CompanionService({ userData, defaultCwd: userData, apiConfig: config,
    onPetEvent: event => events.push(event.type) });
  t.after(() => service.cleanup());
  const thread = await service.create({ cwd: userData });
  await service.select(thread.id);
  const boot = await service.setApiConfig({ ...config, temperature: .5 });
  assert.equal(boot.selected, thread.id);
  service.api.emit('event', { method: 'turn/started', params: { threadId: thread.id, turn: { id: 'sample' } } });
  service.api.emit('event', { method: 'turn/completed', params: { threadId: thread.id, turn: { status: 'completed' } } });
  assert.deepEqual(events, ['turn.started', 'turn.completed']);
});
