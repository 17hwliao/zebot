const { app, BrowserWindow, ipcMain, screen } = require('electron');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');

const root = path.resolve(__dirname, '..');
app.commandLine.appendSwitch('use-fake-device-for-media-stream');
const pause = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));
async function until(check, label) {
  for (let attempt = 0; attempt < 150; attempt++) {
    if (await check()) return;
    await pause(100);
  }
  throw new Error(`Timed out: ${label}`);
}

async function run() {
  const userData = await fs.mkdtemp(path.join(os.tmpdir(), 'zenbot-pocket-ui-'));
  app.setPath('userData', userData); app.setAppPath(root);
  process.argv.push('--chat');
  await import(pathToFileURL(path.join(root, 'src/main/main.js')).href);
  let window;
  await until(() => {
    window = BrowserWindow.getAllWindows().find((entry) => entry.webContents.getURL().includes('/chat.html'));
    return Boolean(window);
  }, 'pocket window creation');
  const evaluate = (source) => window.webContents.executeJavaScript(source);
  await until(() => evaluate(`Boolean(document.getElementById('draft') && !document.getElementById('draft').disabled)`), 'local shell');
  const nativeSize = window.getBounds();
  assert.ok(Math.abs(nativeSize.width - 352) <= 1 && Math.abs(nativeSize.height - 488) <= 1, `DPI-rounded pocket bounds: ${JSON.stringify(nativeSize)}`);
  assert.equal(window.isResizable(), false); assert.equal(window.isMaximizable(), false);
  const boot = await evaluate(`window.companion.bootstrap()`);
  assert.equal(boot.ok, true); assert.equal(boot.data.backend.connected, true);
  assert.equal(boot.data.backend.ready, false);
  assert.ok(Array.isArray(boot.data.models));
  assert.equal(await evaluate(`document.getElementById('send').disabled`), true);
  assert.equal(await evaluate(`document.getElementById('browser').hidden`), true);
  const pet = BrowserWindow.getAllWindows().find((entry) => entry !== window);
  const displays = screen.getAllDisplays();
  const petBounds = pet.getBounds();
  const petDisplay = displays.find((display) => {
    const area = display.workArea;
    return Math.abs(petBounds.x - area.x) <= 1
      && Math.abs(petBounds.y - area.y) <= 1
      && Math.abs(petBounds.width - area.width) <= 1
      && Math.abs(petBounds.height - area.height) <= 1;
  });
  assert.ok(petDisplay, `pet window should cover exactly one display: ${JSON.stringify(petBounds)}`);
  const denied = await pet.webContents.executeJavaScript(`window.companion.bootstrap()`);
  assert.equal(denied.ok, false);
  await until(() => pet.webContents.executeJavaScript(`document.getElementById('petG').getBoundingClientRect().height > 80`), 'pet for scale controls');
  const petBox = await pet.webContents.executeJavaScript(`(() => { const r = document.getElementById('petG').getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height, innerWidth, innerHeight }; })()`);
  assert.ok(petBox.width > 40 && petBox.height > 80, `pet figure should render: ${JSON.stringify(petBox)}`);
  assert.ok(petBox.x + petBox.width > 0 && petBox.x < petBox.innerWidth, `pet should be inside the stage horizontally: ${JSON.stringify(petBox)}`);
  assert.ok(petBox.y + petBox.height > 0 && petBox.y < petBox.innerHeight, `pet should be inside the stage vertically: ${JSON.stringify(petBox)}`);
  const chatStart = window.getBounds();
  const dragX = Math.round(petBox.x + petBox.width / 2);
  const dragY = Math.round(petBox.y + petBox.height / 2);
  pet.webContents.sendInputEvent({ type: 'mouseDown', x: dragX, y: dragY, button: 'left', clickCount: 1 });
  const chatSteps = [];
  for (let step = 1; step <= 12; step++) {
    pet.webContents.sendInputEvent({ type: 'mouseMove', x: dragX + step * 8, y: dragY, button: 'left', movementX: 8, movementY: 0 });
    await pause(16);
    chatSteps.push(window.getBounds().x);
  }
  pet.webContents.sendInputEvent({ type: 'mouseUp', x: dragX + 96, y: dragY, button: 'left', clickCount: 1 });
  await pause(120);
  const chatEnd = window.getBounds();
  assert.notEqual(chatEnd.x, chatStart.x, `chat should follow a dragged pet: ${chatStart.x} -> ${chatEnd.x}`);
  assert.ok(new Set(chatSteps).size >= 4, `chat should follow in multiple steps: ${chatSteps.join(',')}`);
  await pause(500);
  await evaluate(`window.pet.setScale({scale:0.7})`);
  await until(() => pet.webContents.executeJavaScript(`document.documentElement.dataset.petScale === '0.7'`), 'pet scale 70%');
  const before = await pet.webContents.executeJavaScript(`Number(document.documentElement.dataset.petScale)`);
  await evaluate(`document.getElementById('pet-larger').click()`);
  await until(() => evaluate(`document.getElementById('pet-scale').textContent === '80%'`), 'scale button');
  await until(() => pet.webContents.executeJavaScript(`document.documentElement.dataset.petScale === '0.8'`), 'pet scale 80%');
  const after = await pet.webContents.executeJavaScript(`Number(document.documentElement.dataset.petScale)`);
  assert.ok(Math.abs(after / before - 0.8 / 0.7) < 0.001, `scale ratio ${after / before}`);
  assert.equal(JSON.parse(await fs.readFile(path.join(userData, 'config.json'), 'utf8')).window.petScale, 0.8);
  await evaluate(`document.getElementById('pet-scale').click()`);
  await until(() => evaluate(`document.getElementById('pet-scale').textContent === '70%'`), 'scale reset');
  const petScreenshot = path.join(userData, 'pet.png');
  await fs.writeFile(petScreenshot, (await pet.webContents.capturePage()).toPNG());
  const area = screen.getDisplayMatching(window.getBounds()).workArea;
  const bounds = window.getBounds();
  assert.ok(bounds.x >= area.x && bounds.x + bounds.width <= area.x + area.width);
  assert.ok(bounds.y >= area.y && bounds.y + bounds.height <= area.y + area.height);
  const workspaceRoot = path.join(userData, 'workspace-fixture');
  const workspaceChild = path.join(workspaceRoot, 'pocket-sample-project');
  await fs.mkdir(workspaceChild, { recursive: true });
  const remembered = await evaluate(`window.companion['use-workspace']({path:${JSON.stringify(workspaceRoot)}})`);
  assert.equal(remembered.ok, true);
  await evaluate(`document.getElementById('draft').value='当前项目的草稿';document.getElementById('draft').dispatchEvent(new Event('input'));document.getElementById('reconnect').click()`);
  await until(() => evaluate(`Array.from(document.getElementById('project').options).some(option=>option.value==='${remembered.data.id}')`), 'remembered folder');
  await evaluate(`document.getElementById('browse-toggle').click(); document.getElementById('workspace-search').value='pocket-sample';document.getElementById('workspace-search').dispatchEvent(new Event('input'))`);
  await until(() => evaluate(`document.querySelectorAll('.workspace-result').length > 0`), 'folder search');
  await evaluate(`document.querySelector('.workspace-result').click()`);
  await until(() => evaluate(`document.getElementById('browser').hidden && document.getElementById('workspace').textContent.includes('pocket-sample-project')`), 'folder selection');
  assert.equal(await evaluate(`document.getElementById('draft').value`), '');
  const initialProject = boot.data.workspace.id;
  await evaluate(`document.getElementById('project').value='${initialProject}';document.getElementById('project').dispatchEvent(new Event('change'))`);
  await until(() => evaluate(`document.getElementById('draft').value === '当前项目的草稿'`), 'draft scope');
  const image = (await fs.readFile(path.join(root, 'assets/tray.png'))).toString('base64');
  await evaluate(`(() => {const transfer=new DataTransfer();transfer.items.add(new File([Uint8Array.from(atob('${image}'),value=>value.charCodeAt(0))],'tray.png',{type:'image/png'}));document.getElementById('draft').dispatchEvent(new ClipboardEvent('paste',{clipboardData:transfer,bubbles:true,cancelable:true}));})()`);
  await until(() => evaluate(`document.querySelectorAll('.attachment').length === 1`), 'local image attachment');
  assert.equal(await evaluate(`document.getElementById('send').disabled`), true);
  const unconfigured = (await evaluate(`window.companion.bootstrap()`)).data;
  assert.equal(unconfigured.backend.connected, true);
  assert.equal(unconfigured.backend.ready, false);
  const screenshot = path.join(userData, 'pocket-chat.png');
  await fs.writeFile(screenshot, (await window.webContents.capturePage()).toPNG());
  await evaluate(`document.getElementById('browse-toggle').click()`);
  assert.equal(await evaluate(`document.getElementById('conversation').inert`), true);
  assert.equal(await evaluate(`document.getElementById('composer').inert`), true);
  assert.equal(await evaluate(`document.querySelector('.toolbar').inert`), true);
  assert.equal(await evaluate(`document.querySelector('.project-bar').inert`), true);
  await evaluate(`document.getElementById('close').focus()`);
  assert.equal(await evaluate(`document.activeElement.id`), 'workspace-search');
  await fs.writeFile(path.join(userData, 'pocket-projects.png'), (await window.webContents.capturePage()).toPNG());
  await evaluate(`document.getElementById('browse-close').click()`);
  await until(() => evaluate(`document.getElementById('browser').hidden && !document.getElementById('conversation').inert`), 'drawer closes accessibly');
  assert.equal(await evaluate(`document.activeElement.id`), 'browse-toggle');
  const replace = (name, handler) => { ipcMain.removeHandler(`companion:${name}`); ipcMain.handle(`companion:${name}`, handler); };
  const snapshot = (await evaluate(`window.companion.bootstrap()`)).data;
  replace('api-settings', () => ({
    ok: true,
    data: {
      ...snapshot,
      backend: { id: 'api', connected: true, ready: true, configured: true, label: '测试 API' },
      api: { ...snapshot.api, hasApiKey: true, model: 'test-model' },
    },
  }));
  await evaluate(`document.getElementById('api-key').value='test-key';document.getElementById('api-model').value='test-model';document.getElementById('api-save').click()`);
  await until(() => evaluate(`!document.getElementById('send').disabled`), 'API settings enable send');
  const threadUpdatedAt = Date.parse('2026-11-30T12:00:00+08:00');
  const expectedThreadDate = new Date(threadUpdatedAt).toLocaleDateString('zh-CN', { month: 'short', day: 'numeric' });
  const thread = { id: 'pocket-ui-fixture', name: '袖珍对话检查', cwd: root, updatedAt: threadUpdatedAt };
  await evaluate(`window.__probeEvents=[];window.companion.onEvent(message=>window.__probeEvents.push(message));void 0`);
  replace('create', () => ({ ok: true, data: thread }));
  replace('select', () => ({ ok: true, data: {} }));
  const sends = [];
  replace('send', async (_event, payload) => {
    sends.push(payload);
    if (sends.length === 1) { await pause(150); return { ok: false, error: '模拟失败，保留草稿' }; }
    if (sends.length === 3) {
      return { ok: false, error: '网络请求失败：模拟断线', code: 'NETWORK', uncertain: true, threadId: thread.id };
    }
    const emit = (method, params) => window.webContents.send('companion:event', { method, params: { threadId: thread.id, turnId: 'turn-fixture', ...params } });
    const turn = { id: 'turn-fixture', status: 'inProgress', items: [] };
    emit('turn/started', { turn });
    emit('item/started', { item: { id: 'message-fixture', type: 'agentMessage', text: '' } });
    emit('item/agentMessage/delta', { itemId: 'message-fixture', delta: '袖珍流式回复' });
    emit('item/completed', { item: { id: 'message-fixture', type: 'agentMessage', text: '袖珍流式回复' } });
    emit('turn/completed', { turn: { ...turn, status: 'completed' } });
    return { ok: true, data: { turn } };
  });
  await evaluate(`document.getElementById('composer').requestSubmit();document.getElementById('composer').requestSubmit()`);
  await until(() => evaluate(`!document.getElementById('error').hidden && !document.getElementById('send').disabled`), 'failure retains input');
  assert.equal(sends.length, 1);
  assert.equal(await evaluate(`document.getElementById('draft').value`), '当前项目的草稿');
  assert.equal(await evaluate(`document.querySelectorAll('.attachment').length`), 1);
  await evaluate(`document.getElementById('composer').requestSubmit()`);
  try {
    await until(() => evaluate(`document.getElementById('messages').textContent.includes('袖珍流式回复') && !document.getElementById('send').disabled`), 'stream response');
  } catch (error) {
    console.error('stream diagnostic', await evaluate(`JSON.stringify({
      messages: document.getElementById('messages').textContent,
      sendDisabled: document.getElementById('send').disabled,
      activity: document.getElementById('activity').textContent,
      error: document.getElementById('error').textContent,
      errorHidden: document.getElementById('error').hidden,
      thread: document.getElementById('title').textContent,
      sends: ${sends.length},
      events: window.__probeEvents.map(event => event.method),
    })`));
    throw error;
  }
  assert.equal(sends[1].attachmentIds.length, 1);
  assert.equal(await evaluate(`document.getElementById('draft').value`), '');
  assert.equal(await evaluate(`document.querySelectorAll('.message.agent').length`), 1);
  assert.equal(
    await evaluate(`document.querySelector('.thread small').textContent.includes(${JSON.stringify(expectedThreadDate)})`),
    true,
  );
  assert.equal(await evaluate(`document.documentElement.scrollWidth <= innerWidth`), true);
  await evaluate(`document.getElementById('draft').value='结果不明测试';document.getElementById('draft').dispatchEvent(new Event('input'));document.getElementById('composer').requestSubmit()`);
  await until(
    () => evaluate(`document.getElementById('send').disabled && document.getElementById('activity').textContent.includes('结果不明')`),
    'uncertain result disables send',
  );
  assert.equal(sends.length, 3);
  assert.equal(await evaluate(`document.getElementById('draft').value`), '结果不明测试');
  await evaluate(`document.getElementById('browse-toggle').click();document.getElementById('new-chat').click()`);
  await until(() => evaluate(`document.getElementById('browser').hidden && !document.getElementById('send').disabled`), 'new chat recovers uncertain thread');
  replace('transcribe', () => ({ ok: true, data: { text: '录音通路检查' } }));
  await evaluate(`document.getElementById('record').click()`);
  await until(() => evaluate(`document.getElementById('record').classList.contains('recording')`), 'record capture');
  await pause(300); window.hide();
  await until(() => evaluate(`document.getElementById('draft').value.includes('录音通路检查')`), 'hidden recording stop');
  assert.equal(await evaluate(`document.getElementById('record').classList.contains('recording')`), false);
  window.show(); window.close();
  assert.equal(window.isDestroyed(), false); assert.equal(window.isVisible(), false);
  assert.equal(pet.isDestroyed(), false);
  console.log(JSON.stringify({ passed: true, defaultUnconfigured: true, singleDisplay: true, size: [nativeSize.width, nativeSize.height], scalePersists: true, folderSearch: true, localImageDraft: true, draftIsolation: true, apiSettingsGate: true, simulatedStream: true, duplicatePrevented: true, failurePreservesInput: true, uncertainGatesSend: true, threadDateMilliseconds: true, drawerInert: true, hidingStopsMic: true, closeHides: true, screenshot, petScreenshot }));
}

run().then(() => app.quit()).catch((error) => { console.error(error); app.exit(1); });
