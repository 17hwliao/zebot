import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CodexClient } from '../src/main/codex-client.js';
import { ChatService } from '../src/main/chat-service.js';

const client = new CodexClient();
const userData = await fs.mkdtemp(path.join(os.tmpdir(), 'zebot-codex-probe-'));
const service = new ChatService({ client, userData });
let threadId;
let turnTimer;
try {
  await client.connect();
  const projects = await client.request('project/list', { limit: 100 });
  const threads = await client.request('thread/list', { limit: 2, sourceKinds: ['cli', 'vscode', 'appServer'], modelProviders: [] });
  const models = await client.request('model/list', { limit: 100 });
  const report = { connected: true, projects: projects.data.length, threadsRead: threads.data.length, models: models.data.length };
  if (process.argv.includes('--send')) {
    const thread = await service.create({ cwd: os.tmpdir(), ephemeral: true });
    threadId = thread.id;
    let text = '';
    const completed = new Promise((resolve, reject) => {
      turnTimer = setTimeout(() => reject(new Error('Live turn exceeded 90 seconds')), 90000);
      client.on('request', (request) => {
        if (service.requests.has(String(request.id))) service.answer({ id: String(request.id), decision: 'decline' });
      });
      client.on('notification', ({ method, params }) => {
        if (params?.threadId !== threadId) return;
        if (method === 'item/agentMessage/delta') text += params.delta;
        if (method === 'turn/completed') {
          clearTimeout(turnTimer);
          if (params.turn.status !== 'completed') reject(new Error(params.turn.error?.message ?? params.turn.status));
          else resolve();
        }
      });
    });
    completed.catch(() => {});
    const image = fileURLToPath(new URL('../assets/tray.png', import.meta.url));
    const attachment = await service.importImage(image);
    await service.send({ threadId, text: '这是客户端连通性测试。不要调用任何工具。请只回复 ZENBOT_OK，并简短说明附图的主要颜色。', attachmentIds: [attachment.id], clientMessageId: crypto.randomUUID() });
    await completed;
    report.liveImageTurn = { completed: true, streamed: text.length > 0, reply: text };
    console.log(JSON.stringify(report));
  } else console.log(JSON.stringify(report));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  clearTimeout(turnTimer);
  if (threadId) await client.request('thread/unsubscribe', { threadId }).catch(() => {});
  await service.cleanup();
}
