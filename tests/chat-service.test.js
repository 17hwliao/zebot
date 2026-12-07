import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ChatService } from '../src/main/chat-service.js';
import { PetStateMachine } from '../src/core/pet-state.js';
import { pcmToWav } from '../src/renderer/audio-input.js';

class FakeClient extends EventEmitter {
  ready = true;
  calls = [];
  responses = [];
  async connect() {}
  async request(method, params) {
    this.calls.push({ method, params });
    return this.handler?.(method, params) ?? (method === 'thread/resume' ? { thread: { status: { type: 'idle' } } }
      : method === 'turn/start' ? { turn: { id: 'turn', status: 'inProgress', items: [] } } : { data: [], nextCursor: null });
  }
  respond(id, result) { this.responses.push({ id, result }); }
  reject(id) { this.responses.push({ id, rejected: true }); }
  close() {}
}

async function fixture(context) {
  const userData = await fs.mkdtemp(path.join(os.tmpdir(), 'zebot-chat-test-'));
  const client = new FakeClient();
  const petEvents = [];
  const service = new ChatService({ userData, client, onPetEvent: (event) => petEvents.push(event) });
  context.after(async () => { await service.cleanup(); await fs.rm(userData, { recursive: true, force: true }); });
  return { userData, client, service, petEvents };
}

test('send refuses duplicate starts and maps only selected thread to pet events', async (context) => {
  const { service, client, petEvents } = await fixture(context);
  let release;
  client.handler = (method) => method === 'thread/turns/list' ? new Promise((resolve) => { release = () => resolve({ data: [] }); }) : undefined;
  service.select('thread');
  const sending = service.send({ threadId: 'thread', text: 'hello', clientMessageId: 'client-message' });
  await new Promise((resolve) => setImmediate(resolve));
  await assert.rejects(service.send({ threadId: 'thread', text: 'hello', clientMessageId: 'duplicate' }), /正在处理/);
  release(); await sending;
  assert.equal(client.calls.filter((entry) => entry.method === 'turn/start').length, 1);
  const payload = client.calls.find((entry) => entry.method === 'turn/start').params;
  assert.deepEqual(payload.input, [{ type: 'text', text: 'hello', text_elements: [] }]);
  assert.equal(payload.approvalPolicy, undefined);
  assert.equal(payload.sandboxPolicy, undefined);
  client.emit('notification', { method: 'turn/started', params: { threadId: 'other', turn: { id: 'other-turn' } } });
  assert.equal(petEvents.length, 0);
  client.emit('notification', { method: 'turn/completed', params: { threadId: 'thread', turn: { id: 'turn', status: 'completed' } } });
  assert.equal(service.active.has('thread'), false);
  assert.equal(petEvents.at(-1).type, 'turn.completed');
});

test('send timeout keeps uncertain state and image files until history is checked', async (context) => {
  const { service, client, userData } = await fixture(context);
  const image = await service.importBytes({ name: 'image.png', bytes: Buffer.from('89504e470d0a1a0a', 'hex') });
  client.handler = (method) => {
    if (method === 'turn/start') throw Object.assign(new Error('timeout'), { code: 'RESULT_UNKNOWN' });
    return undefined;
  };
  await assert.rejects(service.send({ threadId: 'thread', text: 'image', attachmentIds: [image.id], clientMessageId: 'client-message' }), /timeout/);
  assert.equal(service.uncertain.has('thread'), true);
  await assert.rejects(service.send({ threadId: 'thread', text: 'again', clientMessageId: 'again' }), /先刷新/);
  assert.equal((await fs.readdir(path.join(userData, 'chat-attachments'))).length, 1);
  client.handler = (method) => method === 'thread/read' ? { thread: { id: 'thread' } } : undefined;
  await service.read({ threadId: 'thread' });
  assert.equal(service.uncertain.has('thread'), false);
});

test('approval answers are explicit, keep wire id type, and unknown requests are rejected', async (context) => {
  const { service, client } = await fixture(context);
  client.emit('request', { id: 8, method: 'item/commandExecution/requestApproval', params: { threadId: 'thread', availableDecisions: ['accept', 'decline'] } });
  assert.equal(client.responses.length, 0);
  assert.throws(() => service.answer({ id: '8', decision: 'acceptForSession' }), /无效/);
  service.answer({ id: '8', decision: 'decline' });
  assert.deepEqual(client.responses[0], { id: 8, result: { decision: 'decline' } });
  client.emit('request', { id: 'tool', method: 'item/tool/requestUserInput', params: { questions: [{ id: 'choice' }] } });
  assert.throws(() => service.answer({ id: 'tool', answers: {} }), /回答所有/);
  service.answer({ id: 'tool', answers: { choice: ['option'] } });
  assert.deepEqual(client.responses[1].result.answers.choice, { answers: ['option'] });
  client.emit('request', { id: 10, method: 'item/tool/call', params: {} });
  assert.equal(client.responses.at(-1).rejected, true);
});

