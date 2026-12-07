import { EventEmitter } from 'node:events';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { CodexClient } from './codex-client.js';

const IMAGE_TYPES = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif']);
const MAX_BYTES = 20 * 1024 * 1024;
const APPROVAL_METHODS = new Set(['item/commandExecution/requestApproval', 'item/fileChange/requestApproval']);
const OWNED_ATTACHMENT = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(?:wav|png|jpe?g|webp|gif)$/i;

function identity(value, label = '标识') {
  if (typeof value !== 'string' || !value.length || value.length > 200) throw new Error(`${label}无效`);
  return value;
}

export class ChatService extends EventEmitter {
  constructor({ userData, client = new CodexClient(), onPetEvent = () => {} }) {
    super();
    this.client = client;
    this.root = path.join(userData, 'chat-attachments');
    this.attachments = new Map();
    this.requests = new Map();
    this.active = new Map();
    this.sending = new Set();
    this.uncertain = new Set();
    this.selected = null;
    this.created = new Set();
    this.versions = new Map();
    this.workers = new Set();
    this.storageReady = this.prepareStorage().catch((error) => { this.storageError = error; });
    this.onPetEvent = onPetEvent;
    client.on('notification', (message) => this.notification(message));
    client.on('request', (message) => this.serverRequest(message));
    client.on('disconnected', () => {
      const interrupted = this.active.size > 0 || this.sending.size > 0;
      for (const threadId of this.active.keys()) this.uncertain.add(threadId);
      this.active.clear();
      this.requests.clear();
      this.emit('event', { method: 'connection/lost', params: {} });
      if (interrupted) this.onPetEvent({ type: 'turn.failed', message: '会话连接已断开，请打开对话查看状态' });
    });
  }

  async call(method, params) {
    await this.client.connect();
    return this.client.request(method, params);
  }

  async bootstrap() {
    const projects = [];
    const models = [];
    for (const [method, target] of [['project/list', projects], ['model/list', models]]) {
      let cursor = null;
      do {
        const page = await this.call(method, { cursor, limit: 100 });
        target.push(...page.data);
        cursor = page.nextCursor;
      } while (cursor);
    }
    return {
      projects, models, selected: this.selected,
      active: Object.fromEntries(this.active), uncertain: [...this.uncertain],
      requests: [...this.requests.values()],
    };
  }

  threads({ projectId, cwd, cursor = null, searchTerm = '' } = {}) {
    return this.call('thread/list', {
      limit: 40, cursor, sortKey: 'updated_at', sortDirection: 'desc',
      modelProviders: [], sourceKinds: ['cli', 'vscode', 'appServer'], archived: false,
      ...(projectId ? { projectId: identity(projectId, '项目') } : {}),
      ...(cwd ? { cwd } : {}),
      ...(searchTerm ? { searchTerm: String(searchTerm).slice(0, 200) } : {}),
    });
  }

  async read({ threadId, cursor = null }) {
    identity(threadId, '聊天');
    const version = this.versions.get(threadId);
    const [metadata, page] = await Promise.all([
      this.call('thread/read', { threadId }),
      this.call('thread/turns/list', { threadId, cursor, limit: 15, itemsView: 'full', sortDirection: 'desc' }),
    ]);
    if (!cursor && version === this.versions.get(threadId)) {
      const running = page.data.find((turn) => turn.status === 'inProgress');
      if (running) this.active.set(threadId, running.id);
      else this.active.delete(threadId);
      this.uncertain.delete(threadId);
    }
    return { thread: metadata.thread, ...page, activeTurnId: this.active.get(threadId) ?? null };
  }

