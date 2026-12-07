import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough, Writable } from 'node:stream';
import { CodexClient } from '../src/main/codex-client.js';

function fixture(timeout = 500) {
  const child = new EventEmitter();
  child.stdout = new PassThrough(); child.stderr = new PassThrough();
  const sent = [];
  child.stdin = new Writable({ write(chunk, encoding, done) { sent.push(JSON.parse(chunk.toString())); done(); } });
  child.kill = () => child.emit('exit', 0);
  const client = new CodexClient({ binary: 'fixture', timeout, spawnProcess: () => child });
  return { child, client, sent };
}

test('RPC reconstructs split JSONL frames, routes notifications and keeps numeric approval ids', async () => {
  const { child, client, sent } = fixture();
  const connecting = client.connect();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(sent[0].method, 'initialize');
  child.stdout.write('{"id":1,"result":{"userAgent":"');
  child.stdout.write('fixture"}}\n');
  await connecting;
  assert.equal(sent[1].method, 'initialized');
  const notifications = [];
  client.on('notification', (message) => notifications.push(message.method));
  client.on('request', (request) => client.respond(request.id, { decision: 'decline' }));
  child.stdout.write('{"method":"turn/started","params":{}}\n{"id":98,"method":"approval","params":{}}\n');
  assert.deepEqual(notifications, ['turn/started']);
  assert.equal(sent.at(-1).id, 98);
  const failed = client.request('thread/read', {});
  child.stdout.write(`${JSON.stringify({ id: sent.at(-1).id, error: { code: -32000, message: 'missing thread' } })}\n`);
  await assert.rejects(failed, { message: 'missing thread', code: -32000 });
  client.close();
});

test('timed out mutations are never replayed, and exit rejects pending reads', async () => {
  const { client, child, sent } = fixture(100);
  const connected = client.connect();
  await new Promise((resolve) => setImmediate(resolve));
  child.stdout.write('{"id":1,"result":{}}\n'); await connected;
  await assert.rejects(client.request('turn/start', {}), { code: 'RESULT_UNKNOWN' });
  assert.equal(sent.filter((message) => message.method === 'turn/start').length, 1);
  const reading = client.request('thread/list'); child.kill();
  await assert.rejects(reading, /连接已断开/);
  assert.equal(client.pending.size, 0);
});
