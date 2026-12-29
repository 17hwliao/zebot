import { createFoldedFrames } from './chat-folded-frame.js';
import { canResetBaseUrl, groupPresets, guideFor, isPlaceholderBaseUrl, normalizeRelayBaseUrl } from './chat-api-helpers.js';
import { createTransition } from './chat-transition.js';
import { installButtonSound } from './chat-sound.js';
import { audioFileToWav } from './audio-input.js';
import { resolveChromeToggleState, resolveComposerLayoutState, resolveComposerState } from './chat-composer-state.js';
import { formatThreadDate } from './date-format.js';
import { formatPetActionStatus, formatToolDetails, patchRenderedItem } from './chat-render-patch.js';

const elements = Object.fromEntries([...document.querySelectorAll('[id]')].map((element) => [element.id, element]));
export const folded = createFoldedFrames();
const sceneKey = 'zenbot.chat.scene';
const scenePicker = elements['chat-scene'];
function applyScene(scene) {
  const value = ['aurora', 'reading', 'studio'].includes(scene) ? scene : 'aurora';
  scenePicker.value = value;
  document.documentElement.dataset.pfScene = value;
}
try { applyScene(localStorage.getItem(sceneKey)); } catch { applyScene('aurora'); }
let savedScene = scenePicker.value;
let sceneTouched = false;
function rememberScene(value) {
  savedScene = value;
  try { localStorage.setItem(sceneKey, value); } catch { /* Optional first-frame cache. */ }
}
scenePicker.addEventListener('change', async () => {
  if (scenePicker.disabled) return;
  sceneTouched = true;
  const chatScene = scenePicker.value;
  applyScene(chatScene);
  const hadFocus = document.activeElement === scenePicker;
  scenePicker.disabled = true;
  showApiStatus('');
  try {
    const result = await api.settings({ chatScene });
    if (result.chatScene !== chatScene) throw new Error('配色未保存');
    rememberScene(chatScene);
  } catch {
    applyScene(savedScene);
    const message = '配色保存失败，已恢复上次配色，请重试';
    if (state.view === 'settings') showApiStatus(message, 'bad');
    else showError(new Error(message));
  } finally {
    scenePicker.disabled = false;
    if (hadFocus && document.activeElement === document.body && state.view === 'settings') {
      scenePicker.focus({ preventScroll: true });
    }
  }
});
folded.mount();
window.addEventListener('pagehide', () => folded.destroy(), { once: true });

const api = new Proxy({}, { get(_target, method) {
  if (method === 'onEvent') return window.companion.onEvent;
  return async (payload) => {
    const result = await window.companion[method](payload);
    if (!result.ok) {
      const error = new Error(result.error);
      error.code = result.code;
      error.uncertain = Boolean(result.uncertain);
      error.threadId = result.threadId;
      throw error;
    }
    return result.data;
  };
} });
const state = {
  chromeCollapsed: false, composerCompact: true,
  connected: false, projects: [], models: [], projectId: '', thread: null,
  backend: { connected: false, ready: false, id: null, label: '未连接会话' }, api: null, apiPresets: [], apiBusy: false, workspaceSearchVersion: 0,
  threads: [], threadCursor: null, listVersion: 0, readVersion: 0, bootVersion: 0,
  threadsLoading: true, view: 'chat', returnFocus: 'draft', modelsFetchVersion: 0,
  cwd: '', defaultCwd: '', histories: new Map(), drafts: new Map(),
  active: new Map(), uncertain: new Set(), requests: new Map(), sending: false,
  processingAudio: false, recording: null, recordStarting: false, importing: false, searchTimer: null,
};
let scheduledRender = false;
let scheduledPatch = false;
let renderedThreadId = null;
const renderedNodes = new Map();
const pendingLivePatches = new Set();
const UNCERTAIN_ERROR_CODES = new Set([
  'RESULT_UNKNOWN',
  'UNCERTAIN',
  'NETWORK',
  'TIMEOUT',
  'PARSE_ERROR',
  'INCOMPLETE_STREAM',
  'API_ERROR',
]);

function node(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (tag === 'button') {
    element.type = 'button';
    element.classList.add(className === 'primary' ? 'pf-btn--primary' : 'pf-btn--ghost');
  }
  if (text !== undefined) element.textContent = text;
  return element;
}

function showError(error) {
  elements.error.textContent = error?.message ?? String(error);
  elements.error.hidden = false;
}

function clearError() { elements.error.hidden = true; }
function draftKey() { return state.thread?.id ?? `new:${state.projectId}:${state.cwd}`; }
function currentDraft() {
  const key = draftKey();
  if (!state.drafts.has(key)) state.drafts.set(key, { text: '', attachments: [], model: '' });
  return state.drafts.get(key);
}
function saveDraft() {
  const draft = currentDraft();
  draft.text = elements.draft.value;
  draft.model = elements.model.value;
}
function restoreDraft() {
  const draft = currentDraft();
  elements.draft.value = draft.text;
  elements.model.value = draft.model;
  renderAttachments();
}
function historyFor(threadId) {
  if (!state.histories.has(threadId)) state.histories.set(threadId, { turns: new Map(), liveItems: new Map(), nextCursor: null });
  return state.histories.get(threadId);
}

function isBackendReady() {
  return Boolean(state.connected && state.backend.connected && state.backend.ready !== false);
}

function needsApiConfig() {
  return Boolean(state.connected && state.backend.connected && state.backend.ready === false);
}

function setControls() {
  const active = state.thread && state.active.has(state.thread.id);
  const uncertain = state.thread && state.uncertain.has(state.thread.id);
  const composer = resolveComposerState({
    connected: state.connected, backendConnected: state.backend.connected, backendReady: state.backend.ready,
    sending: state.sending, active: Boolean(active), uncertain: Boolean(uncertain),
    processingAudio: state.processingAudio, recording: Boolean(state.recording),
    recordStarting: state.recordStarting, importing: state.importing,
  });
  elements.send.disabled = composer.disabled;
  elements.send.setAttribute('aria-busy', String(state.sending));
  elements.connection.classList.toggle('online', composer.ready);
  elements['settings-toggle'].title = elements.connection.textContent;
  elements['welcome-actions'].hidden = !composer.needsApiConfig;
  elements['welcome-title'].textContent = composer.ready ? '已连接 · ' + (elements.model.value || state.api?.model || state.backend.label) : '桌面待命';
  elements['welcome-hint'].textContent = composer.ready ? '试试对我说“挥挥手”或“跳一下”。'
    : composer.needsApiConfig ? '先选一个模型，再叫我挥挥手。' : '可在项目页刷新连接。';
  for (const id of ['quick-cn', 'quick-relay']) elements[id].disabled = composer.disabled;
  elements['settings-toggle'].disabled = !state.api;
  elements.send.textContent = composer.label;
  elements.send.dataset.action = composer.mode;
  elements.send.title = composer.title;
  elements.activity.textContent = composer.activityText;
  elements.stop.hidden = !active;
  elements.draft.disabled = !state.connected;
  for (const id of ['project', 'new-chat', 'search', 'folder']) elements[id].disabled = !state.connected || state.sending || state.processingAudio || Boolean(state.recording) || state.recordStarting || state.importing;
  for (const id of ['images', 'audio-file']) elements[id].disabled = !state.connected || state.sending || state.processingAudio || Boolean(state.recording) || state.recordStarting || state.importing;
  elements.model.disabled = !composer.ready || state.sending || state.processingAudio || Boolean(state.recording) || state.recordStarting || state.importing;
  elements.record.disabled = !state.connected || state.sending || state.processingAudio || state.recordStarting || state.importing;
  elements['record-text'].textContent = state.recording ? '结束录音' : '录音';
  elements.record.classList.toggle('recording', Boolean(state.recording));
}