  async create({ projectId, cwd, model, ephemeral = false } = {}) {
    let workspace = cwd;
    if (projectId) {
      const result = await this.call('project/read', { projectId: identity(projectId, '项目') });
      workspace = result.project?.roots?.[0]?.path;
      if (!workspace) throw new Error('此项目没有本地工作目录，请选择本地项目或文件夹');
    }
    if (!workspace || !path.isAbsolute(workspace) || !(await fs.stat(workspace)).isDirectory()) {
      throw new Error('请选择一个有效的本地项目文件夹');
    }
    const result = await this.call('thread/start', {
      cwd: workspace, ...(projectId ? { projectId } : {}),
      ...(model ? { model: identity(model, '模型') } : {}),
      historyMode: 'paginated',
      ...(ephemeral ? { ephemeral: true } : {}),
    });
    this.created.add(result.thread.id);
    return result.thread;
  }

  select(threadId) { this.selected = threadId ? identity(threadId, '聊天') : null; }

  async send({ threadId, text = '', attachmentIds = [], model, clientMessageId }) {
    identity(threadId, '聊天');
    if (typeof text !== 'string' || text.length > 200000) throw new Error('文字过长');
    if (!Array.isArray(attachmentIds) || attachmentIds.length > 8) throw new Error('每次最多 8 个附件');
    if (this.sending.has(threadId) || this.active.has(threadId)) throw new Error('聊天正在处理中，请等待完成或先停止');
    if (this.uncertain.has(threadId)) throw new Error('上次发送结果尚未确认，请先刷新此聊天记录');
    const records = attachmentIds.map((id) => {
      const record = this.attachments.get(id);
      if (!record || record.type !== 'image') throw new Error('图片附件失效，请重新添加');
      return record;
    });
    const input = [];
    if (text.trim()) input.push({ type: 'text', text, text_elements: [] });
    input.push(...records.map((record) => ({ type: 'localImage', path: record.path })));
    if (!input.length) throw new Error('请先输入文字或添加图片');
    this.sending.add(threadId);
    try {
      if (!this.created.has(threadId)) {
        const history = await this.call('thread/turns/list', { threadId, limit: 1, itemsView: 'summary' });
        if (history.data.some((turn) => turn.status === 'inProgress')) throw new Error('此聊天已有进行中的任务，请在原窗口处理完后再发送');
      }
      if (!this.created.has(threadId)) {
        const resumed = await this.call('thread/resume', { threadId, excludeTurns: true });
        if (resumed.thread.status?.type === 'active') throw new Error('此聊天已有进行中的任务');
      }
      let result;
      const version = this.versions.get(threadId);
      for (const record of records) record.used = true;
      try {
        result = await this.call('turn/start', {
          threadId, input, clientUserMessageId: identity(clientMessageId, '消息'),
          ...(model ? { model: identity(model, '模型') } : {}),
        });
      } catch (error) {
        if (error.code === 'RESULT_UNKNOWN' || !this.client.ready) this.uncertain.add(threadId);
        else for (const record of records) record.used = false;
        throw error;
      }
      if (result.turn.status === 'inProgress' && version === this.versions.get(threadId)) this.active.set(threadId, result.turn.id);
      this.created.delete(threadId);
      return result;
    } finally { this.sending.delete(threadId); }
  }

  async interrupt({ threadId }) {
    const turnId = this.active.get(identity(threadId));
    if (!turnId) throw new Error('没有可停止的当前任务，请刷新聊天');
    return this.call('turn/interrupt', { threadId, turnId });
  }

