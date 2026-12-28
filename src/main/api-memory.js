import { randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { normalizePetActionInput, normalizePetControlInput } from '../core/pet-capabilities.js';

export const MAX_THREADS = 200;
export const MAX_TURNS_PER_THREAD = 500;

function safeTimestamp(value, fallback = 0) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : fallback;
}

function safeString(value, maxLength = 200000) {
  return typeof value === 'string' ? value.slice(0, maxLength) : '';
}

function normalizeAttachment(value) {
  if (!value || typeof value !== 'object' || typeof value.id !== 'string') return null;
  return {
    id: safeString(value.id, 200),
    name: safeString(value.name, 200),
    type: value.type === 'image' ? 'image' : safeString(value.type, 40),
    mime: safeString(value.mime, 100),
    size: Number.isFinite(value.size) ? Math.max(0, value.size) : 0,
  };
}

function normalizeAction(value) {
  if (!value || typeof value !== 'object') return null;
  if (!value.control) return normalizePetActionInput(value);
  const control = normalizePetControlInput(value.control);
  return control ? { control } : null;
}

function normalizeActionValue(value) {
  if (Array.isArray(value)) {
    return value.map(normalizeAction).filter(Boolean);
  }
  return normalizeAction(value);
}

function normalizeMessage(value, role, fallbackTime) {
  const message = value && typeof value === 'object' ? value : {};
  return {
    id: safeString(message.id, 200) || randomUUID(),
    role,
    text: safeString(message.text),
    attachments: Array.isArray(message.attachments)
      ? message.attachments.map(normalizeAttachment).filter(Boolean).slice(0, 8)
      : [],
    action: normalizeActionValue(message.action),
    ...(Array.isArray(message.actionItems)
      ? {
          actionItems: message.actionItems.slice(0, 32).map((action) => {
            const normalized = normalizeAction(action);
            if (!normalized) return null;
            return {
              ...normalized,
              id: safeString(action.id, 200) || randomUUID(),
              createdAt: safeTimestamp(action.createdAt, fallbackTime),
            };
          }).filter(Boolean),
        }
      : {}),
    createdAt: safeTimestamp(message.createdAt, fallbackTime),
  };
}

function normalizeTurn(value, fallbackTime) {
  const turn = value && typeof value === 'object' ? value : {};
  const statuses = new Set(['inProgress', 'completed', 'failed', 'interrupted']);
  const status = statuses.has(turn.status) ? turn.status : 'completed';
  const error = turn.error && typeof turn.error === 'object' && typeof turn.error.message === 'string'
    ? {
        message: safeString(turn.error.message, 2000),
        ...(typeof turn.error.code === 'string' ? { code: safeString(turn.error.code, 80) } : {}),
      }
    : null;
  return {
    id: safeString(turn.id, 200) || randomUUID(),
    status,
    ...(typeof turn.clientMessageId === 'string' && turn.clientMessageId
      ? { clientMessageId: safeString(turn.clientMessageId, 200) }
      : {}),
    user: normalizeMessage(turn.user, 'user', fallbackTime),
    assistant: normalizeMessage(turn.assistant, 'assistant', fallbackTime),
    error,
    createdAt: safeTimestamp(turn.createdAt, fallbackTime),
    updatedAt: safeTimestamp(turn.updatedAt, fallbackTime),
  };
}

function normalizeThread(value, fallbackTime) {
  if (!value || typeof value !== 'object') return null;
  const id = safeString(value.id, 200);
  if (!id) return null;
  const turns = Array.isArray(value.turns)
    ? value.turns.map((turn) => normalizeTurn(turn, fallbackTime))
    : [];
  return {
    id,
    name: safeString(value.name, 200) || '新对话',
    preview: safeString(value.preview, 500),
    cwd: safeString(value.cwd, 4096),
    projectId: typeof value.projectId === 'string' ? safeString(value.projectId, 200) : null,
    model: safeString(value.model, 200),
    createdAt: safeTimestamp(value.createdAt, fallbackTime),
    updatedAt: safeTimestamp(value.updatedAt, fallbackTime),
    turns,
  };
}

function newestFirst(left, right) {
  return (right.updatedAt - left.updatedAt)
    || (right.createdAt - left.createdAt)
    || right.id.localeCompare(left.id);
}

