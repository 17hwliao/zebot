const { app, BrowserWindow, desktopCapturer, nativeImage, screen } = require('electron');
const assert = require('node:assert/strict');
const { mkdtempSync } = require('node:fs');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { pathToFileURL } = require('node:url');

const root = path.resolve(__dirname, '..');
const dir = mkdtempSync(path.join(os.tmpdir(), 'zenbot-parachute-'));
console.log('Probe directory:', dir);
app.setPath('userData', dir);
app.setPath('sessionData', dir);
app.setAppPath(root);
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

async function run() {
  // Never capture the desktop or send images to a real provider in this probe.
  let captures = 0, requests = 0, receivedImage = false;
  const mockCapture = async options => {
    captures++;
    assert.deepEqual(options, { types: ['screen'], thumbnailSize: { width:640, height:360 } });
    const thumbnail = nativeImage.createFromBitmap(Buffer.alloc(640 * 360 * 4, 190), { width:640, height:360 });
    return screen.getAllDisplays().map(display => ({ display_id: String(display.id), thumbnail }));
  };
  desktopCapturer.getSources = mockCapture;
  assert.equal(desktopCapturer.getSources, mockCapture);
  const baseUrl = 'http://127.0.0.1:31187/v1';
  const originalFetch = globalThis.fetch;
  const replies = new Map([
    ['跳一下并开心', { action:'jump', expression:'happy' }],
    ['害羞一下', { expression:'shy' }],
    ['去左边探头', { peek:'left' }], ['去右边探头', { peek:'right' }], ['回到桌面', { peek:'exit' }],
    ['跳支舞', { action:'dance' }],
    ['换绯红皮肤、把重力调到 0.5、高抛开猫耳伞', { skin:'crimson', gravity:.5, toss:{power:'high', canopy:'neko-wink'} }],
    ['换紫韵皮肤并微调重力', { skin:'qwen', gravity:.45 }],
    ...[.4,1.4,.9].map(scale => ['大小 ' + scale, {scale}]),
  ]);
  const chatRequests = [];
  globalThis.fetch = async (url, init) => {
    if (String(url) !== baseUrl + '/chat/completions') return originalFetch(url, init);
    const body = JSON.parse(init.body);
    if (typeof body.messages.at(-1).content === 'string') {
      const params = replies.get(body.messages.at(-1).content);
      if (params) {
        assert.match(body.messages[0].content, /^自定义人设[\s\S]*pet_control/);
        const name = params.action || params.expression ? 'pet_action' : 'pet_control';
        assert.ok(body.tools.some(t => t.function.name === name));
        return Response.json({ choices:[{ finish_reason:'tool_calls', message:{ content:null,
          tool_calls:[{ id:'call-' + crypto.randomUUID(), type:'function', function:{name,arguments:JSON.stringify(params)} }] } }] });
      }
      chatRequests.push(Boolean(body.tools));
      if (body.tools) {
        assert.ok(body.tools[0].function.parameters.properties.action.enum.includes('peek'));
        if (chatRequests.length > 1) return new Response('tools are not supported', { status:400 });
        return Response.json({ choices:[{ finish_reason:'tool_calls', message:{ content:'来啦！',
          tool_calls:[{ id:'probe-peek', type:'function', function:{ name:'pet_action', arguments:'{"action":"peek"}' } }] } }] });
      }
      assert.ok(!body.tool_choice && body.messages[0].content.includes('[[action:'));
      return Response.json({ choices:[{ message:{ content:'又来啦！[[action:peek,expression:happy]]' } }] });
    }
    requests++;
    receivedImage = body.messages.length === 1 && body.messages[0].content[1].image_url.url.startsWith('data:image/png;base64,');
    await pause(320);
    return Response.json({ choices: [{ message: { content: '“正在画降落伞！”' } }] });
  };
  // Keep random idle actions from replacing an explicit pose mid-capture.
  // Only this isolated Electron process postpones the idle timer.
  const { PetStateMachine } = await import(pathToFileURL(path.join(root, 'src/core/pet-state.js')).href);
  const idleDelay = PetStateMachine.prototype.idleDelay;
  PetStateMachine.prototype.idleDelay = () => Infinity;
  app.once('will-quit', () => { PetStateMachine.prototype.idleDelay = idleDelay; });
  // Exercise a temporary CLI override without touching the user's preferences.
  await fs.writeFile(path.join(dir, 'config.json'), JSON.stringify({character:{zenbotRenderer:'sprite'}}), {flag:'wx'});
  process.argv.push('--zenbot-rig');
  await import(pathToFileURL(path.join(root, 'src/main/main.js')).href);
  let win;
  const evalPet = code => win.webContents.executeJavaScript(code);
  const snapshot = () => evalPet('window.__petPhysics?.snapshot()');
  async function until(test, label, ms = 10000) {
    const start = performance.now();
    let state;
    do {
      win ??= BrowserWindow.getAllWindows().find(w => !w.webContents.getURL().includes('chat.html') && w.isVisible());
      if (win && !win.webContents.isLoading()) {
        state = await snapshot();
        if (state && test(state)) return state;
      }
      await pause(16);
    } while (performance.now() - start < ms);
    throw new Error('Timed out: ' + label + ' ' + JSON.stringify(state));
  }
  const initial = await until(s => s.stats?.draws > 5 && s.mode === 'idle', 'WebGL rig ready', 45000);
  assert.equal(initial.renderer, 'rig');
  assert.equal(initial.gravity, 1);
  assert.equal(await evalPet("performance.getEntriesByType('resource').some(e => e.name.endsWith('/zenbot/manifest.json'))"), false);
  assert.equal(initial.stats.parts, 19);
  assert.equal(initial.stats.motionEngine, 'zenbot-rig-motions');
  assert.ok(await evalPet("!!document.querySelector('#petG canvas')"));
  await evalPet(`window.__violations = [];
    document.addEventListener('securitypolicyviolation', e => window.__violations.push(e.violatedDirective));
    // Keep desktop mouse activity out of this isolated window's drag sequence.
    for (const type of ['mousedown', 'mousemove', 'mouseup']) {
      window.addEventListener(type, e => {
        if (!e.shiftKey) e.stopImmediatePropagation();
      }, { capture:true });
    }`);
  win.webContents.send('pet:update', { roam: false, state: 'idle', bubble: null });
  const { W, H, S } = initial.stage;
  const reducedMotion = await evalPet("matchMedia('(prefers-reduced-motion: reduce)').matches");
  if (process.argv.includes('--force-prefers-reduced-motion')) assert.ok(reducedMotion);
  // The transparent window follows the selected display, which may not be primary.
  const area = initial.areas.find(a => a.x <= initial.x && a.x + a.width > initial.x &&
    a.y <= initial.y && a.y + a.height > initial.y) ?? { x:0, y:0, width:W, height:H };
  const mid = Math.round(area.x + area.width / 2);
  const high = Math.round(area.y + area.height * .4);
  const left = area.x + 9, right = area.x + area.width - 9;
  const files = [];
  const meta = await evalPet('window.pet.parachuteMeta()');
  assert.ok(Number.isFinite(Date.parse(meta.firstMetAt)));
  assert.equal(meta.screenGlanceEnabled, false);
  assert.deepEqual(await evalPet('window.pet.glanceScreen()'), { ok:false, reason:'disabled' });
  assert.equal(captures, 0);
  assert.equal(initial.parachute.open, 0);
  assert.equal(initial.parachute.providers.length, 5);
  const ids = ['zenbot-smile', 'neko-wink', 'starry-sparkle', 'sakura-shy', 'bunny-cozy'];
  assert.deepEqual(initial.parachute.canopies, ids);

  async function selectCanopy(id) {
    assert.equal(await evalPet(`window.__petPhysics.setCanopy(${JSON.stringify(id)})`), true);
    // The frame pacer can skip multiple animation frames after a selection.
    // Wait for the SVG itself before measuring or capturing this illustration.
    const deadline = performance.now() + 1500;
    let rendered;
    do {
      rendered = await evalPet("document.querySelector('#parachuteG .chute-canopy').dataset.canopy");
      if (rendered === id) return;
      await pause(16);
    } while (performance.now() < deadline);
    assert.equal(rendered, id, 'canopy did not render before measurement');
  }

  async function checkCanopy() {
    const geometry = await evalPet(`(() => {
      const rect = selector => {
        const {x,y,width,height,right,bottom} = document.querySelector(selector).getBoundingClientRect();
        return {x,y,width,height,right,bottom};
      };
      const state = window.__petPhysics.snapshot();
      const chute = document.querySelector('#parachuteG');
      return { crown:rect('.chute-canopy'), face:rect('.chute-face'), sign:rect('.chute-sign'), label:rect('.chute-label'),
        badge:rect('.chute-badge'), bubble:document.querySelector('#bubble.show') ? rect('#bubble') : null,
        canopyId:chute.querySelector('.chute-canopy').dataset.canopy,
        hairLimit:state.hit[0].y - 130 * state.stage.S,
        spriteTop:state.renderer === 'sprite'
          ? rect('.zenbot-layer[opacity="1"] image').y : null,
        ropes:chute.querySelectorAll('.chute-lines path').length,
        gradients:chute.querySelectorAll('linearGradient, radialGradient').length,
        patterns:chute.querySelectorAll('pattern, image').length };
    })()`);
    const { crown, face, sign, label, badge, bubble, hairLimit } = geometry;
    if (geometry.spriteTop !== null) assert.ok(sign.bottom < geometry.spriteTop, JSON.stringify(geometry));
    assert.equal(geometry.ropes, 4);
    assert.equal(geometry.patterns, 0);
    assert.ok(geometry.gradients >= 2);
    assert.ok(face.height > 0 && face.bottom < sign.y && crown.bottom < sign.y &&
      sign.bottom < hairLimit, JSON.stringify(geometry));
    for (const box of [crown,sign]) {
      assert.ok(box.y >= area.y + 5 && box.x >= area.x && box.right + 4 <= area.x + area.width &&
        box.bottom <= area.y + area.height && box.width > 0, JSON.stringify(geometry));
      if (bubble) assert.ok(bubble.bottom <= box.y || bubble.right <= box.x || bubble.x >= box.right, JSON.stringify(geometry));
    }
    assert.ok(label.width && badge.width && label.x > badge.right && label.right < sign.right, JSON.stringify(geometry));
    return geometry;
  }
  async function capture(name, snap, verifyFrame = false) {
    // Include the skin-change confirmation beside the agent's parachute.
    const w = Math.min(W, Math.ceil((name.startsWith('agent-') ? 1120 : snap.parachute.open ? 740 : 530) * S));
    const h = Math.min(H, Math.ceil((snap.parachute.open ? 850 : 630) * S));
    const rect = {
      x: Math.max(0, Math.min(W - w, Math.round(snap.hit[0].x - w / 2))),
      y: Math.max(0, Math.min(H - h, Math.round(snap.hit[0].y - h * (snap.parachute.open ? .58 : .53)))),
      width: w, height: h,
    };
    // On Windows a transparent compositor surface can be empty during its first copy.
    // Request a fresh paint and only accept a populated frame in the same phase.
    let image, pixels, opaque;
    for (let attempt = 0; attempt < 6; attempt++) {
      win.webContents.invalidate();
      // SVG image href changes need a paint and a compositor swap. One RAF
      // can still copy the previous picture even when the filename is new.
      await evalPet(verifyFrame
        ? 'new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))'
        : 'new Promise(resolve => requestAnimationFrame(() => resolve(true)))');
      image = await win.webContents.capturePage(rect);
      pixels = image.toBitmap();
      opaque = 0;
      for (let i = 3; i < pixels.length; i += 4) if (pixels[i] > 80) opaque++;
      if (opaque > 800 && opaque < pixels.length / 4) break;
      const live = await snapshot();
      assert.equal(live.phase, snap.phase, name);
      rect.x = Math.max(0, Math.min(W - w, Math.round(live.hit[0].x - w / 2)));
      rect.y = Math.max(0, Math.min(H - h, Math.round(live.hit[0].y - h * (snap.parachute.open ? .58 : .53))));
    }
    const after = await snapshot();
    assert.equal(after.phase, snap.phase, name);
    if (verifyFrame && after.stats.file !== snap.stats.file) return false;
    assert.ok(!image.isEmpty() && opaque > 800 && opaque < pixels.length / 4,
      JSON.stringify({ name, rect, opaque, pixels: pixels.length / 4 }));
    const file = 'pet-' + name + '.png';
    await fs.writeFile(path.join(dir, file), image.toPNG());
    files.push(file);
    if (snap.phase === 'peek') {
      const { width, height } = image.getSize();
      let min = width, max = -1;
      // The crop shifts near the bottom of the work area. Measure below the
      // speech bubble relative to the head, not a fixed fraction of the crop.
      const firstRow = Math.max(0, Math.floor((snap.hit[0].y - snap.hit[0].r * 1.5 - rect.y) * height / rect.height));
      for (let row = firstRow; row < height; row++) {
        for (let col = 0; col < width; col++) {
          if (pixels[(row * width + col) * 4 + 3] > 80) {
            min = Math.min(min, col);
            max = Math.max(max, col);
          }
        }
      }
      const visible = (max - min + 1) * rect.width / width;
      assert.ok(visible > 45 * S && visible < 90 * S, 'peek width ' + visible);
      return visible;
    }
    return true;
  }
  function mouse(type, x, y) {
    win.webContents.sendInputEvent({ type, x: Math.round(x), y: Math.round(y), button:'left', clickCount:1,
      modifiers: ['shift'] });
  }
  async function grab(s) {
    const { x, y } = s.hit[0];
    mouse('mouseMove', x, y);
    await pause(50);
    mouse('mouseDown', x, y);
    return until(p => p.pressing, 'press visible head');
  }
  async function move(x, y, wait = 30) {
    mouse('mouseMove', x, y);
    await pause(wait);
  }
  await grab(initial);
  const held = await until(s => s.phase === 'held', 'hold pickup');
  assert.equal(held.face, 'surprised', JSON.stringify({ area, stage:initial.stage, initial:initial.hit, held }));
  await move(mid, high + 130, 150);
  const faces = new Set([held.face]);
  let maxSwing = 0;
  for (let i = 0; i < 30; i++) {
    await move(mid + Math.sin(i * .39) * 158, high + 130, 30);
    const s = await snapshot();
    assert.equal(s.phase, 'held');
    const angle = Math.abs(s.interaction.swingAngle);
    maxSwing = Math.max(maxSwing, angle);
    faces.add(s.face);
    if (!files.length && angle > (reducedMotion ? 4 : 18) && s.face === 'scared' && i > 6) await capture('held-swing', s);
  }
  assert.ok(maxSwing > (reducedMotion ? 2 : 8) && faces.size > 1 && files.length, JSON.stringify({ maxSwing, faces:[...faces] }));
  if (reducedMotion) assert.ok(maxSwing <= 9.5);
  await move(mid, high + 160, 180);
  for (let i = 1; i <= 5; i++) await move(mid + i * 6, high + 160 - i * 32, 25);
  mouse('mouseUp', mid + 30, high);
  const launch = await until(s => s.phase === 'air' && s.vy < 0, 'upward launch');
  assert.equal(launch.parachute.open, 0);
  const apex = await until(s => s.phase === 'air' && s.vy >= 0, 'apex');
  assert.ok(launch.y - apex.y > 60);
  const fallStart = performance.now();
  let maxFall = 0;
  const landing = await until(s => {
    if (s.phase === 'air') maxFall = Math.max(maxFall, s.vy);
    return s.phase === 'air' && s.interaction.fallBlend > .95 && s.vy >= 225;
  }, 'full descent');
  const firstTag = landing.parachute;
  assert.ok(firstTag.open > .5 && firstTag.text && firstTag.badge);
  assert.ok(ids.includes(firstTag.canopyId) && firstTag.canopyLabel);
  const geometry = await checkCanopy();
  await capture('slow-fall', landing);
  const landed = await until(s => {
    if (s.phase === 'air') maxFall = Math.max(maxFall, s.vy);
    return s.phase === 'landing';
  }, 'soft landing');
  const fallMs = Math.round(performance.now() - fallStart);
  assert.ok(maxFall <= 255 && maxFall >= 230 && fallMs > 1300);
  const idle = await until(s => s.phase === 'none', 'idle handoff');
  assert.equal(idle.parachute.open, 0);
  assert.ok(Math.abs(idle.y - landed.y) < 1);
  await capture('landed', idle);
  async function drop() {
    await grab(await snapshot());
    await move(mid, high + 120, 80);
    await move(mid, high, 150);
    mouse('mouseUp', mid, high);
    return until(s => s.phase === 'air' && s.parachute.open > .9, 'parachute opens on drop');
  }
  const second = await drop();
  assert.notEqual(second.parachute.canopyId, firstTag.canopyId);
  assert.notEqual(second.parachute.providerId, firstTag.providerId);
  assert.notEqual(second.parachute.text, firstTag.text);
  await checkCanopy();
  await capture('second-fall', second);
  const canopies = [];
  await until(s => s.parachute.open === 1, 'illustration at full size');
  assert.equal(await evalPet("window.__petPhysics.setCanopy('missing')"), false);
  for (const id of ids) {
    await selectCanopy(id);
    const snap = await snapshot();
    assert.equal(snap.parachute.canopyId, id);
    assert.equal(snap.parachute.providerId, second.parachute.providerId);
    const measured = await checkCanopy();
    assert.equal(measured.canopyId, id);
    const { face, sign, hairLimit, crown } = measured;
    assert.ok(crown.width > 150 * S && face.width > 90 * S, JSON.stringify(measured));
    canopies.push({ id, faceGap:sign.y - face.bottom, rimGap:sign.y - crown.bottom,
      hairClearance:hairLimit - sign.bottom });
    await capture('canopy-' + id.split('-')[0], snap);
  }
  await until(s => s.phase === 'none', 'second landing');
  assert.equal(captures, 0);

  const peeks = {}, beats = new Set(), expressions = new Set();
  for (const side of ['right', 'left']) {
    const edge = side === 'right' ? right : left;
    await grab(await snapshot());
    await move(mid, high);
    await until(s => s.phase === 'held', 'pull from desktop or edge');
    await move(edge, high, 100);
    mouse('mouseUp', edge, high);
    const s = await until(p => p.phase === 'peek' && p.interaction.peekSlide === 1, side + ' peek');
    assert.equal(s.interaction.peekSide, side);
    const head = s.hit[0];
    assert.ok(head.x - head.r >= area.x - .01 && head.x + head.r <= area.x + area.width + .01);
    assert.ok(head.y - head.r >= area.y && head.y + head.r <= area.y + area.height);
    const footX = s.xf.AX - Math.sin(s.xf.rot * Math.PI / 180) * 164 * S;
    assert.ok(side === 'right' ? footX > right + 9 : footX < left - 9);
    assert.equal(await evalPet("getComputedStyle(document.getElementById('shadow')).opacity"), '0');
    peeks[side] = { head, footX, rotation:s.xf.rot };
    await move(mid, high, 220);
    peeks[side].visibleWidth = await capture('peek-' + side, await snapshot());
    if (side === 'right') {
      await until(p => {
        beats.add(p.interaction.microBeatId);
        if (p.face === p.stats.expression) expressions.add(p.face);
        return beats.size >= 3 && expressions.size >= 3;
      }, 'natural micro-expression changes', 20000);
    }
    await move(head.x, head.y);
    await until(p => p.interaction.hover, 'hover response');
    await grab(s);
    mouse('mouseUp', head.x, head.y);
    await until(p => p.interaction.poked && p.face === 'wink', 'peek poke');
  }
  await grab(await snapshot());
  await move(mid, high);
  await until(s => s.phase === 'held', 'pull left head free');
  await move(mid, high, 130);
  mouse('mouseUp', mid, high);
  const falling = await until(s => s.phase === 'air', 'drop from edge');
  await grab(falling);
  await until(s => s.phase === 'held', 'mid-air catch', 200);
  mouse('mouseUp', mid, high);
  await until(s => s.phase === 'air', 'release catch');
  const { buildMenuModel } = await import(pathToFileURL(path.join(root, 'src/main/menu-model.js')).href);
  const menu = buildMenuModel({ onMotion: word => win.webContents.send('pet:motion', word) });
  const peekItem = menu.flatMap(item => item.submenu ?? []).find(item => item.id === 'peek');
  assert.equal(peekItem.label, '靠边探头');
  peekItem.click();
  await until(s => s.phase === 'peek' && s.interaction.peekSlide === 1, 'menu peek');
  peekItem.click();
  await until(s => s.phase === 'air', 'menu return');
  await until(s => s.phase === 'none', 'menu return landed');
  await evalPet('window.pet.openChat()');
  let chat;
  for (let i = 0; i < 300; i++) {
    chat = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/chat.html'));
    if (chat?.isVisible() && !chat.webContents.isLoading() &&
        await chat.webContents.executeJavaScript("document.querySelector('#screen-glance')?.disabled === false")) break;
    await pause(60);
  }
  assert.ok(chat?.isVisible());
  const inChat = code => chat.webContents.executeJavaScript(code);
  assert.equal(await inChat("document.querySelector('#screen-glance').checked"), false);
  await inChat("document.querySelector('#settings-toggle').click()");
  await pause(850);
  await inChat(`document.querySelector('#local-settings').open = true;
    document.querySelector('#screen-glance').scrollIntoView({block:'center'})`);
  const preferences = async enabled => {
    await inChat("document.querySelector('#screen-glance').click()");
    for (let i = 0; i < 100; i++) {
      if (await inChat("!document.querySelector('#screen-glance').disabled")) break;
      await pause(35);
    }
    assert.equal(await inChat("document.querySelector('#screen-glance').checked"), enabled);
    assert.equal(await inChat("(awaitMe => awaitMe.then(r => r.data.parachuteScreenGlance))(window.companion.bootstrap())"), enabled);
    const persisted = JSON.parse(await fs.readFile(path.join(dir, 'config.json'), 'utf8'));
    assert.equal(persisted.privacy.parachuteScreenGlance, enabled);
    assert.equal(persisted.companion.firstMetAt, meta.firstMetAt);
    assert.equal(await evalPet('window.pet.parachuteMeta().then(m => m.screenGlanceEnabled)'), enabled);
  };
  await preferences(true);
  assert.deepEqual(await evalPet('window.pet.glanceScreen()'), { ok:false, reason:'not-ready' });
  assert.equal(captures, 0);
  const settings = { preset:'custom', protocol:'openai', model:'test-vision', baseUrl, apiKey:'', systemPrompt:'自定义人设' };
  assert.ok(await inChat(`window.companion['api-settings'](${JSON.stringify(settings)}).then(r => r.ok)`));
  assert.deepEqual(await inChat('window.pet.glanceScreen()'), { ok:false, reason:'disabled' });
  assert.equal(captures, 0);
  await pause(100);
  await fs.writeFile(path.join(dir, 'pet-glance-settings.png'), (await chat.webContents.capturePage()).toPNG());
  files.push('pet-glance-settings.png');
  chat.hide();
  const pending = await drop();
  assert.notEqual(pending.parachute.providerId, 'screen-glance');
  assert.deepEqual(await evalPet('window.pet.glanceScreen()'), { ok:false, reason:'cooldown' });
  const observed = await until(s => s.phase === 'air' && s.parachute.providerId === 'screen-glance', 'synthetic screen observation');
  assert.equal(observed.parachute.text, '正在画降落伞');
  assert.equal(observed.parachute.badge, '正在看');
  assert.equal(observed.parachute.canopyId, pending.parachute.canopyId);
  await checkCanopy();
  await capture('glance', observed);
  assert.deepEqual(await evalPet('window.pet.glanceScreen()'), { ok:false, reason:'cooldown' });
  assert.ok(receivedImage && captures === 1 && requests === 1);
  await preferences(false);
  await until(s => s.phase === 'air' && s.parachute.text && s.parachute.providerId !== 'screen-glance', 'observation revoked');
  assert.deepEqual(await evalPet('window.pet.glanceScreen()'), { ok:false, reason:'disabled' });
  await until(s => s.phase === 'none' && !s.parachute.open, 'parachute closed');
  // Replay the same timestamped pointer segments through the real renderer.
  // Motion is still integrated and drawn by its normal animation loop.
  async function setGravity(value) {
    await inChat(`(() => {
      const input = document.getElementById('pet-gravity');
      input.value = ${value};
      input.dispatchEvent(new Event('input', { bubbles:true }));
    })()`);
    await until(s => s.gravity === value, 'gravity ' + value);
    const persisted = JSON.parse(await fs.readFile(path.join(dir, 'config.json'), 'utf8'));
    assert.equal(persisted.window.petGravity, value);
  }
  async function flick(gravity, speed) {
    await setGravity(gravity);
    const x = Math.round(area.x + area.width * .30);
    const y = Math.round(area.y + area.height * .58);
    const startY = y + 214 * S;
    await evalPet(`(() => {
      const head = window.__petPhysics.snapshot().hit[0];
      function point(type, clientX, clientY, t) {
        const event = new MouseEvent(type, { clientX, clientY, shiftKey:true, button:0 });
        Object.defineProperty(event, 'timeStamp', { value:t });
        window.dispatchEvent(event);
      }
      point('mousedown', head.x, head.y, 0);
      point('mousemove', ${x-speed/10}, ${y+speed/10}, 100);
      point('mousemove', ${x-speed/10}, ${y+speed/10}, 300);
      point('mousemove', ${x}, ${y}, 400);
      point('mouseup', ${x}, ${y}, 400);
    })()`);
    const start = performance.now();
    let top = startY;
    const landed = await until(s => {
      if (s.phase === 'air') top = Math.min(top, s.y);
      return s.phase === 'landing';
    }, 'measured flick');
    const duration = Math.round(performance.now() - start);
    await until(s => s.phase === 'none', 'settle');
    return { gravity, speed, height:Math.round(startY - top), distance:Math.round(landed.x - x), ms:duration };
  }
  const light = await flick(.5, 440);
  const standard = await flick(1, 440);
  const heavy = await flick(2, 440);
  const strong = await flick(1, 740);
  const flights = { light, standard, heavy, strong };
  assert.ok(light.height > standard.height && standard.height >= heavy.height * 2 && heavy.height > 0 &&
    light.ms > standard.ms && standard.ms > heavy.ms, JSON.stringify(flights));
  assert.ok(strong.height > standard.height && strong.distance > standard.distance * 1.3, JSON.stringify(flights));

  // Exercise the real companion IPC, provider, state machine and renderer. Only
  // the server response is mocked. Let the first turn use native tool calls.
  const thread = await inChat(`window.companion.create({cwd:${JSON.stringify(root)}, model:'test-vision'})`);
  assert.ok(thread.ok && thread.data.id, JSON.stringify(thread));
  const threadId = JSON.stringify(thread.data.id);
  await inChat(`window.companion.select({threadId:${threadId}})`);
  const actionChecks = [];
  for (const mode of ['tool','fallback']) {
    const sent = await inChat(`window.companion.send({threadId:${threadId}, text:'去边上探个头',
      attachmentIds:[], model:'test-vision', clientMessageId:crypto.randomUUID()})`);
    assert.ok(sent.ok, JSON.stringify(sent));
    const peek = await until(s => s.phase === 'peek' && s.interaction.peekSlide === 1 &&
      (mode !== 'fallback' || s.stats.expression === 'happy'), 'chat peek ' + mode);
    await capture('chat-' + mode, peek);
    actionChecks.push({ mode, phase:peek.phase, side:peek.interaction.peekSide, rig:peek.stats.expression });
    peekItem.click();
    await until(s => s.phase === 'none', 'return after chat action');
  }
  assert.deepEqual(chatRequests, [true,true,false]);
  // Send real composer submissions. The synthetic provider returns no prose.
  chat.show();
  await new Promise(resolve => {
    chat.webContents.once('did-finish-load', resolve);
    chat.webContents.reload();
  });
  async function waitChat(condition) {
    for (let i = 0; i < 200; i++) {
      if (await inChat(condition)) return;
      await pause(40);
    }
    throw new Error('Chat timeout ' + condition + ' ' + await inChat('document.body.innerText.slice(-400)'));
  }
  await waitChat("document.querySelector('#send').dataset.action === 'send'");
  async function ask(text) {
    await waitChat("!document.querySelector('#send').disabled");
    await inChat(`(() => {
      const draft = document.querySelector('#draft');
      draft.value = ${JSON.stringify(text)};
      draft.dispatchEvent(new Event('input',{ bubbles:true }));
      document.querySelector('#composer').requestSubmit();
    })()`);
    await waitChat("!document.querySelector('#send').disabled && !document.querySelector('#draft').value");
  }
  async function chatImage(name) {
    await pause(160);
    const file = 'chat-' + name + '.png';
    await fs.writeFile(path.join(dir, file), (await chat.webContents.capturePage()).toPNG());
    files.push(file);
  }
  const evidence = {};
  await ask('跳一下并开心');
  const crouch = await until(s => s.mode === 'crouch' && s.expression === 'happy' &&
    s.stats.expression === 'happy', 'happy takeoff');
  const jump = await until(s => s.mode === 'air' && s.y < crouch.y - 80, 'happy while airborne');
  assert.equal(jump.stats.expression, 'happy');
  assert.equal(jump.expression, 'happy');
  await capture('happy-jump', jump);
  evidence.jump = { takeoff:crouch.stats.expression, mode:jump.mode, rise:Math.round(crouch.y - jump.y),
    kit:jump.expression, rig:jump.stats.expression };
  await until(s => !['crouch','air','land'].includes(s.mode), 'kit landing');
  await ask('害羞一下');
  const shy = await until(s => s.expression === 'shy' && s.stats.expression === 'shy', 'shy only');
  await waitChat("[...document.querySelectorAll('.message.agent .content')].at(-1)?.textContent.includes('害羞')");
  const text = await inChat("[...document.querySelectorAll('.message.agent .content')].at(-1).textContent");
  assert.ok(!text.includes('[[') && text.trim());
  evidence.shy = { rig:shy.stats.expression, text };
  await capture('shy', shy);
  await chatImage('shy');
  for (const side of ['left','right','exit']) {
    await ask({left:'去左边探头',right:'去右边探头',exit:'回到桌面'}[side]);
    const state = await until(s => side === 'exit' ? s.phase === 'none' :
      s.phase === 'peek' && s.interaction.peekSide === side && s.interaction.peekSlide === 1, 'control ' + side);
    evidence[side] = state.interaction?.peekSide ?? state.phase;
    if (side !== 'exit') await capture('control-' + side, state);
    if (side === 'left') {
      const result = await evalPet("window.pet.selectCharacter({figure:'zenbot',skin:'claude'})");
      assert.ok(result.ok);
      const swapped = await until(s => s.skin === 'claude-default', 'hot swap while peeking');
      assert.equal(swapped.phase, 'peek');
      assert.equal(swapped.interaction.peekSide, side);
      evidence.peekSwap = swapped.skin;
    }
  }
  await ask('去左边探头');
  await until(s => s.phase === 'peek' && s.interaction.peekSlide === 1, 'peek before dance');
  await ask('跳支舞');
  const dance = await until(s => s.phase === 'none' && s.mode === 'dance', 'dance out of peek');
  await pause(450);
  await capture('dance', await snapshot());
  evidence.fromPeek = dance.mode;

  await ask('换绯红皮肤、把重力调到 0.5、高抛开猫耳伞');
  const launchByAgent = await until(s => s.phase === 'air' && s.vy < 0, 'agent launch');
  const canopy = await until(s => s.phase === 'air' && s.skin === 'crimson-default' && s.gravity === .5 &&
    s.parachute.open === 1 && s.y > area.y + 550 * S, 'crimson canopy');
  assert.equal(canopy.parachute.canopyId, 'neko-wink');
  await capture('agent-canopy', canopy);
  await waitChat("document.querySelector('#pet-gravity').value === '0.5'");
  const stored = JSON.parse(await fs.readFile(path.join(dir, 'config.json'), 'utf8'));
  assert.equal(stored.window.petGravity,.5);
  assert.equal(stored.character.skin,canopy.skin);
  assert.equal(stored.character.zenbotRenderer, 'sprite', 'skin selection persisted a CLI override');
  evidence.toss = { skin:canopy.skin, gravity:canopy.gravity, launchVy:launchByAgent.vy,
    canopy:canopy.parachute.canopyId, open:canopy.parachute.open,
    slider:await inChat("document.querySelector('#gravity-reading').value") };
  await chatImage('control');
  await ask('换紫韵皮肤并微调重力');
  const swapped = await until(s => s.skin === 'qwen-default' && s.gravity === .45, 'in-flight hot swap');
  assert.equal(swapped.phase, 'air');
  assert.equal(swapped.parachute.canopyId, 'neko-wink');
  assert.equal(swapped.parachute.open, 1);
  await waitChat("document.querySelector('#pet-gravity').value === '0.45'");
  const reading = await inChat("document.querySelector('#gravity-reading').value");
  assert.equal(reading, '0.45x · 轻盈');
  assert.equal(JSON.parse(await fs.readFile(path.join(dir, 'config.json'), 'utf8')).window.petGravity, .45);
  evidence.airSwap = { skin:swapped.skin, phase:swapped.phase, canopy:swapped.parachute.canopyId, reading };
  await capture('agent-swap', swapped);
  await until(s => s.phase === 'none', 'agent landing', 15000);
  evidence.sizes = [];
  for (const value of [.4, 1.4, .9]) {
    await ask('大小 ' + value);
    await until(s => Math.abs(s.scale - value) < .001, 'scale ' + value);
    await waitChat(`document.querySelector('#pet-scale').textContent === '${Math.round(value*100)}%'`);
    assert.equal(JSON.parse(await fs.readFile(path.join(dir, 'config.json'), 'utf8')).window.petScale,value);
    evidence.sizes.push(value);
  }
  assert.ok(await inChat("document.querySelector('#error').hidden"));
  assert.ok(await inChat("[...document.querySelectorAll('.message.agent .content')].every(el => el.textContent.trim())"));
  const end = await snapshot();
  assert.ok(end.stats.draws > initial.stats.draws && !end.stats.failedTextures && !end.stats.contextLosses);
  const parity = {};
  const motion = word => win.webContents.send('pet:motion', word);
  const frameEvidence = {};
  function checkBones(stats) {
    assert.equal(stats.seatedArticulated, true);
    assert.equal(stats.sitAlpha, 0);
    assert.equal(stats.armAlpha, 1);
    assert.equal(stats.faceAlpha, 1);
    assert.ok(Math.abs(stats.bodyY - 36) < 1 && stats.legY === -36);
  }
  const articulated = {
    wave: s => s.armR < -90, nod: s => s.headA > 4,
    shake: s => Math.abs(s.headX) > 6, bow: s => s.headA > 6,
    flap: s => s.armR < -75, shiver: s => s.armR > 55 && Math.abs(s.headX) > .5,
  };
  async function comparePoses(engine) {
    motion('stand');
    // The previous chat acknowledgement can still be nodding after stand.
    await until(s => s.mode === 'idle' && !s.gesture && !s.stats.turning && !s.stats.motion,
      engine + ' idle before turn');
    const poses = parity[engine] = {};
    for (const seated of [false, true]) {
      const prefix = seated ? 'sit-' : '';
      if (seated) {
        motion('sit');
        await until(s => s.mode === 'sit' && s.stats.seated, engine + ' sit');
        await pause(550);
      }
      for (const word of seated ? [...Object.keys(articulated), 'turn', 'spin'] : ['turn','spin']) {
        const label = prefix + word;
        if (seated && articulated[word] && engine === 'sprite') {
          await sampleFrames(label, ['shake','flap'].includes(word) ? 4 : 2);
          poses[label] = { seated, image:label };
          continue;
        }
        motion(word);
        const frame = await until(s => {
          if (s.stats.seated !== seated || s.renderer !== engine) return false;
          if (word === 'turn') return s.stats.turning && s.stats.sx < .94 &&
            s.stats.motion === (seated ? 'sit' : 'turn');
          if (s.gesture !== word) return false;
          if (word === 'spin') return s.stats.sx < -.62;
          return s.stats.seatedArticulated && articulated[word](s.stats);
        }, engine + ' ' + label);
        if (seated) assert.equal(frame.mode, 'sit');
        if (engine === 'sprite') assert.equal(frame.stats.activeId, seated ? 'sit' : word);
        if (engine === 'rig' && seated) {
          if (articulated[word]) checkBones(frame.stats);
          else assert.equal(frame.stats.sitAlpha, 1);
        }
        if (engine === 'rig' && word === 'spin') {
          assert.equal(frame.stats.turnZ, 52);
          assert.ok(frame.stats.shade > 0);
        }
        poses[label] = { sx:frame.stats.sx, seated, image:frame.stats.activeId ?? frame.stats.motion };
        if (engine === 'rig' && seated && articulated[word]) {
          const { armR, headX, headA, bodyY, seatedArticulated, sitAlpha } = frame.stats;
          Object.assign(poses[label], { armR, headX, headA, bodyY, seatedArticulated, sitAlpha });
        }
        await capture(engine + '-' + label, frame);
        await until(s => !s.gesture && !s.stats.turning && s.stats.sx > .97, label + ' settle');
      }
      if (seated) {
        for (const face of ['happy','shy']) {
          win.webContents.send('pet:update', { explicitExpression:face, expressionHoldMs:1200, roam:false });
          const match = s => s.mode === 'sit' && s.stats.expression === face &&
            (engine === 'sprite' ? s.stats.activeId === 'sit' && s.stats.seatedOverlay &&
              s.stats.seatedExpression === face : s.stats.seatedArticulated);
          await until(match, engine + ' seated ' + face);
          await pause(200);
          const frame = await snapshot();
          assert.ok(match(frame));
          if (engine === 'rig') checkBones(frame.stats);
          if (engine === 'sprite') {
            // Verify the eyes overlap the original sitting eyes in SVG space.
            const error = await evalPet(`(() => {
              const overlay = document.querySelector('#petG .zenbot-face-overlay');
              const layer = [...overlay.parentNode.querySelectorAll('svg')].find(svg =>
                svg.querySelector('image')?.getAttribute('href')?.endsWith('/motions/sit.png'));
              const matrix = layer.getScreenCTM().inverse().multiply(overlay.getScreenCTM());
              return [[538,493,582,550],[734,494,792,550]].map(([x,y,u,v]) => {
                const p = new DOMPoint(x,y).matrixTransform(matrix);
                return Math.hypot(p.x-u,p.y-v);
              });
            })()`);
            assert.ok(error.every(distance => distance < 8), JSON.stringify(error));
          }
          poses['sit-' + face] = { seated, expression:face, overlay:frame.stats.seatedOverlay,
            seatedArticulated:frame.stats.seatedArticulated };
          await capture(engine + '-sit-' + face, frame);
        }
        win.webContents.send('pet:update', { explicitExpression:'neutral', expressionHoldMs:350 });
        await until(s => s.mode === 'sit' && (engine === 'sprite' ? !s.stats.seatedOverlay :
          s.stats.sitAlpha === 1), engine + ' sitting restored');
      }
    }
    motion('stand');
    await until(s => s.mode === 'idle' && !s.stats.seated, engine + ' stand');
  }

  await comparePoses('rig');
  // Break only the Sprite manifest request. A palette change must reuse the
  // recovered canvas, while an explicit retry must still be allowed.
  await evalPet(`(() => {
    window.__beforeFallback = document.querySelector('#petG canvas');
    window.__manifestAttempts = 0;
    window.__originalFetch = window.fetch;
    window.fetch = (url, options) => {
      if (String(url).endsWith('/zenbot/manifest.json')) {
        window.__manifestAttempts++;
        return Promise.resolve(new Response(null, {status:404}));
      }
      return window.__originalFetch(url, options);
    };
  })()`);
  const select = patch => evalPet('window.pet.selectCharacter(' + JSON.stringify({figure:'zenbot', ...patch}) + ')');
  const alternate = end.skin === 'aurora-default' ? 'crimson' : 'aurora';
  try {
    assert.ok((await select({zenbotRenderer:'sprite', skin:alternate})).ok);
    await until(s => s.renderer === 'rig' && s.skin === alternate + '-default' && s.stats.draws > 3, 'Sprite fallback');
    assert.ok(await evalPet("!!(window.__recovered = document.querySelector('#petG canvas')) && window.__recovered !== window.__beforeFallback"));
    assert.ok((await select({skin:end.skin})).ok);
    await until(s => s.skin === end.skin && s.renderer === 'rig', 'palette after fallback');
    assert.equal(await evalPet('window.__manifestAttempts'), 1);
    assert.ok(await evalPet("window.__recovered === document.querySelector('#petG canvas')"));
    evidence.fallbackHotSwap = true;
  } finally {
    await evalPet('window.fetch = window.__originalFetch; delete window.__originalFetch; delete window.__recovered; delete window.__beforeFallback');
  }
  replies.set('使用精灵', { renderer:'sprite' });
  replies.set('使用骨骼', { renderer:'rig' });
  await ask('使用精灵');
  const sprite = await until(s => s.renderer === 'sprite' && s.stats.cachedImages >= 78 &&
    s.stats.decodedImages === s.stats.cachedImages && !s.stats.pendingIdle, 'sprite warmup', 20000);
  assert.equal(sprite.skin, end.skin);
  assert.ok(sprite.stats.cachedImages <= 128);
  assert.equal(await evalPet("document.querySelectorAll('#petG canvas').length"), 0);
  const savedEngine = async () => JSON.parse(await fs.readFile(path.join(dir, 'config.json'), 'utf8')).character.zenbotRenderer;
  assert.equal(await savedEngine(), 'sprite');
  await comparePoses('sprite');


  async function sampleFrames(id, total = 4) {
    const seen = new Set(), captured = new Set();
    // Accept only the frame that was still visible after the compositor copy.
    // A fast step may require another cycle on a slower display.
    const seated = id.startsWith('sit-');
    const allFrames = seated || id === 'walk' || id === 'shake';
    for (let attempt = 0; attempt < (allFrames ? 4 : 2); attempt++) {
      motion(id.replace(/^sit-/, ''));
      let snap = await until(s => s.stats.activeId === id && s.stats.motion === id, id + ' animation');
      const deadline = performance.now() + 2500;
      let previousIndex;
      while (snap.stats.activeId === id && performance.now() < deadline) {
        const { frameIndex, file, activeFrames, transitionMode } = snap.stats;
        if (seated) assert.ok(snap.mode === 'sit' && snap.stats.seated && !snap.stats.seatedOverlay);
        assert.ok(file.endsWith('/motions/' + id + '-' + frameIndex + '.png'), file);
        assert.equal(activeFrames, 1);
        if (previousIndex !== undefined && previousIndex !== frameIndex) assert.equal(transitionMode, 'direct');
        previousIndex = frameIndex;
        seen.add(frameIndex);
        if (!captured.has(frameIndex) && await capture('sprite-' + id + '-' + frameIndex, snap, true)) {
          captured.add(frameIndex);
        }
        if (captured.size === total) break;
        await pause(8);
        snap = await snapshot();
      }
      if (seated) {
        await until(s => !s.gesture && s.stats.activeId === 'sit' && s.mode === 'sit', id + ' finish');
      } else if (id === 'turn' || id === 'flap' || id === 'shake') {
        await until(s => !s.gesture && !s.stats.turning && s.mode === 'idle', id + ' finish');
      } else {
        motion('stand');
        await until(s => s.mode === 'idle' && !s.stats.turning, id + ' stop');
      }
      if (seen.size === total && captured.size >= (allFrames ? total : 2)) break;
    }
    frameEvidence[id] = { indices:[...seen].sort(), screenshots:[...captured].sort() };
    if (allFrames) assert.equal(captured.size, total, JSON.stringify(frameEvidence));
    else assert.ok(seen.size >= (id === 'dance' ? 4 : 3) && captured.size >= 2, JSON.stringify(frameEvidence));
  }
  for (const id of ['turn', 'walk', 'shake', 'run', 'dance', 'flap']) await sampleFrames(id, id === 'dance' ? 6 : 4);
  const skins = [];
  async function switchSkin(id) {
    const result = await evalPet("window.pet.selectCharacter({figure:'zenbot',skin:'" + id + "'})");
    assert.ok(result.ok);
    return until(s => s.renderer === 'sprite' && s.skin === id + '-default', id);
  }
  for (const id of ['aurora','crimson','claude','qwen','minimax','harness','chatgpt']) {
    const skin = await switchSkin(id);
    assert.equal(skin.stats.filtered, id !== 'aurora');
    await pause(200);
    await capture('sprite-' + id, await snapshot());
    skins.push(id);
  }
  await switchSkin('aurora');
  win.webContents.send('pet:update', { expression:'neutral', speaking:true });
  const speaking = await until(s => s.stats.activeId === 'neutral' &&
    (reducedMotion ? s.stats.talk === 0 : s.stats.talk > .5), 'sprite speech overlay');
  await capture('sprite-talk', speaking);
  win.webContents.send('pet:update', { speaking:false });
  if (!reducedMotion) {
    const blink = await until(s => s.stats.blink > .45 && s.stats.activeKind === 'expression', 'sprite blink');
    await capture('sprite-blink', blink);
  }
  await ask('跳一下并开心');
  const rising = await until(s => s.mode === 'air' && s.stats.expression === 'happy' && s.stats.activeId === 'jump', 'sprite jump+happy');
  await capture('sprite-jump', rising);
  await until(s => !['crouch','air','land'].includes(s.mode), 'sprite jump settled');
  await ask('害羞一下');
  await until(s => s.stats.activeId === 'shy' && s.stats.activeFrames === 1 && s.stats.expression === 'shy', 'sprite shy');
  await pause(200);
  await capture('sprite-shy', await snapshot());
  await ask('跳支舞');
  await until(s => s.mode === 'dance' && s.stats.activeId === 'dance', 'sprite dance');
  await pause(300);
  await capture('sprite-dance', await snapshot());
  await ask('去左边探头');
  await until(s => s.phase === 'peek' && s.interaction.peekSlide === 1, 'sprite peek');
  const spriteFaces = new Set();
  await until(s => {
    if (s.face === s.stats.activeId && s.stats.expression === s.face) spriteFaces.add(s.face);
    return spriteFaces.size >= 3;
  }, 'sprite micro-expressions', 20000);
  await capture('sprite-peek', await snapshot());
  assert.equal((await switchSkin('crimson')).phase, 'peek');
  await ask('回到桌面');
  await until(s => s.phase === 'none', 'sprite exit peek');
  await grab(await snapshot());
  await move(mid, high + 130, 150);
  let shaking;
  for (let i = 0; i < 40; i++) {
    await move(mid + Math.sin(i * .42) * 180, high + 130);
    shaking = await snapshot();
    if (shaking.stats.activeId === 'shiver') break;
  }
  assert.equal(shaking.phase, 'held');
  assert.equal(shaking.stats.activeId, 'shiver');
  await capture('sprite-shiver', shaking);
  await move(mid, high, 240);
  mouse('mouseUp', mid, high);
  await until(s => s.phase === 'none', 'sprite release', 15000);
  replies.set('精灵高抛', { gravity:.5, toss:{ power:'high', canopy:'neko-wink' } });
  await ask('精灵高抛');
  await until(s => s.phase === 'air' && s.vy < 0 && s.stats.activeId === 'jump', 'sprite ascent');
  await until(s => s.parachute.open === 1 && s.stats.activeId === 'flap', 'sprite canopy');
  const spriteClearance = {};
  for (const id of ids) {
    await selectCanopy(id);
    const snap = await snapshot();
    assert.equal(snap.parachute.canopyId, id);
    assert.equal(snap.stats.activeId, 'flap');
    const measured = await checkCanopy();
    assert.equal(measured.canopyId, id);
    assert.ok(Number.isFinite(measured.spriteTop));
    spriteClearance[id] = measured.spriteTop - measured.sign.bottom;
    await capture('sprite-' + id, snap);
  }
  const fallingFrames = new Set();
  await until(s => {
    if (s.phase === 'air' && s.stats.activeId === 'flap') fallingFrames.add(s.stats.frameIndex);
    return fallingFrames.size === 4;
  }, 'all four parachute strokes');
  frameEvidence.parachute = [...fallingFrames].sort();
  await until(s => s.phase === 'landing' && s.stats.activeId === 'stand', 'sprite land', 15000);
  await until(s => s.phase === 'none', 'sprite settled');
  await ask('使用骨骼');
  const restored = await until(s => s.renderer === 'rig' && s.stats.draws > 5, 'remount Rig');
  assert.equal(restored.skin, 'crimson-default');
  assert.equal(await savedEngine(), 'rig');
  assert.equal(await evalPet("document.querySelectorAll('#petG canvas').length"), 1);
  evidence.sprite = { skins, frameEvidence, decoded:sprite.stats.decodedImages, cached:sprite.stats.cachedImages, faces:[...spriteFaces], actions:['jump+happy','shy','dance'],
    held:shaking.stats.activeId, canopies:ids, spriteClearance, restored:restored.renderer };
  assert.deepEqual(await evalPet('window.__violations'), []);
  console.log(JSON.stringify({ passed:true, reducedMotion, area, renderer:end.renderer, parts:end.stats.parts, maxSwing,
    evidence, flights, actionChecks, chatRequests, dualEngine:true, parity,
    parachute:firstTag, nextTag:second.parachute, fieldRefresh:true, geometry, screenGlance:observed.parachute,
    canopyRefresh:true, canopies, gridFree:true,
    simulatedGlance:true, captures, requests, preferencePersisted:true, cooldown:true,
    faces:[...faces], launchVy:launch.vy, apexY:apex.y, maxFall, fallMs, landedY:landed.y,
    peeks, beats:[...beats], expressions:[...expressions], hover:true, poke:true, catch:true,
    menu:true, cspClean:true, files }));
}

run().then(() => app.quit()).catch(error => { console.error(error); app.exit(1); });