  notification(message) {
    const { method, params = {} } = message;
    if (params.threadId && ['turn/started', 'turn/completed'].includes(method)) this.versions.set(params.threadId, (this.versions.get(params.threadId) ?? 0) + 1);
    if (method === 'turn/started') { this.active.set(params.threadId, params.turn.id); this.created.delete(params.threadId); }
    if (method === 'turn/completed') {
      this.active.delete(params.threadId);
      for (const [key, request] of this.requests) {
        if (request.params.threadId === params.threadId && request.params.turnId === params.turn.id) this.requests.delete(key);
      }
    }
    if (method === 'serverRequest/resolved') this.requests.delete(String(params.requestId));
    if (params.threadId === this.selected) {
      if (method === 'turn/started') this.onPetEvent({ type: 'turn.started' });
      if (method === 'item/completed' && params.item?.type === 'agentMessage') this.onPetEvent({ type: 'agent.message', text: params.item.text });
      if (method === 'turn/completed') this.onPetEvent({
        type: params.turn.status === 'completed' ? 'turn.completed' : 'turn.failed',
        message: params.turn.error?.message ?? '任务已停止',
      });
      if (['item/started', 'item/completed'].includes(method) && ['commandExecution', 'fileChange', 'mcpToolCall'].includes(params.item?.type)) {
        this.onPetEvent({ type: method === 'item/started' ? 'tool.started' : 'tool.finished', id: params.item.id, name: params.item.tool ?? params.item.type });
      }
    }
    this.emit('event', message);
  }

  serverRequest(message) {
    if (message.method === 'currentTime/read') {
      this.client.respond(message.id, { currentTimeAt: Math.floor(Date.now() / 1000) });
      return;
    }
    if (!APPROVAL_METHODS.has(message.method) && message.method !== 'item/tool/requestUserInput') {
      this.client.reject(message.id);
      return;
    }
    const key = String(message.id);
    this.requests.set(key, { ...message, wireId: message.id, id: key });
    if (message.params.threadId === this.selected) this.onPetEvent({ type: 'approval.requested', id: key, summary: 'Codex 对话需要你确认' });
    this.emit('event', { method: 'client/request', params: { ...message, id: key } });
  }

  answer({ id, decision, answers }) {
    const request = this.requests.get(identity(id));
    if (!request) throw new Error('此请求已过期，请刷新聊天');
    let result;
    if (APPROVAL_METHODS.has(request.method)) {
      const available = request.params.availableDecisions ?? ['accept', 'decline', 'cancel'];
      if (!['accept', 'decline', 'cancel'].includes(decision) || !available.includes(decision)) throw new Error('无效审批选项');
      result = { decision };
    } else {
      result = { answers: Object.create(null) };
      for (const question of request.params.questions) {
        const values = answers?.[question.id];
        if (!Array.isArray(values) || !values.length || values.some((value) => typeof value !== 'string' || value.length > 10000)) throw new Error('请回答所有问题');
        result.answers[question.id] = { answers: values };
      }
    }
    this.client.respond(request.wireId, result);
    this.requests.delete(id);
    if (request.params.threadId === this.selected) this.onPetEvent({ type: 'approval.resolved' });
    return { ok: true };
  }