test('attachments reject arbitrary paths, wrong signatures and oversized data; pending files are removed', async (context) => {
  const { service, userData } = await fixture(context);
  await assert.rejects(service.importBytes({ name: 'secret.png', bytes: Buffer.from('not png') }), /类型不匹配/);
  await assert.rejects(service.importBytes({ name: 'secret.exe', bytes: Buffer.from('data') }), /不支持/);
  await assert.rejects(service.importBytes({ name: 'huge.png', bytes: new Uint8Array(20 * 1024 * 1024 + 1) }), /20 MB/);
  await assert.rejects(service.send({ threadId: 'thread', attachmentIds: ['C:/secret.png'], clientMessageId: 'message' }), /附件失效/);
  const audio = await service.importBytes({ name: 'voice.wav', kind: 'audio', bytes: pcmToWav(new Float32Array(160)) });
  assert.equal(audio.type, 'audio');
  assert.equal(audio.path, undefined);
  await service.removeAttachment(audio.id);
  assert.deepEqual(await fs.readdir(path.join(userData, 'chat-attachments')), []);
});

test('a successful provider send can retire an attachment without leaking its local file', async (context) => {
  const { service, userData } = await fixture(context);
  const image = await service.importBytes({
    name: 'used.png',
    bytes: Buffer.from('89504e470d0a1a0a', 'hex'),
  });
  assert.equal(await service.markAttachmentUsed(image.id), true);
  assert.equal(await service.markAttachmentUsed(image.id), false);
  assert.equal(service.attachmentRecord(image.id), null);
  assert.deepEqual(await fs.readdir(path.join(userData, 'chat-attachments')), []);
});

test('an attachment unlink failure keeps the record for a later cleanup retry', async (context) => {
  const { service } = await fixture(context);
  const image = await service.importBytes({
    name: 'locked.png',
    bytes: Buffer.from('89504e470d0a1a0a', 'hex'),
  });
  const record = service.attachmentRecord(image.id);
  await fs.unlink(record.path);
  await fs.mkdir(record.path);
  const originalError = console.error;
  console.error = () => {};
  context.after(() => { console.error = originalError; });
  try {
    await assert.rejects(
      service.markAttachmentUsed(image.id),
      (error) => ['EACCES', 'EPERM', 'EISDIR'].includes(error.code),
    );
    assert.equal(service.attachmentRecord(image.id), record);
    assert.equal(record.used, false);
  } finally {
    console.error = originalError;
    await fs.rmdir(record.path);
  }
});

test('late send response cannot resurrect a completed turn', async (context) => {
  const { service, client } = await fixture(context);
  client.handler = (method) => {
    if (method === 'turn/start') {
      client.emit('notification', { method: 'turn/started', params: { threadId: 'thread', turn: { id: 'turn' } } });
      client.emit('notification', { method: 'turn/completed', params: { threadId: 'thread', turn: { id: 'turn', status: 'completed' } } });
      return { turn: { id: 'turn', status: 'inProgress' } };
    }
    return undefined;
  };
  await service.send({ threadId: 'thread', text: 'hello', clientMessageId: 'message' });
  assert.equal(service.active.has('thread'), false);
});

test('a newly started thread sends directly before any rollout exists', async (context) => {
  const { service, client } = await fixture(context);
  client.handler = (method) => method === 'thread/start' ? { thread: { id: 'fresh' } } : undefined;
  const thread = await service.create({ cwd: os.tmpdir(), ephemeral: true });
  await service.send({ threadId: thread.id, text: 'hello', clientMessageId: 'message' });
  assert.deepEqual(client.calls.map((call) => call.method), ['thread/start', 'turn/start']);
  assert.equal(client.calls[0].params.ephemeral, true);
});

test('startup only removes abandoned UUID attachments from its own cache', async (context) => {
  const { userData, service } = await fixture(context);
  await service.storageReady;
  const directory = path.join(userData, 'chat-attachments');
  const ownedAudio = '3fd035c5-1181-40e0-80cc-e0c9bfd3811e.wav';
  const ownedImage = 'e3b5beda-db59-40a8-85ed-2aca9e6da774.png';
  await fs.writeFile(path.join(directory, ownedAudio), 'old audio');
  await fs.writeFile(path.join(directory, ownedImage), 'old image');
  await fs.writeFile(path.join(directory, 'my-recording.wav'), 'unmanaged audio');
  await fs.writeFile(path.join(directory, 'image.png'), 'image');
  const next = new ChatService({ userData, client: new FakeClient() });
  await next.storageReady;
  assert.deepEqual((await fs.readdir(directory)).sort(), ['image.png', 'my-recording.wav']);
  await next.cleanup();
});

test('selecting another conversation clears pet busy state without reporting task success', () => {
  const machine = new PetStateMachine();
  machine.handle({ type: 'turn.started' });
  machine.handle({ type: 'approval.requested' });
  machine.handle({ type: 'session.selected', session: 'new-thread' });
  assert.equal(machine.state, 'idle');
  assert.equal(machine.turnActive, false);
  assert.equal(machine.approval, null);
  assert.equal(machine.bubble, null);
});

test('recorded WAV is mono 16 kHz PCM and clamps samples', () => {
  const wav = pcmToWav(new Float32Array([-2, -1, 0, 1, 2]));
  const view = new DataView(wav.buffer);
  assert.equal(Buffer.from(wav).toString('ascii', 0, 4), 'RIFF');
  assert.equal(view.getUint32(24, true), 16000);
  assert.equal(view.getUint16(22, true), 1);
  assert.equal(view.getInt16(44, true), -32768);
  assert.equal(view.getInt16(52, true), 32767);
});