function renderThreads() {
  elements.threads.replaceChildren();
  if (state.threadsLoading) elements.threads.append(node('p', 'muted', '正在读取聊天列表…'));
  else if (!state.threads.length) elements.threads.append(node('p', 'muted', state.backend.connected ? '此项目暂无聊天，可以新建对话。' : '连接会话后，可在这里选择对话。'));
  for (const thread of state.threads) {
    const button = node('button', `thread${thread.id === state.thread?.id ? ' selected' : ''}`);
    button.type = 'button';
    button.title = thread.name || thread.preview || thread.id;
    button.append(node('strong', '', thread.name || thread.preview?.slice(0, 80) || '未命名聊天'));
    const date = formatThreadDate(thread.updatedAt);
    button.append(node('small', '', `${date}${state.active.has(thread.id) ? ' · 处理中' : ''}`));
    button.addEventListener('click', () => { if (!button.disabled) void openThread(thread); });
    button.disabled = state.sending || state.processingAudio || Boolean(state.recording) || state.recordStarting || state.importing;
    elements.threads.append(button);
  }
  elements['more-threads'].hidden = !state.threadCursor;
}

async function loadThreads(append = false) {
  const version = ++state.listVersion;
  const projectId = state.projectId;
  const searchTerm = elements.search.value;
  state.threadsLoading = true; renderThreads();
  elements['more-threads'].disabled = true;
  try {
    const page = await api.threads({ projectId, searchTerm, cursor: append ? state.threadCursor : null });
    if (version !== state.listVersion) return;
    state.threads = append ? [...state.threads, ...page.data.filter((thread) => !state.threads.some((existing) => existing.id === thread.id))] : page.data;
    state.threadCursor = page.nextCursor;
    state.threadsLoading = false; renderThreads();
  } catch (error) {
    if (version === state.listVersion) { state.threadsLoading = false; renderThreads(); showError(error); }
  } finally {
    if (version === state.listVersion) elements['more-threads'].disabled = false;
  }
}

function renderHeading() {
  const project = state.projects.find((item) => item.id === state.projectId);
  elements.title.textContent = state.thread?.name || state.thread?.preview?.slice(0, 70) || 'Zenbot';
  elements.workspace.textContent = state.thread?.cwd || project?.roots?.[0]?.path || state.cwd || state.defaultCwd;
  elements.workspace.title = elements.workspace.textContent;
  elements.workspace.textContent = elements.workspace.title.split(/[\\/]/).filter(Boolean).slice(-2).join(' / ');
}

async function newChat({ projectId = state.projectId, cwd = state.cwd } = {}) {
  if (state.sending || state.processingAudio || state.recording || state.recordStarting || state.importing) return;
  saveDraft();
  clearError();
  ++state.readVersion;
  state.projectId = projectId;
  state.cwd = cwd;
  state.thread = null;
  await api.select({ threadId: null }).catch(showError);
  restoreDraft();
  renderHeading(); renderMessages(); renderRequests(); renderThreads(); setControls();
  elements.draft.focus();
}

async function openThread(thread, refresh = false) {
  if (state.sending || state.processingAudio || state.recording || state.recordStarting || state.importing) return;
  saveDraft();
  clearError();
  const version = ++state.readVersion;
  const history = historyFor(thread.id);
  history.liveItems.clear();
  elements.older.disabled = false;
  state.thread = thread;
  restoreDraft(); renderHeading(); renderMessages(); renderThreads(); renderRequests(); setControls();
  elements.activity.textContent = '正在读取聊天…';
  try {
    await api.select({ threadId: thread.id });
    const result = await api.read({ threadId: thread.id });
    if (version !== state.readVersion) return;
    history.turns = new Map(result.data.slice().reverse().map((turn) => [turn.id, turn]));
    history.nextCursor = result.nextCursor;
    state.thread = result.thread;
    if (result.activeTurnId) state.active.set(thread.id, result.activeTurnId);
    else state.active.delete(thread.id);
    state.uncertain.delete(thread.id);
    renderHeading(); renderMessages(); setControls();
    if (!refresh) {
      if (state.view === 'projects') navigate('chat', 'draft');
      elements.conversation.scrollTop = elements.conversation.scrollHeight;
    }
  } catch (error) {
    if (version === state.readVersion) { showError(error); setControls(); }
  }
}

function itemText(item) {
  if (item.type === 'userMessage') return item.content.map((input) => input.type === 'text' ? input.text
    : ['image', 'localImage'].includes(input.type) ? '▧ 图片附件' : ['audio', 'localAudio'].includes(input.type) ? '♫ 语音附件' : '').filter(Boolean).join('\n');
  return item.text ?? '';
}

function renderItem(item) {
  if (['userMessage', 'agentMessage', 'plan'].includes(item.type)) {
    const message = node('article', `message ${item.type === 'userMessage' ? 'user' : 'agent'}`);
    if (item.id) message.dataset.itemId = item.id;
    message.dataset.pfFold = item.type === 'userMessage' ? 'bubble-right' : 'bubble-left';
    const role = node('div', 'role', item.type === 'userMessage' ? '你' : item.type === 'plan' ? '执行计划' : '助手');
    const content = node('div', 'content', itemText(item));
    if (item.type !== 'userMessage') {
      const copy = node('button', 'copy', '复制');
      copy.type = 'button';
      copy.addEventListener('click', async () => {
        try { await navigator.clipboard.writeText(content.textContent ?? ''); copy.textContent = '已复制'; }
        catch { showError(new Error('复制失败，可直接选择回复文字复制')); }
      });
      role.append(copy);
    }
    message.append(role, content);
    return { element: message, record: { element: message, content } };
  }
  if (['commandExecution', 'fileChange', 'mcpToolCall', 'dynamicToolCall', 'webSearch', 'collabAgentToolCall'].includes(item.type)) {
    const message = node('details', 'message tool');
    message.dataset.itemId = item.id;
    const labels = { commandExecution: '执行命令', fileChange: '文件变更', mcpToolCall: '调用工具', dynamicToolCall: '调用工具', webSearch: '搜索', collabAgentToolCall: '协作任务' };
    message.append(node('summary', '', `${labels[item.type]} · ${item.tool || item.status || '处理中'}`));
    const details = node('pre', '', formatToolDetails(item));
    message.append(details);
    return { element: message, record: { element: message, details } };
  }
  if (item.type === 'petAction') {
    const message = node('div', 'message tool');
    if (item.id) message.dataset.itemId = item.id;
    const statusText = formatPetActionStatus(item.status);
    const kind = item.control ? '桌宠设置' : item.action ? '动作' : '表情';
    const label = node('strong', '', kind + ' · ' + (item.label || item.action || item.expression || '已响应'));
    if (statusText) label.append(node('small', '', ` · ${statusText}`));
    message.append(label);
    return { element: message, record: { element: message } };
  }
  return null;
}

function renderMessages() {
  const nearBottom = elements.conversation.scrollHeight - elements.conversation.scrollTop - elements.conversation.clientHeight < 100;
  const expanded = new Set([...elements.messages.querySelectorAll('details[open]')].map((entry) => entry.dataset.itemId));
  for (const item of elements.messages.children) folded.unmount(item);
  elements.messages.replaceChildren();
  renderedNodes.clear();
  pendingLivePatches.clear();
  renderedThreadId = state.thread?.id ?? null;
  elements.older.hidden = true;
  if (!state.thread) { elements.welcome.hidden = false; return; }
  const history = historyFor(state.thread.id);
  const turns = new Map(history.turns);
  for (const live of history.liveItems.values()) {
    if (!turns.has(live.turnId)) turns.set(live.turnId, { id: live.turnId, items: [], status: 'inProgress' });
    const turn = turns.get(live.turnId);
    turn.items = [...turn.items.filter((item) => item.id !== live.item.id), live.item];
  }
  let count = 0, bubble = 0;
  for (const turn of turns.values()) {
    const ordered = turn.items.slice().sort((left, right) => {
      if (left.type === 'userMessage' && right.type !== 'userMessage') return -1;
      if (right.type === 'userMessage' && left.type !== 'userMessage') return 1;
      return 0;
    });
    for (const item of ordered) {
      const rendered = renderItem(item);
      if (rendered) {
        if (expanded.has(item.id)) rendered.element.open = true;
        if (rendered.element.dataset.pfFold) rendered.element.dataset.pfFoldVariant = String(bubble++ % 3);
        elements.messages.append(rendered.element);
        if (item.id) renderedNodes.set(item.id, rendered.record);
        count++;
      }
    }
    if (turn.error || turn.status === 'failed' || turn.status === 'interrupted') {
      elements.messages.append(node('p', 'turn-state', turn.error?.message || (turn.status === 'interrupted' ? '任务已停止' : '任务失败')));
    }
  }
  folded.mount(elements.messages);
  elements.welcome.hidden = count > 0;
  elements.older.hidden = !history.nextCursor;
  if (nearBottom) elements.conversation.scrollTop = elements.conversation.scrollHeight;
}

