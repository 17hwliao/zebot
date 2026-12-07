import { EventEmitter } from 'node:events';
import { spawn } from 'node:child_process';
import { promises as fs } from 'node:fs';
import path from 'node:path';

export async function findCodexBinary() {
  if (process.env.CODEX_BINARY) return process.env.CODEX_BINARY;
  const base = path.join(process.env.LOCALAPPDATA ?? '', 'OpenAI', 'Codex', 'bin');
  try {
    const versions = await fs.readdir(base, { withFileTypes: true });
    const candidates = await Promise.all(versions.filter((entry) => entry.isDirectory()).map(async (entry) => {
      const file = path.join(base, entry.name, 'codex.exe');
      try { return { file, modified: (await fs.stat(file)).mtimeMs }; } catch { return null; }
    }));
    const latest = candidates.filter(Boolean).sort((left, right) => right.modified - left.modified)[0];
    if (latest) return latest.file;
  } catch {}
  return process.platform === 'win32' ? 'codex.exe' : 'codex';
}

export class CodexClient extends EventEmitter {
  constructor({ binary, mode = 'stdio', timeout = 30000, spawnProcess = spawn } = {}) {
    super();
    this.binary = binary;
    this.mode = mode;
    this.timeout = timeout;
    this.spawnProcess = spawnProcess;
    this.process = null;
    this.pending = new Map();
    this.sequence = 0;
    this.connection = null;
    this.ready = false;
  }

  async connect() {
    if (this.ready) return;
    if (this.connection) return this.connection;
    this.connection = this.open().finally(() => { this.connection = null; });
    return this.connection;
  }

  async open() {
    const binary = this.binary ?? await findCodexBinary();
    const child = this.spawnProcess(binary, this.mode === 'proxy'
      ? ['app-server', 'proxy'] : ['app-server', '--listen', 'stdio://'], {
      windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'],
    });
    this.process = child;
    let buffer = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      buffer += chunk;
      if (buffer.length > 64 * 1024 * 1024) {
        child.kill();
        return;
      }
      let boundary;
      while ((boundary = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 1);
        if (!line.trim()) continue;
        try { this.receive(JSON.parse(line)); } catch {}
      }
    });
    child.stderr.resume();
    child.stdin.on('error', () => {});
    const disconnect = () => {
      if (this.process !== child) return;
      this.ready = false;
      this.process = null;
      for (const pending of this.pending.values()) {
        clearTimeout(pending.timer);
        pending.reject(new Error('Codex 连接已断开；请刷新连接，发送结果不明时先查看聊天记录。'));
      }
      this.pending.clear();
      this.emit('disconnected');
    };
    child.once('error', disconnect);
    child.once('exit', disconnect);
    try {
      this.info = await this.request('initialize', {
        clientInfo: { name: 'zebot', title: 'Zenbot Desktop', version: '0.1.0' },
        capabilities: { experimentalApi: true },
      });
      this.write({ method: 'initialized', params: {} });
      this.ready = true;
    } catch (error) {
      child.kill();
      throw error;
    }
  }

  receive(message) {
    if (message.method) {
      this.emit(message.id === undefined ? 'notification' : 'request', message);
      return;
    }
    const pending = this.pending.get(message.id);
    if (!pending) return;
    this.pending.delete(message.id);
    clearTimeout(pending.timer);
    if (message.error) {
      const error = new Error(message.error.message ?? 'Codex 请求失败');
      error.code = message.error.code;
      pending.reject(error);
    } else pending.resolve(message.result);
  }

  write(message) {
    if (!this.process?.stdin.writable) throw new Error('Codex 尚未连接');
    this.process.stdin.write(`${JSON.stringify(message)}\n`);
  }

  request(method, params = {}) {
    const id = ++this.sequence;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        const error = new Error(`Codex ${method} 超时；结果可能仍在处理中，请刷新聊天核实，勿重复发送。`);
        error.code = 'RESULT_UNKNOWN';
        reject(error);
      }, this.timeout);
      this.pending.set(id, { resolve, reject, timer });
      try { this.write({ id, method, params }); } catch (error) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(error);
      }
    });
  }

  respond(id, result) { this.write({ id, result }); }
  reject(id, message = 'Zenbot 暂不支持此服务端请求') {
    this.write({ id, error: { code: -32601, message } });
  }
  close() { this.process?.kill(); }
}
