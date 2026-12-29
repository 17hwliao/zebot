import { EventEmitter } from 'node:events';
import { WorkspaceStore } from './workspaces.js';
import { ChatService } from './chat-service.js';
import { ApiChatService } from './api-provider.js';

export class CompanionService extends EventEmitter {
  constructor({
    userData,
    defaultCwd,
    searchRoots,
    onPetEvent,
    onPetControl,
    attachmentService,
    apiConfig,
    apiService,
  }) {
    super();
    this.workspaces = new WorkspaceStore({ userData, defaultCwd, searchRoots });
    this.files = attachmentService ?? new ChatService({ userData });
    this.onPetEvent = onPetEvent ?? (() => {});
    this.turns = new Map();
    this.sending = new Set();
    this.factories = new Map([
      ['api', () => this.api],
      ['codex', () => this.files],
    ]);
    this.api = apiService ?? new ApiChatService({
      userData,
      config: apiConfig,
      getAttachment: (id) => this.files.attachmentRecord(id),
      markAttachmentUsed: (id) => this.files.markAttachmentUsed(id),
      onPetEvent: event => event.type === 'pet.control' && onPetControl
        ? onPetControl(event.control)
        : this.onPetEvent(event),
    });
    this.provider = null;
    this.providerId = null;
    this.connected = false;
    this.connecting = false;
    this.providerInfo = null;
    this.selected = null;
    this.forward = (event) => {
      if (event.method === 'connection/lost') {
        this.connected = false;
        if (this.turns.has(this.selected)) this.onPetEvent({ type: 'turn.failed', message: '会话连接已断开' });
        this.turns.clear();
      }
      this.petEvent(event);
      this.emit('event', event);
    };
    this.api.on('event', this.forward);
  }

  activeProvider() {
    return this.provider ?? this.api;
  }

  petEvent({ method, params = {} }) {
    if (method === 'turn/started') this.turns.set(params.threadId, params.turn.id);
    if (method === 'turn/completed') this.turns.delete(params.threadId);
    const threadId = method === 'client/request' ? params.params?.threadId : params.threadId;
    if (!this.selected || threadId !== this.selected) return;
    if (method === 'turn/started') this.onPetEvent({ type: 'turn.started' });
    if (method === 'item/completed' && params.item?.type === 'agentMessage') this.onPetEvent({ type: 'agent.message', text: params.item.text });
    if (method === 'turn/completed') this.onPetEvent({ type: params.turn.status === 'completed' ? 'turn.completed' : 'turn.failed', message: params.turn.error?.message ?? '任务已停止' });
    if (['item/started', 'item/completed'].includes(method) && ['commandExecution', 'fileChange', 'mcpToolCall'].includes(params.item?.type)) {
      this.onPetEvent({ type: method === 'item/started' ? 'tool.started' : 'tool.finished', id: params.item.id, name: params.item.tool ?? params.item.type });
    }
    if (method === 'client/request') this.onPetEvent({ type: 'approval.requested', id: params.id, summary: '会话需要你确认' });
    if (method === 'serverRequest/resolved') this.onPetEvent({ type: 'approval.resolved' });
  }

  registerProvider(id, factory) {
    if (typeof id !== 'string' || typeof factory !== 'function' || this.factories.has(id)) throw new Error('无效会话适配器');
    this.factories.set(id, factory);
  }

  async connect({ providerId, config: providerConfig } = {}) {
    if (this.provider || this.connecting) throw new Error('当前已有会话适配器，请先断开');
    const factory = this.factories.get(providerId);
    if (!factory) throw new Error('此会话适配器尚未接入');
    this.connecting = true;
    let provider;
    try {
      if (providerId === 'api' && providerConfig !== undefined) this.api.setConfig(providerConfig);
      provider = await factory({ attachments: this.files });
      this.providerInfo = await provider.bootstrap();
      this.provider = provider;
      this.providerId = providerId;
      this.connected = true;
      if (provider !== this.api) provider.on('event', this.forward);
      return await this.bootstrap();
    } catch (error) {
      if (provider && provider !== this.api) provider?.client?.close();
      throw error;
    } finally {
      this.connecting = false;
    }
  }

  async disconnect() {
    if (this.connecting) throw new Error('请等待当前连接结束');
    if (this.active.size || this.sending.size || this.provider?.sending?.size) throw new Error('请先停止当前任务再断开连接');
    if (this.provider && this.provider !== this.api) {
      this.provider.off('event', this.forward);
      this.provider.client?.close();
    }
    this.provider = null;
    this.providerId = null;
    this.providerInfo = null;
    this.connected = false;
    this.selected = null;
    return this.bootstrap();
  }