function flushLivePatches() {
  scheduledPatch = false;
  if (scheduledRender) { pendingLivePatches.clear(); return; }
  if (!state.thread || renderedThreadId !== state.thread.id) {
    pendingLivePatches.clear();
    scheduleMessages();
    return;
  }
  const history = historyFor(state.thread.id);
  const nearBottom = elements.conversation.scrollHeight - elements.conversation.scrollTop - elements.conversation.clientHeight < 100;
  let needsFull = false;
  for (const itemId of pendingLivePatches) {
    const live = history.liveItems.get(itemId);
    if (!live) continue;
    const record = renderedNodes.get(itemId);
    if (!patchRenderedItem(record, live.item, itemText)) {
      needsFull = true;
      break;
    }
  }
  pendingLivePatches.clear();
  if (needsFull) {
    renderMessages();
    return;
  }
  if (nearBottom) elements.conversation.scrollTop = elements.conversation.scrollHeight;
}

function scheduleLivePatch(itemId) {
  if (scheduledRender) return;
  if (!state.thread || renderedThreadId !== state.thread.id || !renderedNodes.has(itemId)) {
    scheduleMessages();
    return;
  }
  pendingLivePatches.add(itemId);
  if (scheduledPatch) return;
  scheduledPatch = true;
  requestAnimationFrame(flushLivePatches);
}

function scheduleMessages() {
  if (scheduledRender) return;
  scheduledRender = true;
  requestAnimationFrame(() => { scheduledRender = false; renderMessages(); });
}

function renderAttachments() {
  elements.attachments.replaceChildren();
  for (const record of currentDraft().attachments) {
    const chip = node('div', 'attachment');
    chip.append(node('span', '', `▧ ${record.name}`));
    const remove = node('button', '', '×');
    remove.type = 'button'; remove.setAttribute('aria-label', `移除 ${record.name}`);
    remove.disabled = state.sending;
    remove.addEventListener('click', () => {
      currentDraft().attachments = currentDraft().attachments.filter((item) => item.id !== record.id);
      void api['remove-attachment']({ id: record.id }).catch(showError);
      renderAttachments();
    });
    chip.append(remove); elements.attachments.append(chip);
  }
}

async function addImages(files) {
  if (state.importing || state.sending || state.processingAudio || state.recording) return;
  const draft = currentDraft();
  if (draft.attachments.length + files.length > 8) throw new Error('每条消息最多添加 8 张图片');
  state.importing = true; setControls(); renderThreads();
  try {
    for (const file of files) {
      if (!file.type.startsWith('image/') || !file.size || file.size > 20 * 1024 * 1024) throw new Error('请添加 20 MB 以内的图片');
      const imported = await api['import-attachment']({ name: file.name || 'pasted-image.png', bytes: new Uint8Array(await file.arrayBuffer()) });
      draft.attachments.push(imported);
    }
  } finally { renderAttachments(); state.importing = false; setControls(); renderThreads(); }
}

async function sendMessage(event) {
  event.preventDefault();
  if (elements.send.disabled) return;
  if (needsApiConfig()) { openApiSettings('send'); return; }
  if (!isBackendReady()) return;
  saveDraft();
  let draft = currentDraft();
  if (!draft.text.trim() && !draft.attachments.length) { elements.draft.focus(); return; }
  const submitted = { text: draft.text, attachments: [...draft.attachments], model: draft.model };
  state.sending = true; setControls(); renderThreads(); renderAttachments(); clearError();
  try {
    if (!state.thread) {
      const oldKey = draftKey();
      const thread = await api.create({ projectId: state.projectId, cwd: state.cwd || state.defaultCwd, model: submitted.model });
      state.thread = thread;
      state.drafts.delete(oldKey);
      state.drafts.set(thread.id, draft);
      state.threads = [thread, ...state.threads];
      await api.select({ threadId: thread.id });
      renderHeading(); renderThreads();
    }
    const threadId = state.thread.id;
    const result = await api.send({ threadId, text: submitted.text, attachmentIds: submitted.attachments.map((record) => record.id), model: submitted.model, clientMessageId: crypto.randomUUID() });
    const existingTurn = historyFor(threadId).turns.get(result.turn.id);
    if (result.turn.status === 'inProgress' && (!existingTurn || existingTurn.status === 'inProgress')) state.active.set(threadId, result.turn.id);
    const history = historyFor(threadId);
    if (!history.turns.has(result.turn.id)) history.turns.set(result.turn.id, result.turn);
    if (draft.text === submitted.text) { draft.text = ''; elements.draft.value = ''; }
    draft.attachments = draft.attachments.filter((record) => !submitted.attachments.some((sent) => sent.id === record.id));
    if (!state.thread.preview) state.thread.preview = submitted.text.trim() || '图片对话';
    renderHeading();
    renderAttachments(); renderMessages();
    elements.conversation.scrollTop = elements.conversation.scrollHeight;
  } catch (error) {
    const uncertainThread = error.threadId || state.thread?.id;
    if (
      uncertainThread
      && (error.uncertain || UNCERTAIN_ERROR_CODES.has(error.code) || !state.connected)
    ) {
      state.uncertain.add(uncertainThread);
    }
    showError(error);
  } finally {
    state.sending = false;
    setControls(); renderThreads(); renderAttachments();
    elements.draft.focus();
  }
}

function renderRequests() {
  const draftAnswers = new Map([...elements.requests.querySelectorAll('form')].map((form) => [form.dataset.requestId, [...new FormData(form)]]));
  for (const card of elements.requests.children) folded.unmount(card);
  elements.requests.replaceChildren(); elements['pending-links'].replaceChildren();
  let visible = 0;
  for (const request of state.requests.values()) {
    if (request.params.threadId !== state.thread?.id) {
      const pending = node('button', '', '有聊天等待你确认 →');
      pending.addEventListener('click', async () => {
        try {
          const result = await api.read({ threadId: request.params.threadId });
          await openThread(result.thread);
        } catch (error) { showError(error); }
      });
      elements['pending-links'].append(pending);
      continue;
    }
    visible++;
    const card = node('form', 'request-card');
    card.dataset.pfFold = 'panel';
    card.dataset.requestId = request.id;
    const errorLabel = node('p', 'request-error'); errorLabel.setAttribute('role', 'alert');
    const submitAnswer = async (payload) => {
      const buttons = [...card.querySelectorAll('button')];
      buttons.forEach((button) => { button.disabled = true; });
      try {
        await api.answer({ id: request.id, ...payload });
        state.requests.delete(request.id); renderRequests();
      } catch (error) { errorLabel.textContent = error.message; buttons.forEach((button) => { button.disabled = false; }); }
    };
    if (request.method === 'item/tool/requestUserInput') {
      card.append(node('strong', '', '需要你的回答'));
      for (const question of request.params.questions) {
        const field = node('fieldset');
        field.append(node('legend', '', question.question));
        for (const option of question.options ?? []) {
          const label = node('label'); const radio = node('input');
          radio.type = 'radio'; radio.name = question.id; radio.value = option.label;
          label.append(radio, document.createTextNode(` ${option.label}`));
          if (option.description) label.append(node('small', '', option.description));
          field.append(label);
        }
        const custom = node('input'); custom.type = question.isSecret ? 'password' : 'text';
        custom.name = `${question.id}:custom`; custom.placeholder = '输入你的回答';
        custom.setAttribute('aria-label', question.question);
        field.append(custom); card.append(field);
      }
      const submit = node('button', 'primary', '提交回答'); submit.type = 'submit'; card.append(submit);
      card.addEventListener('submit', (event) => {
        event.preventDefault();
        const data = new FormData(card); const answers = Object.create(null);
        for (const question of request.params.questions) {
          const value = String(data.get(`${question.id}:custom`) || data.get(question.id) || '').trim();
          if (!value) { errorLabel.textContent = '请回答全部问题'; return; }
          answers[question.id] = [value];
        }
        void submitAnswer({ answers });
      });
    } else {
      card.append(node('strong', '', request.method.includes('fileChange') ? '允许这次文件变更？' : '允许执行这次命令？'));
      const params = request.params;
      card.append(node('pre', '', [params.command, params.cwd, params.reason, params.grantRoot,
        params.additionalPermissions ? JSON.stringify(params.additionalPermissions, null, 2) : null].filter(Boolean).join('\n')));
      const actions = node('div', 'request-actions');
      const available = params.availableDecisions ?? ['accept', 'decline', 'cancel'];
      for (const [decision, label] of [['accept', '允许本次'], ['decline', '拒绝'], ['cancel', '取消任务']]) {
        if (!available.includes(decision)) continue;
        const button = node('button', decision === 'accept' ? 'primary' : '', label); button.type = 'button';
        button.addEventListener('click', () => { void submitAnswer({ decision }); }); actions.append(button);
      }
      card.append(actions);
    }
    for (const [name, value] of draftAnswers.get(request.id) ?? []) {
      for (const input of card.querySelectorAll('input')) if (input.name === name) {
        if (input.type === 'radio') input.checked = input.value === value;
        else input.value = value;
      }
    }
    card.append(errorLabel); elements.requests.append(card);
  }
  elements.requests.hidden = visible === 0;
  folded.mount(elements.requests);
}

