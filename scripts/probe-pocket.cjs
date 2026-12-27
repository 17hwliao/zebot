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
  // For a second Electron process, reuse only the previous isolated probe profile.
  const restart = process.argv.find(arg => arg.startsWith('--verify-scene-restart='))?.split('=')[1];
  if (restart) assert.match(restart, /^zenbot-pocket-ui-[a-zA-Z0-9]{6}$/);
  const userData = restart ? path.join(os.tmpdir(), restart) : await fs.mkdtemp(path.join(os.tmpdir(), 'zenbot-pocket-ui-'));
  console.log('Probe directory:', userData);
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
  await evaluate(`window.__probeCspViolations = [];
    document.addEventListener('securitypolicyviolation', event => window.__probeCspViolations.push(event.violatedDirective))`);
  const nativeSize = window.getBounds();
  assert.ok(Math.abs(nativeSize.width - 352) <= 1 && Math.abs(nativeSize.height - 488) <= 1, `DPI-rounded pocket bounds: ${JSON.stringify(nativeSize)}`);
  assert.equal(window.isResizable(), false); assert.equal(window.isMaximizable(), false);
  const boot = await evaluate(`window.companion.bootstrap()`);
  assert.equal(boot.ok, true); assert.equal(boot.data.backend.connected, true);
  if (restart) {
    const previous = JSON.parse(await fs.readFile(path.join(userData, 'geometry.json'), 'utf8'));
    assert.notEqual(previous.pid, process.pid);
    assert.equal(boot.data.chatScene, 'studio');
    assert.equal(await evaluate("document.documentElement.dataset.pfScene"), 'studio');
    assert.equal(await evaluate("document.getElementById('chat-scene').value"), 'studio');
    console.log(JSON.stringify({ passed: true, sceneRestart: true, scene: boot.data.chatScene,
      previousPid: previous.pid, pid: process.pid, previousPort: previous.port, port: new URL(window.webContents.getURL()).port }));
    return;
  }
  assert.equal(boot.data.chatScene, 'aurora');
  assert.equal(boot.data.backend.ready, false);
  assert.ok(Array.isArray(boot.data.models));
  const checkConnectButton = async () => {
    assert.equal(await evaluate(`document.getElementById('send').disabled`), false);
    assert.equal(await evaluate(`document.getElementById('send').textContent`), '连接模型');
    assert.equal(await evaluate(`document.getElementById('send').dataset.action`), 'connect-api');
  };
  const $ = id => `document.getElementById('${id}')`;
  const click = id => evaluate(`${$(id)}.click()`);
  const change = (id, value, event = 'change') => evaluate(`${$(id)}.value=${JSON.stringify(value)};
    ${$(id)}.dispatchEvent(new Event('${event}', { bubbles:true }))`);
  const readyView = async id => {
    await until(() => evaluate(`!${$(id)}.hidden && !${$('panel')}.inert && ${$('pixel-mask')}.hidden`), id);
    assert.equal(await evaluate(`[...document.querySelectorAll('.view')].every(v =>
      v.id === '${id}' ? !v.inert && !v.hidden : v.inert && v.hidden)`), true);
  };
  const focus = async id => assert.equal(await evaluate('document.activeElement.id'), id);
  const reducedMotion = await evaluate("matchMedia('(prefers-reduced-motion: reduce)').matches");
  if (process.argv.includes('--force-prefers-reduced-motion')) assert.equal(reducedMotion, true);
  const geometry = { pid: process.pid, port: new URL(window.webContents.getURL()).port };
  async function pointerClick(selector) {
    const point = await evaluate(`(() => {
      const el = document.querySelector('${selector}');
      const {x,y,width,height} = el.getBoundingClientRect();
      const px = Math.round(x+width/2), py = Math.round(y+height/2);
      return {x:px, y:py, hit:el.contains(document.elementFromPoint(px,py))};
    })()`);
    assert.ok(point.hit, selector);
    for (const type of ['mouseDown','mouseUp']) {
      window.webContents.sendInputEvent({type, x:point.x, y:point.y, button:'left', clickCount:1});
    }
  }
  const frame = () => evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))');
  await evaluate(`import(new URL('./chat.js', location.href)).then(module => {
    window.__folds = module.folded;
  })`);
  async function checkFrames() {
    await frame();
    const check = await evaluate(`(() => {
      const items = [...document.querySelectorAll('[data-pf-fold]')];
      const frames = [];
      for (const host of items.filter(el => el.getClientRects().length)) {
        const svg = host.querySelector(':scope > svg.pf-fold');
        const r = host.getBoundingClientRect();
        const box = svg.viewBox.baseVal;
        const face = svg.lastElementChild;
        const style = getComputedStyle(host);
        const key = host.dataset.pfFold;
        const ok = Math.abs(r.width-box.width)<.01 && Math.abs(r.height-box.height)<.01 &&
          face.getAttribute('vector-effect') === 'non-scaling-stroke' && face.getTotalLength() > 0 &&
          style.transform === 'none' && style.overflow === 'visible' && host.scrollWidth <= host.clientWidth + 4;
        const record = { key, ok, variant: host.dataset.pfFoldVariant || '0', box: [r.x,r.y,r.width,r.height] };
        if (key.startsWith('bubble')) {
          const right = key === 'bubble-right';
          const points = face.getAttribute('d').slice(1,-2).split(' L').map(pair => Number(pair.split(' ')[0]));
          record.tail = right ? Math.max(...points)-points[0] : points[0]-Math.min(...points);
          const text = host.querySelector('.content').getBoundingClientRect();
          record.gaps = [text.left-r.left, r.right-text.right, text.top-r.top, r.bottom-text.bottom];
          record.ok &&= record.tail === 16 && record.gaps[0] >= (right ? 14 : 28)-.01 &&
            record.gaps[1] >= (right ? 28 : 14)-.01 && record.gaps[2] >= 10.99 && record.gaps[3] >= 10.99 &&
            r.bottom+3 <= document.getElementById('conversation').getBoundingClientRect().bottom &&
            r.top >= document.getElementById('conversation').getBoundingClientRect().top;
        }
        frames.push(record);
      }
      const before = window.__folds.stats();
      window.__folds.refresh(); window.__folds.refresh();
      return { frames, before, total:items.length };
    })()`);
    assert.ok(check.frames.every(item => item.ok), JSON.stringify(check.frames));
    assert.equal(check.before.activeCount, check.total);
    await frame();
    assert.deepEqual(await evaluate('window.__folds.stats()'), check.before, 'same-size refresh is a no-op');
    return check.frames;
  }
  const scene = async (name, color) => {
    await change('chat-scene',name);
    await until(() => evaluate("!document.getElementById('chat-scene').disabled"), 'scene write');
    assert.equal(JSON.parse(await fs.readFile(path.join(userData, 'config.json'), 'utf8')).window.chatScene, name);
    assert.equal((await evaluate('window.companion.bootstrap()')).data.chatScene, name);
    assert.deepEqual(await evaluate(`[document.documentElement.dataset.pfScene,localStorage.getItem('zenbot.chat.scene'),
      getComputedStyle(document.querySelector('main')).backgroundColor]`),[name,name,color]);
  };

  async function capture(name, targets) {
    await evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))');
    const file = path.join(userData, 'pocket-' + name + '.png');
    await fs.writeFile(file, (await window.webContents.capturePage()).toPNG());
    geometry[name] = await evaluate(`(() => {
      const visible = [...document.querySelectorAll('main,.view:not([hidden]),#settings-scroll,#conversation,#composer,#tabs')]
        .filter(el => el.clientWidth > 0);
      const overflow = visible.filter(el => el.scrollWidth > el.clientWidth).map(el => el.id);
      const controls = {};
      const boxes = [];
      const clipped = [];
      const ids = ${JSON.stringify(targets)};
      for (const id of ids) {
        const el = document.getElementById(id);
        const { x, y, width, height } = el.getBoundingClientRect();
        controls[id] = [x,y,width,height].map(Math.round);
        for (const box of boxes) {
          if (box.x < x+width && box.right > x && box.y < y+height && box.bottom > y) clipped.push(id + ' overlaps ' + box.id);
        }
        boxes.push({id,x,y,right:x+width,bottom:y+height});
        if (width <= 0 || height <= 0 || x < 0 || x + width > innerWidth || y < 0 || y + height > innerHeight ||
          ![y+2, y+height-2].every(py => el.contains(document.elementFromPoint(x+width/2, py)))) clipped.push(id);
      }
      for (const button of document.querySelectorAll('button')) {
        if (button.clientWidth && button.scrollWidth > button.clientWidth + 1 && !button.matches('.workspace-result,.thread')) {
          clipped.push(button.id || button.textContent);
        }
      }
      return { viewport:[innerWidth, innerHeight], pageWidth:document.documentElement.scrollWidth, controls, overflow, clipped };
    })()`);
    const info = geometry[name];
    info.folds = await checkFrames();
    assert.ok(info.pageWidth <= info.viewport[0]);
    assert.deepEqual(info.overflow, [], name + ' horizontal overflow');
    assert.deepEqual(info.clipped, [], name + ' clipped controls');
    return file;
  }
  const fields = ['api-preset','api-protocol','api-base','api-key','api-model','fetch-models','api-test','api-save','settings-close'];
  const checkSettings = async () => {
    await readyView('view-settings');
    await focus('api-key');
    assert.equal(await evaluate(`${$('error')}.hidden`), true);
  };
  await checkConnectButton();
  await readyView('view-chat');
  assert.equal(boot.data.api.preset, 'deepseek');
  for (const variant of ['primary','secondary','ghost','danger','icon']) {
    assert.ok(await evaluate(`!!document.querySelector('.pf-btn--${variant}')`));
  }
  await evaluate(`${$('draft')}.focus()`);
  assert.ok(await evaluate(`getComputedStyle(${$('draft')}).outlineStyle === 'none' &&
    getComputedStyle(${$('composer')}).outlineStyle !== 'none'`));
  assert.equal(await evaluate("document.documentElement.dataset.pfScene"), 'aurora');
  assert.equal(boot.data.api.presets.length, 19);
  const visual = await evaluate(`(() => {
    const rules = [...document.styleSheets].flatMap(sheet => [...sheet.cssRules]).map(r => r.cssText).join(' ');
    const buttons = [...document.querySelectorAll('button')].filter(b => b.getClientRects().length);
    return {
      outer: buttons.every(b => getComputedStyle(b).clipPath === 'none' && getComputedStyle(b,'::before').clipPath !== 'none'),
      clean: !rules.includes('backdrop-filter') && !rules.includes('blur(') && !rules.includes('transition: all') &&
        !rules.includes('rgb(230, 57, 70)'),
      ink: getComputedStyle(document.documentElement).getPropertyValue('--pf-border').trim(),
      focus: getComputedStyle(document.getElementById('composer')).outlineWidth,
    };
  })()`);
  assert.ok(visual.outer && visual.clean);
  assert.equal(visual.ink, '#171a24');
  assert.ok(parseFloat(visual.focus)>=2);
  await until(() => window.isVisible() && !window.webContents.isLoading(), 'visible chat window');
  window.focus();
  await until(() => window.isFocused(), 'native chat focus');
  await frame();
  const keyboard = window.webContents.debugger;
  keyboard.attach();
  try {
    await keyboard.sendCommand('Emulation.setFocusEmulationEnabled', { enabled:true });
    await evaluate("document.getElementById('draft').focus()");
    for (const next of ['images', 'record', 'send']) {
      for (const type of ['rawKeyDown', 'keyUp']) {
        await keyboard.sendCommand('Input.dispatchKeyEvent', { type, key:'Tab', code:'Tab', windowsVirtualKeyCode:9 });
      }
      await until(() => evaluate(`document.activeElement.id === '${next}'`), 'Tab to ' + next);
      assert.ok(await evaluate(`document.activeElement.matches(':focus-visible') &&
        getComputedStyle(document.activeElement).outlineStyle !== 'none'`));
    }
  } finally {
    keyboard.detach();
  }
  await evaluate("document.getElementById('draft').focus()");
  await until(() => evaluate(`document.querySelector('.portrait image').getBBox().width > 0`), 'portrait ready');
  const screenshot = await capture('chat', ['quick-cn','quick-relay','draft','images','record','send']);
  await evaluate(`window.__ticks = 0;
    const startOscillator = OscillatorNode.prototype.start;
    OscillatorNode.prototype.start = function (...args) {
      window.__ticks++;
      return startOscillator.apply(this, args);
    };
    void 0`);
  const mutePoint = await evaluate(`(() => {
    const {x,y,width,height} = document.getElementById('mute').getBoundingClientRect();
    return {x:Math.round(x+width/2),y:Math.round(y+height/2)};
  })()`);
  window.focus();
  for (const type of ['mouseDown','mouseUp']) {
    window.webContents.sendInputEvent({ type, ...mutePoint, button:'left', clickCount:1 });
  }
  await until(() => evaluate("localStorage.getItem('zenbot.chat.muted') === 'true'"), 'mute button');
  const ticks = await evaluate('window.__ticks');
  assert.ok(ticks > 0, 'trusted gesture unlocks button sound');
  await click('chat-toggle');
  assert.equal(await evaluate('window.__ticks'), ticks);
  await click('mute');
  assert.equal(await evaluate("localStorage.getItem('zenbot.chat.muted')"), 'false');
  // The real pointer entering the mute button can start the 90 ms hover cooldown.
  await pause(110);
  const hoverCount = await evaluate(`(() => {
    const enter = () => document.getElementById('chat-toggle').dispatchEvent(new PointerEvent('pointerover', {pointerType:'mouse'}));
    const before = window.__ticks;
    enter(); enter();
    return window.__ticks - before;
  })()`);
  assert.equal(hoverCount, 1);
  const start = await evaluate(`(() => {
    const mask = ${$('pixel-mask')};
    window.__phases = [];
    new MutationObserver(() => {
      if (mask.dataset.phase) window.__phases.push([mask.dataset.phase, ${$('view-chat')}.hidden, ${$('panel')}.inert]);
    }).observe(mask, {attributes:true,attributeFilter:['data-phase']});
    ${$('send')}.click();
    if (!mask.hidden) ${$('browse-toggle')}.click();
    return [mask.hidden, mask.childElementCount, ${$('panel')}.inert, ${$('view-settings')}.hidden];
  })()`);
  assert.deepEqual(start, [reducedMotion, 160, !reducedMotion, !reducedMotion]);
  await checkSettings();
  assert.deepEqual(await evaluate('window.__phases'), reducedMotion ? [] : [['cover',false,true],['reveal',true,true]]);
  const apiScreenshot = await capture('api', [...fields,'get-key']);
  const apiKeyBounds = geometry.api.controls['api-key'];
  assert.equal(boot.data.api.presets.length, 19);
  assert.ok(boot.data.api.presets.every(p => p.steps.length === 3 && p.keyHint));
  assert.equal(await evaluate(`${$('api-base-reset')}.hidden`), true);
  await pointerClick('#guide-details summary');
  await until(() => evaluate(`${$('guide-details')}.open`), 'expand steps');
  const guideScreenshot = await capture('api-guide', ['guide-text','get-key','guide-steps','guide-key-hint','api-test','api-save']);
  assert.ok(geometry['api-guide'].folds[0].box[3] > geometry.api.folds[0].box[3] + 60);
  assert.equal(await evaluate("document.querySelectorAll('#guide-steps li').length"), 3);
  assert.match(await evaluate("document.getElementById('guide-key-hint').textContent"), /sk-/);
  await pointerClick('#guide-details summary');
  await until(() => evaluate(`!${$('guide-details')}.open`), 'collapse steps');
  assert.equal((await checkFrames())[0].box[3], geometry.api.folds[0].box[3]);
  await change('api-base','http://bad.invalid','input');
  assert.equal(await evaluate(`!${$('api-base-reset')}.hidden && ${$('endpoint')}.classList.contains('bad')`), true);
  await pointerClick('#api-base-reset');
  await until(() => evaluate(`${$('api-base-reset')}.hidden`), 'reset official address');
  await focus('api-base');
  assert.deepEqual(await evaluate(`[${$('api-base')}.value,${$('endpoint')}.textContent,${$('api-base')}.getAttribute('aria-invalid')]`),
    ['https://api.deepseek.com/v1','https://api.deepseek.com/v1/chat/completions','false']);
  const domestic = boot.data.api.presets.filter(p => p.group === 'domestic' && !p.aliasOf);
  assert.equal(domestic.length, 10);
  for (const preset of boot.data.api.presets.filter(p => !p.aliasOf)) {
    await change('api-preset', preset.id);
    assert.deepEqual(await evaluate(`[[...${$('guide-steps')}.children].map(li => li.textContent), ${$('guide-key-hint')}.textContent]`),
      [preset.steps.map(s => s.slice(3)),preset.keyHint]);
  }
  for (const preset of domestic) {
    await change('api-preset', preset.id);
    assert.deepEqual(await evaluate(`[${$('api-base')}.value, ${$('api-model')}.value, ${$('guide-text')}.textContent,
      ${$('get-key')}.hidden, ${$('api-protocol')}.disabled, [...${$('api-models')}.options].map(o=>o.value)]`),
    [preset.baseUrl, preset.defaultModel, preset.guide, false, true, preset.models]);
  }
  const deniedLink = await evaluate("window.companion['open-external']({url:'https://example.invalid/'})");
  assert.equal(deniedLink.ok, false);
  assert.match(deniedLink.error, /不允许打开/);
  await click('key-visible');
  assert.equal(await evaluate(`${$('api-key')}.type`), 'text');
  await click('settings-close');
  await readyView('view-chat');
  assert.equal(await evaluate(`${$('api-key')}.type`), 'password');
  await focus('send');
  await click('quick-relay');
  await readyView('view-settings');
  await focus('api-base');
  assert.equal(await evaluate(`${$('api-preset')}.value`), 'relay');
  assert.equal(await evaluate(`${$('get-key')}.hidden`), true);
  const neutralAddress = async () => {
    assert.deepEqual(await evaluate(`[${$('api-base')}.value, ${$('api-base')}.getAttribute('aria-invalid'),
      ${$('api-base-reset')}.hidden, ${$('endpoint')}.classList.contains('bad'), ${$('endpoint')}.textContent]`),
      ['', 'false', true, false, '粘贴你的站点地址后自动预览请求端点']);
  };
  await neutralAddress();
  await evaluate(`${$('api-base')}.blur()`);
  await neutralAddress();
  for (const action of ['api-save', 'api-test', 'fetch-models']) {
    await click(action);
    assert.equal(await evaluate(`${$('endpoint')}.classList.contains('bad') && ${$('api-base')}.getAttribute('aria-invalid') === 'true'`), true);
    await focus('api-base');
  }
  await change('api-base', 'relay.example.org', 'input');
  await evaluate(`${$('api-base')}.blur()`);
  for (const [protocol, suffix] of [['anthropic','/v1/messages'], ['gemini','/v1beta/models/{model}:streamGenerateContent'], ['openai','/v1/chat/completions']]) {
    await change('api-protocol', protocol);
    assert.equal(await evaluate(`${$('endpoint')}.textContent`), 'https://relay.example.org' + suffix);
  }
  assert.equal(await evaluate(`${$('api-base')}.value`), 'https://relay.example.org/v1');
  const relayScreenshot = await capture('relay', fields);
  await change('api-preset','custom');
  await neutralAddress();
  assert.equal(await evaluate(`${$('api-protocol')}.disabled`), false);
  await change('api-preset','deepseek');
  await click('settings-close');
  await readyView('view-chat');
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
  pet.webContents.send('pet:update', {
    state: 'listening', bubble: { id: 'probe-listen', text: '在听啦，想聊点什么？', tone: 'listen', holdMs: 5000 },
  });
  const petMetrics = () => pet.webContents.executeJavaScript(`(() => {
    const bubble = document.getElementById('bubble'), voice = document.getElementById('voice');
    if (!bubble.style.left || !bubble.style.top ||
        getComputedStyle(bubble).opacity !== '1' || getComputedStyle(voice).opacity !== '1') return null;
    const bounds = [bubble,voice,document.getElementById('petG')].map(el => {
      const {x,y,width,height} = el.getBoundingClientRect();
      return [x,y,width,height].map(Math.round);
    });
    return { bounds, viewport:[innerWidth,innerHeight] };
  })()`);
  await until(async () => {
    const metrics = await petMetrics();
    return metrics && metrics.bounds[0][0] >= 0 && metrics.bounds[0][1] >= 0;
  }, 'positioned comic speech and listening badge');
  const stage = await petMetrics();
  for (const [x,y,w,h] of stage.bounds.slice(0,2)) {
    assert.ok(x>=0 && y>=0 && x+w+3<=stage.viewport[0] && y+h+3<=stage.viewport[1], JSON.stringify(stage));
  }
  const [balloon, badge, figure] = stage.bounds;
  assert.ok(balloon[1]+balloon[3]+3 <= figure[1], 'speech clears the pet ' + JSON.stringify(stage));
  assert.ok(badge[0] >= figure[0]+figure[2] || badge[0]+badge[2]+3 <= figure[0], 'badge clears pet ' + JSON.stringify(stage));
  geometry.pet = stage;
  await fs.writeFile(petScreenshot, (await pet.webContents.capturePage()).toPNG());
  pet.webContents.send('pet:update', { state:'idle', bubble:null });
  const area = screen.getDisplayMatching(window.getBounds()).workArea;
  const bounds = window.getBounds();
  assert.ok(bounds.x >= area.x && bounds.x + bounds.width <= area.x + area.width);
  assert.ok(bounds.y >= area.y && bounds.y + bounds.height <= area.y + area.height);
  const workspaceRoot = path.join(userData, 'workspace-fixture');
  const workspaceChild = path.join(workspaceRoot, 'pocket-sample-project');
  await fs.mkdir(workspaceChild, { recursive: true });
  const remembered = await evaluate(`window.companion['use-workspace']({path:${JSON.stringify(workspaceRoot)}})`);
  assert.equal(remembered.ok, true);
  await evaluate(`document.getElementById('draft').value='给这张图配一句桌宠开场白吧。';document.getElementById('draft').dispatchEvent(new Event('input'));document.getElementById('reconnect').click()`);
  await until(() => evaluate(`Array.from(document.getElementById('project').options).some(option=>option.value==='${remembered.data.id}')`), 'remembered folder');
  await click('browse-toggle');
  await readyView('browser');
  await evaluate(`document.getElementById('workspace-search').value='pocket-sample';document.getElementById('workspace-search').dispatchEvent(new Event('input'))`);
  await until(() => evaluate(`document.querySelectorAll('.workspace-result').length > 0`), 'folder search');
  await evaluate(`document.querySelector('.workspace-result').click()`);
  await until(() => evaluate(`document.getElementById('browser').hidden && document.getElementById('workspace').textContent.includes('pocket-sample-project')`), 'folder selection');
  assert.equal(await evaluate(`document.getElementById('draft').value`), '');
  await readyView('view-chat');
  await click('browse-toggle');
  await readyView('browser');
  const initialProject = boot.data.workspace.id;
  await evaluate(`document.getElementById('project').value='${initialProject}';document.getElementById('project').dispatchEvent(new Event('change'))`);
  await until(() => evaluate(`document.getElementById('draft').value === '给这张图配一句桌宠开场白吧。'`), 'draft scope');
  await click('chat-toggle');
  await readyView('view-chat');
  const image = (await fs.readFile(path.join(root, 'assets/tray.png'))).toString('base64');
  await evaluate(`(() => {const transfer=new DataTransfer();transfer.items.add(new File([Uint8Array.from(atob('${image}'),value=>value.charCodeAt(0))],'tray.png',{type:'image/png'}));document.getElementById('draft').dispatchEvent(new ClipboardEvent('paste',{clipboardData:transfer,bubbles:true,cancelable:true}));})()`);
  await until(() => evaluate(`document.querySelectorAll('.attachment').length === 1`), 'local image attachment');
  await checkConnectButton();
  await evaluate(`document.getElementById('send').click()`);
  await checkSettings();
  assert.equal(await evaluate(`document.getElementById('draft').value`), '给这张图配一句桌宠开场白吧。');
  assert.equal(await evaluate(`document.querySelectorAll('.attachment').length`), 1);
  await evaluate(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`);
  await readyView('view-chat');
  assert.equal(await evaluate(`document.activeElement.id`), 'send');
  const unconfigured = (await evaluate(`window.companion.bootstrap()`)).data;
  assert.equal(unconfigured.backend.connected, true);
  assert.equal(unconfigured.backend.ready, false);
  await click('browse-toggle');
  await readyView('browser');
  await evaluate(`${$('draft')}.focus()`);
  await focus('workspace-search');
  const projectsScreenshot = await capture('projects', ['project','workspace-search','folder','search','new-chat','reconnect']);
  await click('browse-close');
  await readyView('view-chat');
  await focus('browse-toggle');
  const replace = (name, handler) => { ipcMain.removeHandler(`companion:${name}`); ipcMain.handle(`companion:${name}`, handler); };
  await evaluate(`${$('draft')}.focus();
    document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))`);
  await checkSettings();

  let release, received = 0;
  const server = require('node:http').createServer((req, res) => {
    if (req.url !== '/v1/models' || req.headers.authorization) { res.writeHead(400).end(); return; }
    received++;
    const reply = () => res.writeHead(200, {'Content-Type':'application/json'}).end(JSON.stringify({data:[{id:'local-model'}]}));
    if (received === 1) release = reply;
    else reply();
  });
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  try {
    const local = 'http://127.0.0.1:' + server.address().port;
    await change('api-preset','relay');
    await change('api-base', local, 'input');
    await change('api-key', 'probe-only', 'input');
    await change('api-base', 'http://localhost:' + server.address().port, 'input');
    await click('api-test');
    assert.match(await evaluate(`${$('api-status')}.textContent`), /站点已更改/);
    assert.equal(received, 0);
    await change('api-key', '', 'input');
    await change('api-base', local, 'input');
    await click('fetch-models');
    await until(() => Boolean(release), 'local models request');
    await change('api-preset','zhipu');
    release();
    await pause(150);
    assert.equal(await evaluate(`${$('api-models')}.options[0].value`), 'glm-4-plus');
    assert.equal(await evaluate(`${$('api-status')}.textContent`), '');
    await change('api-preset','relay');
    await change('api-base', local, 'input');
    await click('fetch-models');
    await until(() => evaluate(`${$('api-models')}.options[0]?.value === 'local-model'`), 'relay model choices');
    await click('api-test');
    await until(() => evaluate(`${$('api-status')}.textContent === '连接成功'`), 'connection test');
    await change('api-model','local-model','input');
    await evaluate(`${$('advanced')}.open = true`);
    await change('api-prompt','桌面助手','input');
    await change('api-temperature','0.35','input');
    await change('api-tokens','0','input');
    await click('api-save');
    assert.equal(await evaluate(`${$('api-status')}.classList.contains('bad') && ${$('api-prompt')}.value === '桌面助手'`), true);
    await change('api-tokens','1024','input');
    await click('api-save');
    await until(() => evaluate(`!${$('send')}.disabled && ${$('send')}.textContent === '发送 ↑' && ${$('send')}.dataset.action === 'send'`), 'API settings enable send');
    const saved = JSON.parse(await fs.readFile(path.join(userData,'config.json'), 'utf8')).api;
    assert.deepEqual([saved.preset,saved.baseUrl,saved.model,saved.temperature,saved.maxTokens,saved.systemPrompt],
      ['relay',local+'/v1','local-model',.35,1024,'桌面助手']);
  } finally {
    server.closeAllConnections();
    server.close();
  }
  await click('settings-close');
  await readyView('view-chat');
  await focus('draft');
  const threadUpdatedAt = Date.parse('2026-11-30T12:00:00+08:00');
  const expectedThreadDate = new Date(threadUpdatedAt).toLocaleDateString('zh-CN', { month: 'short', day: 'numeric' });
  const thread = { id: 'pocket-ui-fixture', name: '桌宠开场白', cwd: root, updatedAt: threadUpdatedAt };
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
    const user = { id: 'user-fixture', type: 'userMessage', content: [
      { type: 'text', text: payload.text }, ...payload.attachmentIds.map(() => ({ type: 'image' })),
    ] };
    const turn = { id: 'turn-fixture', status: 'inProgress', items: [user] };
    emit('turn/started', { turn });
    emit('item/started', { item: { id: 'message-fixture', type: 'agentMessage', text: '' } });
    emit('item/agentMessage/delta', { itemId: 'message-fixture', delta: '试试这句！' });
    await until(() => evaluate(`!!document.querySelector('.message.agent svg.pf-fold[viewBox]')`), 'first streamed frame');
    const initialHeight = await evaluate(`document.querySelector('.message.agent svg').viewBox.baseVal.height`);
    const delta = '\n「我在桌角等你，一起开工吧！」';
    emit('item/agentMessage/delta', { itemId: 'message-fixture', delta });
    await until(() => evaluate(`document.querySelector('.message.agent svg').viewBox.baseVal.height > ${initialHeight}`), 'stream resizes frame');
    const assistant = { id: 'message-fixture', type: 'agentMessage', text: '试试这句！' + delta };
    emit('item/completed', { item: assistant });
    emit('turn/completed', { turn: { ...turn, items: [user,assistant], status: 'completed' } });
    return { ok: true, data: { turn } };
  });
  await evaluate(`document.getElementById('composer').requestSubmit();document.getElementById('composer').requestSubmit()`);
  await until(() => evaluate(`!document.getElementById('error').hidden && !document.getElementById('send').disabled`), 'failure retains input');
  assert.equal(sends.length, 1);
  assert.equal(await evaluate(`document.getElementById('draft').value`), '给这张图配一句桌宠开场白吧。');
  assert.equal(await evaluate(`document.querySelectorAll('.attachment').length`), 1);
  await evaluate(`document.getElementById('composer').requestSubmit()`);
  try {
    await until(() => evaluate(`document.getElementById('messages').textContent.includes('试试这句！') && !document.getElementById('send').disabled`), 'stream response');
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
  assert.ok(await evaluate("document.querySelector('.message.agent .content').textContent.includes(String.fromCharCode(10))"));
  const messagesScreenshot = await capture('messages', ['draft','send']);
  assert.deepEqual(geometry.messages.folds.filter(f=>f.key.startsWith('bubble')).map(f=>[f.key,f.variant]),
    [['bubble-right','0'],['bubble-left','1']]);
  await evaluate("window.__oldBubble = document.querySelector('.message.agent'); void 0");
  await click('settings-toggle');
  await readyView('view-settings');
  await evaluate("document.getElementById('advanced').open=false; document.querySelector('#local-settings summary').click(); document.getElementById('chat-scene').focus()");
  const savedBase = await evaluate(`${$('api-base')}.value`);
  await change('api-preset','deepseek');
  await change('api-preset','relay');
  assert.equal(await evaluate(`${$('api-base')}.value`), savedBase);
  const rename = fs.rename;
  try {
    fs.rename = async (from, to) => {
      if (to === path.join(userData, 'config.json')) throw new Error('probe write rejection');
      return rename(from, to);
    };
    await change('chat-scene', 'studio');
    await until(() => evaluate("document.getElementById('api-status').textContent.includes('配色保存失败')"), 'scene rollback');
    assert.equal(await evaluate("document.documentElement.dataset.pfScene"), 'aurora');
    assert.equal(JSON.parse(await fs.readFile(path.join(userData, 'config.json'), 'utf8')).window.chatScene,'aurora');
  } finally { fs.rename = rename; }
  await scene('reading','rgb(242, 236, 224)');
  const readingScreenshot = await capture('reading',['chat-scene','api-save']);
  await scene('studio','rgb(26, 30, 36)');
  await click('chat-toggle');
  await readyView('view-chat');
  const studioScreenshot = await capture('studio',['draft','send']);
  await click('settings-toggle');
  await readyView('view-settings');
  assert.equal(await evaluate("document.getElementById('chat-scene').value"), 'studio');
  await scene('aurora','rgb(231, 239, 247)');
  await click('chat-toggle');
  await readyView('view-chat');
  await evaluate(`document.getElementById('draft').value='结果不明测试';document.getElementById('draft').dispatchEvent(new Event('input'));document.getElementById('composer').requestSubmit()`);
  await until(
    () => evaluate(`document.getElementById('send').disabled && document.getElementById('activity').textContent.includes('结果不明')`),
    'uncertain result disables send',
  );
  assert.equal(sends.length, 3);
  assert.equal(await evaluate(`document.getElementById('draft').value`), '结果不明测试');
  await click('browse-toggle');
  await readyView('browser');
  await click('new-chat');
  await readyView('view-chat');
  await until(() => evaluate(`document.getElementById('browser').hidden && !document.getElementById('send').disabled`), 'new chat recovers uncertain thread');
  assert.ok(await evaluate("!window.__oldBubble.isConnected && !window.__oldBubble.querySelector('.pf-fold')"));
  await checkFrames();
  replace('transcribe', () => ({ ok: true, data: { text: '录音通路检查' } }));
  await evaluate(`document.getElementById('record').click()`);
  await until(() => evaluate(`document.getElementById('record').classList.contains('recording')`), 'record capture');
  await pause(300); window.hide();
  await until(() => evaluate(`document.getElementById('draft').value.includes('录音通路检查')`), 'hidden recording stop');
  assert.equal(await evaluate(`document.getElementById('record').classList.contains('recording')`), false);
  assert.deepEqual(await evaluate('window.__probeCspViolations'), []);
  await scene('studio','rgb(26, 30, 36)');
  await evaluate("localStorage.removeItem('zenbot.chat.scene')");
  await evaluate(`window.addEventListener('pagehide', () => {
    const clean = window.__folds.stats().activeCount === 0 && !document.querySelector('svg.pf-fold');
    sessionStorage.setItem('probe-clean', String(clean));
  }, {once:true})`);
  await new Promise(resolve => {
    window.webContents.once('did-finish-load', resolve);
    window.webContents.reload();
  });
  assert.equal(await evaluate("sessionStorage.getItem('probe-clean')"), 'true');
  await until(() => evaluate("!document.getElementById('draft').disabled && document.documentElement.dataset.pfScene === 'studio'"), 'restore scene without cache');
  await evaluate("localStorage.removeItem('zenbot.chat.scene')");
  await fs.writeFile(path.join(userData, 'geometry.json'), JSON.stringify(geometry, null, 2));
  window.show(); window.close();
  assert.equal(window.isDestroyed(), false); assert.equal(window.isVisible(), false);
  assert.equal(pet.isDestroyed(), false);
  console.log(JSON.stringify({ passed: true, apiGuide: true, baseReset: true, neutralAddress: true, scenePersisted: true, sceneRollback: true, foldedFrames: true, sceneSwitch: true, defaultUnconfigured: true, connectModelEntry: true, domesticPresetAutoFill: true, relayStationConfig: true, pixelTransition: true, buttonSound: true, reducedMotion, cspClean: true, apiKeyBounds, singleDisplay: true, size: [nativeSize.width, nativeSize.height], scalePersists: true, folderSearch: true, localImageDraft: true, draftIsolation: true, apiSettingsGate: true, simulatedStream: true, duplicatePrevented: true, failurePreservesInput: true, uncertainGatesSend: true, threadDateMilliseconds: true, drawerInert: true, hidingStopsMic: true, closeHides: true, screenshot, apiScreenshot, guideScreenshot, readingScreenshot, relayScreenshot, projectsScreenshot, messagesScreenshot, studioScreenshot, petScreenshot }));
}

run().then(() => app.quit()).catch((error) => { console.error(error); app.exit(1); });