  get active() {
    const provider = this.activeProvider();
    return new Map([...(provider?.active ?? []), ...this.turns]);
  }

  async bootstrap() {
    await this.workspaces.ready;
    const provider = this.activeProvider();
    const info = await provider.bootstrap();
    if (this.provider) this.providerInfo = info;
    const projects = [...this.workspaces.projects];
    for (const item of info?.projects ?? []) {
      if (!projects.some((existing) => existing.roots[0]?.path === item.roots[0]?.path)) projects.push(item);
    }
    const usingApi = provider === this.api;
    const configured = usingApi ? Boolean(info?.configured) : true;
    return {
      projects,
      models: info?.models ?? [],
      selected: this.selected ?? info?.selected ?? null,
      active: Object.fromEntries(this.active),
      uncertain: [...(provider.uncertain ?? [])],
      requests: [...(provider.requests?.values() ?? [])],
      workspace: this.workspaces.projects[0] ?? null,
      backend: {
        id: usingApi ? 'api' : this.providerId,
        connected: true,
        ready: Boolean(info?.ready && configured),
        configured,
        label: !usingApi
          ? (info?.label ?? (this.providerId === 'codex' ? '本机 Codex' : '会话已连接'))
          : configured
            ? `${info?.label ?? 'API'} · ${this.api.config?.model ?? info?.models?.[0]?.model ?? ''}`.trim()
            : '未配置 API',
      },
    };
  }

  requireProvider() {
    return this.activeProvider();
  }

  localProject(id) {
    return this.workspaces.projects.find((item) => item.id === id);
  }

  threads(payload = {}) {
    const local = this.localProject(payload.projectId);
    return this.requireProvider().threads(local ? { ...payload, projectId: undefined, cwd: local.roots[0].path } : payload);
  }

  create(payload = {}) {
    const local = this.localProject(payload.projectId);
    return this.requireProvider().create(local ? { ...payload, projectId: undefined, cwd: local.roots[0].path } : payload);
  }

  read(payload) {
    return this.requireProvider().read(payload);
  }

  async send(payload) {
    const provider = this.requireProvider();
    if (this.sending.has(payload.threadId) || this.active.has(payload.threadId)) throw new Error('此对话正在处理中');
    this.sending.add(payload.threadId);
    try {
      return await provider.send(payload);
    } finally {
      this.sending.delete(payload.threadId);
    }
  }

  interrupt(payload) {
    return this.requireProvider().interrupt(payload);
  }

  async answer(payload) {
    const provider = this.requireProvider();
    const selected = provider.requests?.get(String(payload.id))?.params.threadId ?? this.selected;
    const result = await provider.answer(payload);
    if (selected && selected === this.selected) this.onPetEvent({ type: 'approval.resolved' });
    return result;
  }

  async select(threadId) {
    this.selected = threadId;
    await this.requireProvider().select(threadId);
  }

  async setApiConfig(config) {
    this.api.setConfig(config);
    this.providerInfo = null;
    return this.bootstrap();
  }

  async fetchApiModels(config) {
    if (typeof this.api.fetchModels !== 'function') throw new Error('当前 API 适配器不支持拉取模型');
    if (!config || typeof config !== 'object' || Array.isArray(config)) throw new Error('API 配置无效');
    return this.api.fetchModels(config);
  }

  async testApi(config) {
    if (typeof this.api.testConnection !== 'function') throw new Error('当前 API 适配器不支持连接检查');
    return this.api.testConnection(config);
  }

  async clearMemory() {
    if (typeof this.api.clearMemory !== 'function') throw new Error('当前 API 适配器不支持清空记忆');
    await this.api.clearMemory();
    this.selected = null;
    this.turns.clear();
  }

  isUncertain(threadId) {
    return Boolean(threadId && this.activeProvider()?.uncertain?.has(threadId));
  }

  importBytes(payload) {
    return this.files.importBytes(payload);
  }

  importImage(file) {
    return this.files.importImage(file);
  }

  removeAttachment(id) {
    return this.files.removeAttachment(id);
  }

  transcribe(id) {
    return this.files.transcribe(id);
  }

  async cleanup() {
    this.api.off('event', this.forward);
    if (this.provider && this.provider !== this.api) {
      this.provider.off('event', this.forward);
      await this.provider.cleanup();
    }
    await this.files.cleanup();
    await this.api.cleanup();
  }
}