function receive(message) {
  const { method, params = {} } = message;
  if (method === 'ui/hidden') { revealKey(false); if (state.recording?.state === 'recording') state.recording.stop(); return; }
  if (method === 'update/status') { renderUpdateStatus(params); return; }
  if (method === 'ui/open-updates') {
    if (state.view !== 'settings') openApiSettings('settings-toggle');
    elements['local-settings'].open = true;
    elements['update-box'].scrollIntoView({ block: 'nearest' });
    return;
  }
  if (method === 'connection/lost') {
    state.backend.connected = false;
    for (const threadId of state.active.keys()) state.uncertain.add(threadId);
    state.active.clear(); state.requests.clear(); renderRequests();
    elements.connection.textContent = '连接已断开'; elements.connection.className = '';
    showError(new Error('会话连接已断开，草稿和图片已保留。重新连接后先核实聊天记录。'));
    setControls(); return;
  }
  if (method === 'client/request') { state.requests.set(params.id, params); renderRequests(); return; }
  if (method === 'serverRequest/resolved') { state.requests.delete(String(params.requestId)); renderRequests(); return; }
  if (!params.threadId) return;
  const history = historyFor(params.threadId);
  if (method === 'turn/started') {
    state.active.set(params.threadId, params.turn.id);
    history.turns.set(params.turn.id, params.turn);
  }
  if (method === 'turn/completed') {
    state.active.delete(params.threadId);
    const previous = history.turns.get(params.turn.id);
    const incoming = Array.isArray(params.turn.items) ? params.turn.items : [];
    history.turns.set(params.turn.id, { ...params.turn, items: incoming.length ? incoming : previous?.items ?? [] });
    for (const [itemId, live] of history.liveItems) {
      if (live.turnId === params.turn.id) history.liveItems.delete(itemId);
    }
    for (const [key, request] of state.requests) if (request.params.threadId === params.threadId && request.params.turnId === params.turn.id) state.requests.delete(key);
    renderRequests();
  }
  if (method === 'item/started') history.liveItems.set(params.item.id, { turnId: params.turnId, item: params.item });
  if (method === 'item/completed') {
    const turn = history.turns.get(params.turnId) ?? { id: params.turnId, status: 'inProgress', items: [] };
    turn.items = [...turn.items.filter((item) => item.id !== params.item.id), params.item];
    history.turns.set(params.turnId, turn);
    history.liveItems.delete(params.item.id);
  }
  if (method === 'item/agentMessage/delta') {
    const live = history.liveItems.get(params.itemId) ?? { turnId: params.turnId, item: { id: params.itemId, type: 'agentMessage', text: '' } };
    live.item.text += params.delta;
    history.liveItems.set(params.itemId, live);
  }
  if (method === 'item/commandExecution/outputDelta') {
    const live = history.liveItems.get(params.itemId);
    if (live) live.item.aggregatedOutput = (live.item.aggregatedOutput ?? '') + params.delta;
  }
  if (method === 'error' && params.threadId === state.thread?.id) showError(new Error(params.error?.message ?? '会话请求失败'));
  if (method === 'thread/name/updated') {
    const thread = state.threads.find((entry) => entry.id === params.threadId);
    if (thread) thread.name = params.threadName;
    if (state.thread?.id === params.threadId) { state.thread.name = params.threadName; renderHeading(); }
  }
  if (params.threadId === state.thread?.id) {
    if (method === 'item/agentMessage/delta' || method === 'item/commandExecution/outputDelta') {
      scheduleLivePatch(params.itemId);
    } else {
      scheduleMessages();
    }
  }
  if (['turn/started', 'turn/completed', 'thread/name/updated'].includes(method)) { setControls(); renderThreads(); }
}

async function processAudio(file) {
  if (state.processingAudio || state.sending || state.importing || state.recording) return;
  state.processingAudio = true; setControls(); renderThreads(); clearError();
  const target = currentDraft();
  let attachment;
  try {
    const bytes = await audioFileToWav(file);
    attachment = await api['import-attachment']({ name: 'voice.wav', bytes, kind: 'audio' });
    const result = await api.transcribe({ id: attachment.id });
    const prefix = elements.draft.value.trim() ? '\n' : '';
    target.text = `${elements.draft.value}${prefix}${result.text}`;
    elements.draft.value = target.text;
    elements.draft.focus();
  } catch (error) { showError(error); }
  finally {
    if (attachment) void api['remove-attachment']({ id: attachment.id }).catch(() => {});
    state.processingAudio = false; setControls(); renderThreads();
    if (elements.error.hidden) elements.activity.textContent = '语音已转写，请检查文字后发送';
  }
}

async function toggleRecording() {
  if (state.recording) { state.recording.stop(); return; }
  if (state.recordStarting) return;
  state.recordStarting = true; setControls(); renderThreads(); clearError();
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    if (document.hidden) { stream.getTracks().forEach((track) => track.stop()); return; }
    const recorder = new MediaRecorder(stream);
    const chunks = [];
    recorder.addEventListener('dataavailable', (event) => { if (event.data.size) chunks.push(event.data); });
    const timer = setTimeout(() => { if (recorder.state === 'recording') recorder.stop(); }, 119000);
    recorder.addEventListener('stop', () => {
      clearTimeout(timer); stream.getTracks().forEach((track) => track.stop());
      state.recording = null; setControls(); renderThreads();
      if (chunks.length) void processAudio(new File(chunks, 'recording.webm', { type: recorder.mimeType }));
    });
    recorder.addEventListener('error', () => {
      clearTimeout(timer); stream.getTracks().forEach((track) => track.stop());
      state.recording = null; showError(new Error('录音失败，请检查麦克风后重试')); setControls(); renderThreads();
    });
    recorder.start(); state.recording = recorder;
    if (state.composerCompact) setComposerCompact(false);
  } catch (error) {
    stream?.getTracks().forEach((track) => track.stop());
    showError(new Error(error.name === 'NotAllowedError' ? '麦克风权限被拒绝，请在 Windows 隐私设置中允许桌面应用访问麦克风' : error.message));
  } finally { state.recordStarting = false; setControls(); renderThreads(); }
}

function apiPreset(id) {
  return state.apiPresets.find((preset) => preset.id === id) ?? null;
}

function showApiStatus(message, tone = '') {
  elements['api-status'].textContent = message;
  elements['api-status'].className = `muted${tone ? ` ${tone}` : ''}`;
}