  async importBytes({ name, bytes, kind = 'image' }) {
    if (!(bytes instanceof Uint8Array) && !Array.isArray(bytes)) throw new Error('无效附件数据');
    if (!['image', 'audio'].includes(kind)) throw new Error('不支持此附件类型');
    if (bytes.length > MAX_BYTES) throw new Error('附件超过 20 MB');
    const buffer = Buffer.from(bytes ?? []);
    const extension = path.extname(String(name)).toLowerCase();
    if (!buffer.length || buffer.length > MAX_BYTES) throw new Error('每个附件必须为 1 字节至 20 MB');
    if (this.attachments.size >= 80) throw new Error('附件缓存已满，请移除未使用附件或重启桌宠');
    if (kind === 'audio' ? extension !== '.wav' : !IMAGE_TYPES.has(extension)) throw new Error('不支持此附件类型');
    if (kind === 'audio' && (buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WAVE')) throw new Error('录音必须是 WAV 格式');
    if (kind === 'image') {
      const signature = buffer.toString('hex', 0, 4);
      const actual = signature === '89504e47' ? '.png' : signature.startsWith('ffd8ff') ? '.jpg'
        : buffer.toString('ascii', 0, 3) === 'GIF' ? '.gif'
          : buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP' ? '.webp' : '';
      if (!actual || (extension === '.jpeg' ? '.jpg' : extension) !== actual) throw new Error('图片内容与文件类型不匹配');
    }
    await this.storageReady;
    if (this.storageError) throw new Error('附件缓存目录不可写，请检查应用目录权限');
    const id = randomUUID();
    const file = path.join(this.root, `${id}${extension}`);
    await fs.writeFile(file, buffer, { mode: 0o600 });
    const record = { id, name: path.basename(String(name)).slice(0, 160), path: file, size: buffer.length, type: kind, used: false };
    this.attachments.set(id, record);
    return { id, name: record.name, size: record.size, type: kind };
  }

  async importImage(file) {
    const stats = await fs.stat(file);
    if (!stats.isFile() || stats.size > MAX_BYTES) throw new Error('图片超过 20 MB');
    return this.importBytes({ name: path.basename(file), bytes: await fs.readFile(file) });
  }

  attachmentRecord(id) {
    return this.attachments.get(String(id)) ?? null;
  }

  async markAttachmentUsed(id) {
    const record = this.attachments.get(String(id));
    if (!record) return false;
    try {
      await fs.unlink(record.path);
    } catch (error) {
      if (error?.code !== 'ENOENT') {
        console.error('[codex-pet] failed to release attachment', record.path, error);
        throw error;
      }
    }
    this.attachments.delete(String(id));
    return true;
  }

  async prepareStorage() {
    await fs.mkdir(this.root, { recursive: true });
    const entries = await fs.readdir(this.root, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile() || !OWNED_ATTACHMENT.test(entry.name)) continue;
      try {
        await fs.unlink(path.join(this.root, entry.name));
      } catch (error) {
        console.error('[codex-pet] failed to remove abandoned attachment', entry.name, error);
      }
    }
  }

  async removeAttachment(id) {
    const record = this.attachments.get(String(id));
    if (!record) return false;
    try {
      await fs.unlink(record.path);
    } catch (error) {
      if (error?.code !== 'ENOENT') {
        console.error('[codex-pet] failed to remove attachment', record.path, error);
        throw error;
      }
    }
    this.attachments.delete(String(id));
    return true;
  }

  async transcribe(id) {
    const record = this.attachments.get(identity(id));
    if (!record || record.type !== 'audio') throw new Error('语音附件已失效');
    if (process.platform !== 'win32') throw new Error('当前离线语音转写需要 Windows 中文语音识别组件');
    const script = fileURLToPath(new URL('../../scripts/transcribe-windows.ps1', import.meta.url));
    const text = await new Promise((resolve, reject) => {
      const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, '-AudioPath', record.path], { windowsHide: true });
      this.workers.add(child);
      let output = '';
      child.stdout.setEncoding('utf8');
      child.stdout.on('data', (chunk) => { output += chunk; });
      child.stderr.resume();
      const timer = setTimeout(() => { child.kill(); reject(new Error('语音转写超时，请使用更短的录音')); }, 90000);
      child.on('error', (error) => { clearTimeout(timer); reject(error); });
      child.on('exit', (code) => {
        this.workers.delete(child);
        clearTimeout(timer);
        try {
          const result = JSON.parse(output.replace(/^\uFEFF/, '').trim());
          if (code || !result.text) reject(new Error(result.error ?? '没有识别到语音，请重试或直接输入文字'));
          else resolve(result.text);
        } catch { reject(new Error('Windows 语音转写不可用，请检查中文语音识别组件')); }
      });
    });
    await this.removeAttachment(id);
    return { text };
  }

  async cleanup() {
    for (const worker of this.workers) worker.kill();
    this.client.close();
    await this.storageReady;
    for (const record of this.attachments.values()) {
      try {
        await fs.unlink(record.path);
      } catch (error) {
        if (error?.code !== 'ENOENT') {
          console.error('[codex-pet] failed to clean up attachment', record.path, error);
        }
      }
    }
    this.attachments.clear();
  }
}