export class ApiMemory {
  constructor(userData, { now = Date.now } = {}) {
    if (typeof userData !== 'string' || !userData) throw new Error('会话数据目录无效');
    this.file = path.join(userData, 'api-memory.json');
    this.now = now;
    this.threads = [];
    this.selected = null;
    this.loadError = null;
    this.writeQueue = Promise.resolve();
    this.ready = this.load();
  }

  async load() {
    let raw;
    try {
      raw = await fs.readFile(this.file, 'utf8');
    } catch (error) {
      if (error?.code !== 'ENOENT') this.loadError = error;
      return;
    }
    try {
      const parsed = JSON.parse(raw.replace(/^\uFEFF/, ''));
      const source = Array.isArray(parsed) ? parsed : parsed?.threads;
      if (!Array.isArray(source)) return;
      const ids = new Set();
      for (const item of source) {
        const thread = normalizeThread(item, safeTimestamp(this.now(), 0));
        if (!thread || ids.has(thread.id)) continue;
        ids.add(thread.id);
        this.threads.push(thread);
      }
      if (!Array.isArray(parsed)) {
        const selected = typeof parsed?.selected === 'string' ? parsed.selected : null;
        this.selected = selected && this.threads.some((thread) => thread.id === selected) ? selected : null;
      }
      this.trim();
    } catch (error) {
      this.loadError = error;
      this.threads = [];
      this.selected = null;
    }
  }

  trim() {
    for (const thread of this.threads) this.trimTurns(thread);
    if (this.threads.length > MAX_THREADS) {
      const keep = new Set(
        this.threads
          .slice()
          .sort(newestFirst)
          .slice(0, MAX_THREADS)
          .map((thread) => thread.id),
      );
      this.threads = this.threads.filter((thread) => keep.has(thread.id));
    }
    if (this.selected && !this.threads.some((thread) => thread.id === this.selected)) {
      this.selected = null;
    }
  }

  trimTurns(thread) {
    if (thread.turns.length <= MAX_TURNS_PER_THREAD) return;
    const keep = new Set(
      thread.turns
        .slice()
        .sort(newestFirst)
        .slice(0, MAX_TURNS_PER_THREAD)
        .map((turn) => turn.id),
    );
    thread.turns = thread.turns.filter((turn) => keep.has(turn.id));
  }

  recoverInterruptedTurns() {
    const recovered = new Set();
    const updatedAt = typeof this.now === 'function' ? this.now() : Date.now();
    for (const thread of this.threads) {
      for (const turn of thread.turns) {
        if (turn.status !== 'inProgress') continue;
        turn.status = 'interrupted';
        turn.error = {
          message: '上次回复在应用退出前中断',
          code: 'INTERRUPTED',
        };
        turn.updatedAt = Math.max(turn.updatedAt, updatedAt);
        thread.updatedAt = Math.max(thread.updatedAt, updatedAt);
        recovered.add(thread.id);
      }
    }
    return recovered;
  }

  snapshot() {
    return {
      version: 1,
      selected: this.selected,
      threads: this.threads.map((thread) => ({
        id: thread.id,
        name: thread.name,
        preview: thread.preview,
        cwd: thread.cwd,
        projectId: thread.projectId,
        model: thread.model,
        createdAt: thread.createdAt,
        updatedAt: thread.updatedAt,
        turns: thread.turns.map((turn) => ({
          id: turn.id,
          status: turn.status,
          ...(turn.clientMessageId ? { clientMessageId: turn.clientMessageId } : {}),
          user: turn.user,
          assistant: turn.assistant,
          error: turn.error,
          createdAt: turn.createdAt,
          updatedAt: turn.updatedAt,
        })),
      })),
    };
  }

  async save() {
    this.trim();
    const payload = JSON.stringify(this.snapshot(), null, 2);
    const operation = this.writeQueue.then(() => this.writeAtomic(payload));
    this.writeQueue = operation.catch(() => {});
    return operation;
  }

  async writeAtomic(payload) {
    const directory = path.dirname(this.file);
    const temporary = path.join(
      directory,
      `.${path.basename(this.file)}.${process.pid}.${randomUUID()}.tmp`,
    );
    await fs.mkdir(directory, { recursive: true });
    try {
      await fs.writeFile(temporary, payload, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
      await fs.rename(temporary, this.file);
    } catch (error) {
      await fs.unlink(temporary).catch(() => {});
      throw error;
    }
  }

  async flush() {
    await this.ready;
    await this.writeQueue;
  }
}