const presetSelect = elements['api-preset'];
const protocolSelect = elements['api-protocol'];
const baseInput = elements['api-base'];
const keyInput = elements['api-key'];
const modelInput = elements['api-model'];
const fetchButton = elements['fetch-models'];
let keyOrigin = '';

function revealKey(visible) {
  keyInput.type = visible ? 'text' : 'password';
  elements['key-visible'].setAttribute('aria-pressed', String(visible));
  elements['key-visible'].setAttribute('aria-label', visible ? '隐藏密钥' : '显示密钥');
}

function setCandidates(models) {
  elements['api-models'].replaceChildren(...models.map(model => new Option(model, model)));
}

function invalidateRequests() {
  ++state.modelsFetchVersion;
  for (const button of [fetchButton, elements['api-test']]) {
    button.disabled = false;
    button.removeAttribute('aria-busy');
  }
  showApiStatus('');
}

function previewAddress(commit = false) {
  const preset = apiPreset(presetSelect.value);
  const result = normalizeRelayBaseUrl(baseInput.value, protocolSelect.value, { autoAppendPath: preset?.protocolEditable });
  if (commit && result.ok) {
    baseInput.value = result.baseUrl;
    if (keyInput.value.trim() && !keyOrigin) keyOrigin = new URL(result.baseUrl).origin;
  }
  const empty = !commit && !baseInput.value.trim();
  const invalid = !empty && !result.ok;
  baseInput.placeholder = preset?.protocolEditable
    ? '例如 https://你的站点域名（自动补 ' + (protocolSelect.value === 'gemini' ? '/v1beta' : '/v1') + '）'
    : '填写 API 地址';
  elements['api-base-reset'].hidden = !canResetBaseUrl(preset, baseInput.value);
  baseInput.setAttribute('aria-invalid', String(invalid));
  elements.endpoint.textContent = empty ? '粘贴你的站点地址后自动预览请求端点' : result.previewEndpoint || result.error;
  elements.endpoint.classList.toggle('bad', invalid);
  const inherit = state.api?.hasApiKey && state.api.preset === presetSelect.value && state.api.baseUrl === result.baseUrl;
  const local = result.ok && ['localhost', '127.0.0.1', '[::1]'].includes(new URL(result.baseUrl).hostname);
  keyInput.placeholder = inherit ? '已保存，留空沿用' : local && preset?.group === 'relay' ? '本机地址可留空' : '粘贴 API Key';
  elements['api-temperature'].max = protocolSelect.value === 'anthropic' ? '1' : '2';
  return result;
}

function selectPreset(id, saved = state.api?.preset === id ? state.api : null) {
  const preset = apiPreset(id);
  if (!preset) return;
  invalidateRequests();
  presetSelect.value = id;
  protocolSelect.disabled = !preset.protocolEditable;
  protocolSelect.value = saved?.protocol || preset.protocol;
  const guide = guideFor(preset);
  baseInput.value = preset.protocolEditable && (!saved?.baseUrl || isPlaceholderBaseUrl(saved.baseUrl))
    ? '' : saved?.baseUrl || guide.defaultBaseUrl;
  modelInput.value = saved?.model || preset.defaultModel;
  keyInput.value = '';
  keyOrigin = '';
  revealKey(false);
  setCandidates(preset.models);
  elements['guide-text'].textContent = guide.text;
  elements['guide-details'].open = false;
  elements['guide-steps'].replaceChildren(...guide.steps.map(step => node('li', '', step.replace(/^\d+\.\s*/, ''))));
  elements['guide-key-hint'].textContent = guide.keyHint;
  elements['get-key'].hidden = !guide.url;
  elements['get-key'].textContent = guide.action;
  for (const button of elements.shortcuts.children) {
    button.setAttribute('aria-pressed', String(button.dataset.preset === (preset.aliasOf || id)));
  }
  previewAddress();
}

function renderApiSettings(config) {
  state.api = config;
  state.apiPresets = config.presets;
  presetSelect.replaceChildren();
  for (const group of groupPresets(config.presets)) {
    const section = node('optgroup');
    section.label = group.label;
    for (const entry of group.items) section.append(new Option(entry.label, entry.id));
    presetSelect.append(section);
  }
  const current = apiPreset(config.preset);
  if (current?.aliasOf) presetSelect.add(new Option(current.label, current.id));
  elements['api-prompt'].value = config.systemPrompt || '';
  elements['api-temperature'].value = config.temperature ?? .7;
  elements['api-tokens'].value = config.maxTokens ?? 2048;
  selectPreset(current?.id ?? 'custom', config);
}

async function bootstrap() {
  const version = ++state.bootVersion;
  elements.reconnect.disabled = true; clearError();
  elements.connection.textContent = '准备中…';
  try {
    const result = await api.bootstrap();
    if (version !== state.bootVersion) return;
    state.connected = true; state.projects = result.projects; state.models = result.models;
    state.backend = result.backend;
    state.defaultCwd = result.defaultCwd; state.active = new Map(Object.entries(result.active));
    state.uncertain = new Set(result.uncertain);
    state.requests = new Map(result.requests.map((request) => [request.id, request]));
    if (!state.projectId && !state.cwd && result.workspace) { state.projectId = result.workspace.id; state.cwd = result.workspace.roots[0].path; }
    elements.project.replaceChildren(new Option('选择项目文件夹', ''));
    for (const project of state.projects) elements.project.add(new Option(project.name, project.id));
    elements.project.value = state.projectId;
    const previousModel = elements.model.value;
    elements.model.replaceChildren(new Option('沿用 API 设置', ''));
    for (const model of state.models.filter((entry) => !entry.hidden)) elements.model.add(new Option(model.displayName, model.model));
    elements.model.value = previousModel;
    if (!sceneTouched && result.chatScene) {
      applyScene(result.chatScene);
      rememberScene(scenePicker.value);
    }
    restoreMute(result.muted);
    if (!state.apiBusy && (!state.api || state.view !== 'settings')) renderApiSettings(result.api);
    elements.pin.checked = result.pinned; elements.startup.checked = result.startup;
    if (!gravityTouched) {
      savedGravity = result.petGravity ?? 1;
      gravitySlider.value = savedGravity;
      gravitySlider.disabled = false;
      displayGravity();
    }
    if (!glanceSaving) {
      elements['screen-glance'].checked = result.parachuteScreenGlance === true;
      elements['screen-glance'].disabled = false;
    }
    if (typeof result.appVersion === 'string' && result.appVersion) {
      elements['app-version'].textContent = `v${result.appVersion}`;
    }
    if (!autoUpdateSaving) {
      elements['auto-check-updates'].checked = result.updatesAutoCheck !== false;
      elements['auto-check-updates'].disabled = false;
    }
    if (result.update) renderUpdateStatus(result.update);
    elements.connection.textContent = state.backend.label; elements.connection.className = state.backend.connected ? 'online' : '';
    if (typeof result.petScale === 'number') elements['pet-scale'].textContent = `${Math.round(result.petScale * 100)}%`;
    restoreDraft();
    setControls(); renderHeading(); renderRequests();
    await loadThreads();
    if (state.thread && state.backend.connected) await openThread(state.thread, true);
  } catch (error) {
    if (version === state.bootVersion) {
      state.connected = false; elements.connection.textContent = '连接失败'; elements.connection.className = '';
      showError(error); setControls();
    }
  } finally { if (version === state.bootVersion) elements.reconnect.disabled = false; }
}

function updateToggle(button, layout) {
  button.setAttribute('aria-expanded', String(layout.expanded));
  button.setAttribute('aria-label', layout.label);
  button.title = layout.title;
  folded.refresh(elements.panel);
}

function setChromeCollapsed(collapsed) {
  const layout = resolveChromeToggleState(collapsed);
  const toggle = elements['chrome-toggle'];
  if (layout.collapsed && document.activeElement?.closest?.('#tabs, .scale, #mute')) toggle.focus();
  state.chromeCollapsed = layout.collapsed;
  elements.panel.classList.toggle('chrome-collapsed', layout.collapsed);
  elements.tabs.hidden = layout.collapsed;
  updateToggle(toggle, layout);
}

function setComposerCompact(compact) {
  const layout = resolveComposerLayoutState(compact);
  const toggle = elements['composer-toggle'];
  const tools = elements['composer-tools'];
  if (layout.compact && tools.contains(document.activeElement)) toggle.focus();
  state.composerCompact = layout.compact;
  elements.composer.classList.toggle('compact', layout.compact);
  elements.draft.rows = layout.rows;
  tools.hidden = layout.compact;
  updateToggle(toggle, layout);
}

setChromeCollapsed(state.chromeCollapsed);
setComposerCompact(state.composerCompact);
elements['chrome-toggle'].addEventListener('click', () => setChromeCollapsed(!state.chromeCollapsed));
elements['composer-toggle'].addEventListener('click', () => setComposerCompact(!state.composerCompact));
elements.composer.addEventListener('submit', (event) => { void sendMessage(event); });
elements.draft.addEventListener('input', saveDraft);
elements.model.addEventListener('change', () => { saveDraft(); setControls(); });
elements.draft.addEventListener('keydown', (event) => {
  if (event.key !== 'Enter' || event.isComposing || event.keyCode === 229) return;
  if (event.shiftKey) {
    if (state.composerCompact) setComposerCompact(false);
    return;
  }
  event.preventDefault();
  if (!elements.send.disabled) elements.composer.requestSubmit();
});
elements['new-chat'].addEventListener('click', () => {
  clearError();
  void newChat().then(() => navigate('chat', 'draft'));
});
elements.project.addEventListener('change', async () => {
  state.threads = []; state.threadCursor = null;
  const project = state.projects.find((item) => item.id === elements.project.value);
  await newChat({ projectId: elements.project.value, cwd: project?.roots?.[0]?.path ?? state.defaultCwd }); await loadThreads();
});
elements.search.addEventListener('input', () => {
  ++state.listVersion;
  clearTimeout(state.searchTimer);
  state.searchTimer = setTimeout(() => { void loadThreads(); }, 250);
});
elements['more-threads'].addEventListener('click', () => { void loadThreads(true); });
elements.reconnect.addEventListener('click', () => { if (!state.sending && !state.processingAudio && !state.recording) void bootstrap(); });
elements.folder.addEventListener('click', async () => {
  try {
    const folder = await api['choose-folder']();
    if (folder) await useWorkspace(folder);
  } catch (error) { showError(error); }
});
elements.images.addEventListener('click', async () => {
  if (state.importing) return;
  const target = currentDraft();
  state.importing = true; setControls(); renderThreads();
  try {
    const records = await api['choose-images']();
    if (target.attachments.length + records.length > 8) {
      for (const record of records) await api['remove-attachment']({ id: record.id });
      throw new Error('每条消息最多 8 张图片');
    }
    target.attachments.push(...records); renderAttachments();
  } catch (error) { showError(error); }
  finally { state.importing = false; setControls(); renderThreads(); }
});
elements.draft.addEventListener('paste', (event) => {
  const images = [...event.clipboardData.files].filter((file) => file.type.startsWith('image/'));
  if (images.length) { event.preventDefault(); void addImages(images).catch(showError); }
});
document.addEventListener('dragover', (event) => { event.preventDefault(); if (state.connected) document.body.classList.add('drag-over'); });
document.addEventListener('dragleave', (event) => { if (!event.relatedTarget) document.body.classList.remove('drag-over'); });
document.addEventListener('drop', (event) => {
  event.preventDefault(); document.body.classList.remove('drag-over');
  if (!state.connected || state.sending) return;
  const files = [...event.dataTransfer.files];
  if (files.every((file) => file.type.startsWith('image/'))) void addImages(files).catch(showError);
  else if (files.length === 1 && files[0].type.startsWith('audio/')) void processAudio(files[0]);
  else showError(new Error('请拖入图片，或单个语音文件'));
});
elements['audio-file'].addEventListener('click', () => elements['audio-picker'].click());
elements['audio-picker'].addEventListener('change', () => {
  const file = elements['audio-picker'].files[0]; elements['audio-picker'].value = '';
  if (file) void processAudio(file);
});
elements.record.addEventListener('click', () => { void toggleRecording(); });
elements.stop.addEventListener('click', async () => {
  const threadId = state.thread?.id; if (!threadId) return;
  elements.stop.disabled = true;
  try { await api.interrupt({ threadId }); }
  catch (error) { showError(error); }
  finally { elements.stop.disabled = false; }
});
elements.older.addEventListener('click', async () => {
  const threadId = state.thread?.id; if (!threadId) return;
  const version = state.readVersion;
  const history = historyFor(threadId);
  elements.older.disabled = true;
  try {
    const result = await api.read({ threadId, cursor: history.nextCursor });
    if (state.readVersion !== version) return;
    history.turns = new Map([...result.data.slice().reverse().map((turn) => [turn.id, turn]), ...history.turns]);
    history.nextCursor = result.nextCursor; renderMessages();
  } catch (error) { if (state.readVersion === version) showError(error); }
  finally { if (state.readVersion === version) elements.older.disabled = false; }
});
const gravitySlider = elements['pet-gravity'];
let savedGravity = 1, gravityTouched = false, gravitySaving = false;

function displayGravity() {
  const value = gravitySlider.valueAsNumber;
  const text = value.toFixed(Number.isInteger(value * 10) ? 1 : 2) + 'x · ' + (value < 1 ? '轻盈' : value > 1 ? '偏重' : '标准');
  elements['gravity-reading'].value = text;
  gravitySlider.setAttribute('aria-valuetext', text);
}

// Coalesce intermediate drag values and only roll back a failed final selection.
async function changeGravity() {
  if (gravitySlider.disabled) return;
  gravityTouched = true;
  displayGravity();
  if (gravitySaving) return;
  gravitySaving = true;
  try {
    while (gravitySlider.valueAsNumber !== savedGravity) {
      const petGravity = gravitySlider.valueAsNumber;
      try {
        const result = await api.settings({ petGravity });
        if (result.petGravity !== petGravity) throw new Error('重力未保存');
        savedGravity = petGravity;
      } catch {
        if (gravitySlider.valueAsNumber === petGravity) {
          gravitySlider.value = savedGravity;
          displayGravity();
          showApiStatus('重力保存失败，已恢复原设置', 'bad');
          break;
        }
      }
    }
  } finally {
    gravitySaving = false;
  }
}
gravitySlider.addEventListener('input', changeGravity);
gravitySlider.addEventListener('change', changeGravity);
window.pet.onGravity(value => {
  savedGravity = value;
  if (gravitySaving) return;
  gravityTouched = true;
  gravitySlider.value = value;
  gravitySlider.disabled = false;
  displayGravity();
});

let autoUpdateSaving = false;
let latestUpdateState = null;

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function renderUpdateStatus(info) {
  if (!info || typeof info !== 'object') return;
  latestUpdateState = info;
  if (info.currentVersion) elements['app-version'].textContent = `v${info.currentVersion}`;
  const statusEl = elements['update-status'];
  const notesEl = elements['update-notes'];
  const actionsEl = elements['update-actions'];
  const checkBtn = elements['update-check'];
  const downloadBtn = elements['update-download'];
  const installBtn = elements['update-install'];
  const busy = ['checking', 'downloading', 'verifying', 'applying'].includes(info.status);

  checkBtn.disabled = busy;
  checkBtn.setAttribute('aria-busy', String(info.status === 'checking'));
  downloadBtn.disabled = busy;
  installBtn.disabled = busy;
  statusEl.className = 'muted';

  if (info.status === 'checking') {
    statusEl.textContent = '正在检查 GitHub 最新版本…';
  } else if (info.status === 'up-to-date') {
    statusEl.textContent = `已是最新版本 v${info.currentVersion}`;
    statusEl.classList.add('ok');
  } else if (info.status === 'available') {
    const sizeText = info.asset?.size ? `（${formatBytes(info.asset.size)}）` : '';
    statusEl.textContent = `发现新版本 v${info.latestVersion}${sizeText}`;
    statusEl.classList.add('ok');
  } else if (info.status === 'downloading') {
    const downloaded = formatBytes(info.downloadedBytes);
    const total = formatBytes(info.totalBytes);
    const detail = total ? `${downloaded} / ${total}` : downloaded;
    statusEl.textContent = `正在下载 v${info.latestVersion}… ${info.progress || 0}%${detail ? `（${detail}）` : ''}`;
  } else if (info.status === 'verifying') {
    statusEl.textContent = '正在校验 SHA-256 完整性…';
  } else if (info.status === 'ready') {
    statusEl.textContent = info.sha256Verified
      ? `v${info.latestVersion} 已下载并通过 SHA-256 校验`
      : `v${info.latestVersion} 已下载完成，准备安装`;
    statusEl.classList.add('ok');
  } else if (info.status === 'applying') {
    statusEl.textContent = `正在应用更新至 v${info.latestVersion} 并重启…`;
  } else if (info.status === 'error') {
    statusEl.textContent = info.error || '检查更新失败，请稍后重试';
    statusEl.classList.add('bad');
  } else {
    statusEl.textContent = '点击检查 GitHub 最新正式版';
  }

  if (info.hasUpdate && info.notes) {
    notesEl.textContent = info.notes;
    notesEl.hidden = false;
  } else {
    notesEl.textContent = '';
    notesEl.hidden = true;
  }

  const canDownload = Boolean(info.hasUpdate && info.asset && !['ready', 'applying'].includes(info.status));
  const canInstall = Boolean(info.status === 'ready' && info.downloadedPath);
  downloadBtn.hidden = !canDownload;
  installBtn.hidden = !canInstall;
  installBtn.textContent = info.portableMode ? '重启并更新' : '打开安装包';
  actionsEl.hidden = !(info.hasUpdate || canInstall);
}

elements['auto-check-updates'].addEventListener('change', async ({ target }) => {
  if (autoUpdateSaving || target.disabled) return;
  const enabled = target.checked;
  autoUpdateSaving = target.disabled = true;
  try {
    const result = await api.settings({ updatesAutoCheck: enabled });
    if (result.updatesAutoCheck !== enabled) throw new Error('更新设置未保存');
  } catch (error) {
    target.checked = !enabled;
    showError(error);
  } finally {
    autoUpdateSaving = target.disabled = false;
  }
});

elements['update-check'].addEventListener('click', async () => {
  try {
    const result = await api['update-check']();
    if (result) renderUpdateStatus(result);
  } catch (error) {
    elements['update-status'].textContent = error.message;
    elements['update-status'].className = 'muted bad';
  }
});

elements['update-download'].addEventListener('click', async () => {
  try {
    const result = await api['update-download']();
    if (result) renderUpdateStatus(result);
  } catch (error) {
    elements['update-status'].textContent = error.message;
    elements['update-status'].className = 'muted bad';
  }
});

elements['update-install'].addEventListener('click', async () => {
  try {
    const result = await api['update-install']();
    if (result?.message) {
      elements['update-status'].textContent = result.message;
      elements['update-status'].className = 'muted ok';
    }
  } catch (error) {
    elements['update-status'].textContent = error.message;
    elements['update-status'].className = 'muted bad';
  }
});

elements['update-release'].addEventListener('click', () => {
  const url = latestUpdateState?.releaseUrl;
  void api['update-open-release']({ url }).catch(() => {
    elements['update-status'].textContent = '未能打开发布页';
    elements['update-status'].className = 'muted bad';
  });
});

let glanceSaving = false;
elements['screen-glance'].addEventListener('change', async ({ target }) => {
  if (glanceSaving || target.disabled) return;
  const enabled = target.checked;
  glanceSaving = target.disabled = true;
  try {
    const result = await api.settings({ parachuteScreenGlance: enabled });
    if (result.parachuteScreenGlance !== enabled) throw new Error('截屏观察设置未保存');
  } catch (error) {
    target.checked = !enabled;
    showError(error);
  } finally {
    glanceSaving = target.disabled = false;
  }
});
for (const [id, name] of [['pin', 'pinned'], ['startup', 'startup']]) elements[id].addEventListener('change', async () => {
  const previous = !elements[id].checked; elements[id].disabled = true;
  try { const result = await api.settings({ [name]: elements[id].checked }); elements[id].checked = result[name]; }
  catch (error) { elements[id].checked = previous; showError(error); }
  finally { elements[id].disabled = false; }
});
const transition = createTransition(elements.panel);
const restoreMute = installButtonSound(elements.mute, muted => {
  void api.settings({ muted }).catch(showError);
});
const views = { chat: elements['view-chat'], projects: elements.browser, settings: elements['view-settings'] };

function navigate(view, focusId, returnFocus = 'draft') {
  if (state.view === view || elements.panel.inert) return;
  if (state.view === 'chat') saveDraft();
  if (state.view === 'settings') revealKey(false);
  void transition(() => {
    state.view = view;
    state.returnFocus = returnFocus;
    for (const panel of Object.values(views)) {
      panel.hidden = panel.inert = panel !== views[view];
    }
    for (const button of elements.tabs.children) {
      if (button.getAttribute('aria-controls') === views[view].id) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    }
    if (view === 'settings') elements['settings-scroll'].scrollTop = 0;
  }, () => {
    folded.refresh(views[view]);
    const target = elements[focusId];
    const fallback = elements.tabs.hidden ? elements['chrome-toggle'] : elements.tabs.querySelector('[aria-current]');
    (target && !target.disabled && target.getClientRects().length ? target : fallback)?.focus();
  }).catch(showError);
}

function returnToChat() {
  const id = state.returnFocus;
  navigate('chat', isBackendReady() && ['send', 'quick-cn', 'quick-relay'].includes(id) ? 'draft' : id);
}

function openApiSettings(source = 'settings-toggle', presetId) {
  if (elements.panel.inert || state.view === 'settings' || state.apiBusy) return;
  clearError();
  if (presetId && presetId !== elements['api-preset'].value) selectPreset(presetId);
  const target = presetId === 'relay' ? 'api-base'
    : source === 'settings-toggle' || state.api?.hasApiKey ? 'api-preset' : 'api-key';
  navigate('settings', target, source);
}

async function useWorkspace(directory) {
  if (state.sending || state.importing || state.processingAudio || state.recording) return;
  state.importing = true; setControls(); renderThreads();
  try {
    const item = await api['use-workspace']({ path: directory });
    state.projects = [item, ...state.projects.filter((entry) => entry.id !== item.id)];
    elements.project.replaceChildren(new Option('选择项目文件夹', ''));
    for (const project of state.projects) elements.project.add(new Option(project.name, project.id));
    elements.project.value = item.id;
    state.importing = false;
    await newChat({ projectId: item.id, cwd: item.roots[0].path });
    state.threads = []; state.threadCursor = null;
    await loadThreads(); navigate('chat', 'draft');
  } catch (error) { showError(error); }
  finally { state.importing = false; setControls(); renderThreads(); }
}

elements['chat-toggle'].addEventListener('click', () => navigate('chat', 'draft'));
elements['browse-toggle'].addEventListener('click', () => navigate('projects', 'workspace-search', 'browse-toggle'));
elements['settings-toggle'].addEventListener('click', () => openApiSettings());
elements['quick-cn'].addEventListener('click', () => openApiSettings('quick-cn', 'deepseek'));
elements['quick-relay'].addEventListener('click', () => openApiSettings('quick-relay', 'relay'));
elements['browse-close'].addEventListener('click', returnToChat);
elements['settings-close'].addEventListener('click', returnToChat);
elements.close.addEventListener('click', () => { saveDraft(); revealKey(false); void api.hide().catch(showError); });
document.addEventListener('keydown', event => {
  if (event.key !== 'Escape' || event.isComposing || elements.panel.inert) return;
  if (state.view !== 'chat') returnToChat();
  else { saveDraft(); void api.hide().catch(showError); }
});
let workspaceSearchTimer;
elements['workspace-search'].addEventListener('input', () => {
  const version = ++state.workspaceSearchVersion;
  clearTimeout(workspaceSearchTimer);
  workspaceSearchTimer = setTimeout(async () => {
    elements['workspace-results'].replaceChildren(node('p', 'muted', '查找中…'));
    try {
      const results = await api['search-workspaces']({ query: elements['workspace-search'].value });
      if (version !== state.workspaceSearchVersion) return;
      elements['workspace-results'].replaceChildren();
      if (!results.length) elements['workspace-results'].append(node('p', 'muted', '附近未找到，可点“浏览”选择其他文件夹。'));
      for (const item of results) {
        const button = node('button', 'workspace-result', item.name);
        button.title = item.roots[0].path;
        const parts = button.title.split(/[\\/]/).filter(Boolean);
        button.append(node('small', '', parts.length > 2 ? '… / ' + parts.slice(-2).join(' / ') : button.title));
        button.addEventListener('click', () => { void useWorkspace(item.roots[0].path); });
        elements['workspace-results'].append(button);
      }
    } catch (error) { if (version === state.workspaceSearchVersion) { elements['workspace-results'].replaceChildren(); showError(error); } }
  }, 180);
});
presetSelect.addEventListener('change', () => selectPreset(presetSelect.value));
for (const shortcut of elements.shortcuts.children) {
  shortcut.addEventListener('click', () => {
    if (shortcut.dataset.preset !== presetSelect.value) selectPreset(shortcut.dataset.preset);
  });
}
elements['guide-details'].addEventListener('toggle', () => folded.refresh(elements.guide));
elements['api-base-reset'].addEventListener('click', () => {
  const preset = apiPreset(presetSelect.value);
  if (!canResetBaseUrl(preset, baseInput.value)) return;
  invalidateRequests();
  baseInput.value = preset.baseUrl;
  setCandidates(preset.models);
  previewAddress();
  baseInput.focus();
});
elements['get-key'].addEventListener('click', () => {
  const url = apiPreset(presetSelect.value)?.keyUrl;
  if (url) void api['open-external']({ url }).catch(() => showApiStatus('未能打开服务商页面', 'bad'));
});
elements['key-visible'].addEventListener('click', () => revealKey(keyInput.type === 'password'));
baseInput.addEventListener('input', () => {
  invalidateRequests();
  setCandidates(apiPreset(presetSelect.value).models);
  previewAddress();
});
baseInput.addEventListener('blur', () => previewAddress(Boolean(baseInput.value.trim())));
protocolSelect.addEventListener('change', () => {
  invalidateRequests();
  const result = previewAddress(Boolean(baseInput.value.trim()));
  if (result.ok && /^\/v1(beta)?$/.test(new URL(result.baseUrl).pathname)) {
    baseInput.value = new URL(result.baseUrl).origin;
    previewAddress(true);
  }
  setCandidates(apiPreset(presetSelect.value).models);
});
keyInput.addEventListener('input', () => {
  invalidateRequests();
  const address = previewAddress();
  keyOrigin = keyInput.value.trim() && address.ok ? new URL(address.baseUrl).origin : '';
});
for (const field of [modelInput, elements['api-temperature'], elements['api-tokens'], elements['api-prompt']]) {
  field.addEventListener('input', invalidateRequests);
}

function apiFormPayload() {
  const address = previewAddress(true);
  if (!address.ok) {
    baseInput.focus();
    throw new Error(address.error);
  }
  if (keyInput.value.trim()) {
    const origin = new URL(address.baseUrl).origin;
    if (keyOrigin && origin !== keyOrigin) {
      keyInput.focus();
      throw new Error('站点已更改，请重新填写对应密钥');
    }
    keyOrigin = origin;
  }
  const temp = elements['api-temperature'], tokens = elements['api-tokens'];
  if (!temp.value || !temp.validity.valid) throw new Error('温度应在 0 到 ' + temp.max + ' 之间');
  if (!tokens.value || !tokens.validity.valid) throw new Error('最大输出词元应为 1 到 32768 之间的整数');
  const payload = {
    preset: presetSelect.value, protocol: protocolSelect.value, baseUrl: address.baseUrl,
    model: modelInput.value.trim(), systemPrompt: elements['api-prompt'].value,
    temperature: temp.valueAsNumber, maxTokens: tokens.valueAsNumber,
  };
  if (keyInput.value.trim()) payload.apiKey = keyInput.value.trim();
  return payload;
}

async function queryApi(list) {
  const button = list ? fetchButton : elements['api-test'];
  if (state.apiBusy || button.disabled) return;
  invalidateRequests();
  const version = state.modelsFetchVersion;
  button.disabled = true;
  button.setAttribute('aria-busy', 'true');
  showApiStatus(list ? '正在拉取模型…' : '正在检查连接…');
  try {
    const result = await api[list ? 'api-models' : 'api-test'](apiFormPayload());
    if (version !== state.modelsFetchVersion) return;
    if (list && result.ok && result.models.length) {
      setCandidates(result.models);
      modelInput.focus();
      modelInput.select();
    }
    showApiStatus(result.message, result.ok ? 'ok' : 'bad');
  } catch (error) {
    if (version === state.modelsFetchVersion) showApiStatus(error.message, 'bad');
  } finally {
    if (version === state.modelsFetchVersion) {
      button.disabled = false;
      button.removeAttribute('aria-busy');
    }
  }
}
fetchButton.addEventListener('click', () => void queryApi(true));
elements['api-test'].addEventListener('click', () => void queryApi(false));

elements['api-save'].addEventListener('click', async () => {
  if (state.apiBusy || state.sending || state.recording || state.processingAudio || state.importing) {
    showApiStatus('请等待当前操作结束再保存', 'bad');
    return;
  }
  let payload;
  try {
    payload = apiFormPayload();
    if (!payload.model) throw new Error('请填写模型名称');
  } catch (error) { showApiStatus(error.message, 'bad'); return; }
  state.apiBusy = true;
  invalidateRequests();
  elements['settings-scroll'].inert = true;
  elements['api-save'].disabled = elements['api-test'].disabled = true;
  elements['api-save'].setAttribute('aria-busy', 'true');
  showApiStatus('正在保存…');
  try {
    const result = await api['api-settings'](payload);
    state.backend = result.backend;
    renderApiSettings(result.api);
    state.models = result.models;
    const previousModel = elements.model.value;
    elements.model.replaceChildren(new Option('沿用 API 设置', ''));
    for (const model of state.models.filter(entry => !entry.hidden)) elements.model.add(new Option(model.displayName, model.model));
    elements.model.value = previousModel;
    if (elements.model.selectedIndex < 0) elements.model.value = '';
    elements.connection.textContent = state.backend.label;
    setControls();
    showApiStatus(result.backend.ready ? '配置已保存，返回对话即可发送' : '配置已保存，请补充 API Key', result.backend.ready ? 'ok' : 'bad');
  } catch (error) { showApiStatus(error.message, 'bad'); }
  finally {
    state.apiBusy = false;
    elements['settings-scroll'].inert = false;
    elements['api-save'].disabled = elements['api-test'].disabled = false;
    elements['api-save'].removeAttribute('aria-busy');
  }
});
elements['memory-clear'].addEventListener('click', async () => {
  if (state.sending || state.recording || state.processingAudio || state.importing) return;
  if (!window.confirm('清空本机保存的全部对话记忆？已发送图片的本地原文件会在发送成功后释放；未发送附件由退出清理处理。')) return;
  try {
    await api['memory-clear']();
    state.threads = []; state.thread = null; state.threadCursor = null;
    state.histories.clear(); state.active.clear(); state.uncertain.clear(); state.requests.clear();
    await api.select({ threadId: null });
    await newChat(); await loadThreads();
    showApiStatus('本地对话记忆已清空。', 'ok');
  } catch (error) { showError(error); }
});
for (const [id, value] of [['pet-smaller', { delta: -0.1 }], ['pet-larger', { delta: 0.1 }], ['pet-scale', { scale: 0.7 }]]) elements[id].addEventListener('click', async () => {
  try { await window.pet.setScale(value); } catch (error) { showError(error); }
});
window.pet.onScale((scale) => { elements['pet-scale'].textContent = `${Math.round(scale * 100)}%`; });
api.onEvent(receive);
setControls();
void bootstrap();
