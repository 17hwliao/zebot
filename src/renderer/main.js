import { createPet } from './kit/body.js';
import { createTerminalBot } from './figures/terminal-bot.js';
import { mountMotionControls, performMotion } from './motion-demo.js';
import { FramePacer, nextHitState, shouldSendAnchor } from './frame-timing.js';
import { floorForStagePoint } from './display-ground.js';
import { createPetPhysics } from './pet-physics.js';
import { createDefaultParachuteRegistry, sanitizeGlanceText } from './parachute-tags.js';
import { createParachuteView } from './parachute-view.js';
import { createParachuteCanopyRegistry } from './parachute-canopies.js';

const petG = document.getElementById('petG');
const shadowEl = document.getElementById('shadow');
const fxG = document.getElementById('fxG');
const bubbleEl = document.getElementById('bubble');
const voiceEl = document.getElementById('voice');

const params = new URLSearchParams(location.search);
const preview = params.has('preview');
const acceptance = params.get('acceptance') === '1';
if (preview) document.body.classList.add('preview');

const TERMINAL_LABEL = '终端机器人';
const TERMINAL_ACCENT = '#6ee7b7';
const ZENBOT_LABEL = 'zenbot';
const ZENBOT_ACCENT = '#63d8ff';
const FIGURE_NAMES = new Set(['zenbot', 'terminal-bot']);
const initialFigure = FIGURE_NAMES.has(params.get('figure')) ? params.get('figure') : 'zenbot';
const requestedBase = params.get('characterBase');
const XINGYIN_BASE = withTrailingSlash(
  requestedBase && !/\/zenbot\/?$/i.test(requestedBase) ? requestedBase : '/characters/xingyin/',
);
const ZENBOT_BASE = '/characters/zenbot/';
const CALIBRATE = params.get('calibrate') === '1' || params.get('calibrate') === 'true';
const previewWordParam = params.get('previewWord') ?? '';
const PREVIEW_WORD = /^[a-z][a-z0-9-]*$/i.test(previewWordParam) ? previewWordParam : null;
const PREVIEW_WORD_AT = Math.max(250, Number(params.get('previewWordAt')) || 1200);

function baseForFigure(figure) {
  return figure === 'zenbot' ? ZENBOT_BASE : XINGYIN_BASE;
}

const stage = {
  W: window.innerWidth,
  H: window.innerHeight,
  floorY: window.innerHeight - 16,
  S: 1.18 * (Number(params.get('petScale')) || 0.7),
};
let displayAreas = [];
const physics = createPetPhysics({ gravityScale: Number(params.get('petGravity') ?? 1) });
window.pet?.onGravity?.(value => physics.setGravity(value));
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
let physicalFrame = null;
const parachuteTags = createDefaultParachuteRegistry();
const canopyRegistry = createParachuteCanopyRegistry();
let chuteCanopy = null, requestedCanopy = null;
const parachuteView = createParachuteView(document.getElementById('parachuteG'));
let parachuteMeta = {};
let chuteTag = null;
let flight = 0;
let metaVersion = 0;

function updateParachuteMeta(meta) {
  if (!meta) return;
  metaVersion++;
  parachuteMeta = meta;
  if (chuteTag?.providerId === 'screen-glance') chuteTag = parachuteTags.pick(meta);
}

const unsubscribeMeta = window.pet?.onParachuteMeta?.(updateParachuteMeta);
window.pet?.parachuteMeta?.().then(meta => {
  if (!metaVersion) updateParachuteMeta(meta);
}).catch(() => {});
window.addEventListener('pagehide', () => {
  flight++;
  characterVersion++;
  disposeStaleFigure(zenbotFigure);
  unsubscribeMeta?.();
}, { once: true });

async function refreshGlance(ticket, version) {
  try {
    const result = await window.pet.glanceScreen();
    if (ticket !== flight || version !== metaVersion || physics.phase !== 'air' || !result?.ok) return;
    const text = sanitizeGlanceText(result.text);
    if (text) chuteTag = parachuteTags.pick({
      ...parachuteMeta, screenGlanceText: text, screenGlanceAt: Date.now(), preferredId: 'screen-glance',
    });
  } catch { /* Keep the local field on model or IPC failure. */ }
}

function renderParachute() {
  if (physicalFrame?.phase === 'air' && physicalFrame.interaction.fallBlend > .12) {
    if (!chuteTag) {
      flight++;
      chuteTag = parachuteTags.pick(parachuteMeta);
      chuteCanopy = canopyRegistry.pick(requestedCanopy);
      requestedCanopy = null;
      if (parachuteMeta.screenGlanceEnabled && parachuteMeta.apiReady) void refreshGlance(flight, metaVersion);
    }
  } else if (physicalFrame?.phase !== 'landing' && chuteTag) {
    flight++;
    chuteTag = null;
    chuteCanopy = null;
  }
  if (physics.phase !== 'air') requestedCanopy = null;
  const top = parachuteView.render(physicalFrame, chuteTag, chuteCanopy, stage.S, reducedMotion.matches);
  if (top) physicalFrame.bubble = top;
}

function floorAt(stageX, stageY) {
  return floorForStagePoint(displayAreas, stageX, stageY, stage.H - 16);
}

let update = {
  state: 'idle',
  expression: 'neutral',
  motion: null,
  bubble: null,
  speaking: false,
  roam: true,
  status: null,
};
let latestUpdate = { ...update };
const mountUpdates = [];
let bubbleId = 0;
let bubbleHideTimer = null;
let transientBubbleTimer = null;
let previewWordTimer = null;
let previewWordAttempts = 0;

let character = {
  figure: initialFigure,
  zenbotRenderer: params.get('zenbotRenderer') ?? 'rig',
  skin: params.get('skin') || 'muse',
  label: initialFigure === 'terminal-bot'
    ? TERMINAL_LABEL
    : initialFigure === 'zenbot'
      ? ZENBOT_LABEL
      : '星音',
  accent: initialFigure === 'zenbot' ? ZENBOT_ACCENT : TERMINAL_ACCENT,
};
let calibration = parseCalibration(params.get('calibration'));
let mountedFigure = 'terminal-bot';
let xingyinFigure = null;
let xingyinModule = null;
let zenbotFigure = null;
let activeZenbotRenderer = null;
let unavailableRenderer = null;
let motionControls = null;
let requestedMotion = null;
let desiredExpression = null;
const explicitMotions = [];
const controls = [];

function heldExpression() {
  return desiredExpression?.until > performance.now() ? desiredExpression.name : null;
}

function holdExpression(name, holdMs = 2600) {
  desiredExpression = { name, until: performance.now() + holdMs };
  body.setExpr(name, holdMs / 1000);
}
let zenbotRigModule = null;
let body = null;
let frameStarted = false;
let pendingCharacter = null;
let figureReady = false;
let characterVersion = 0;
let calibrationSaveTimer = null;
let calibrationSaveChain = Promise.resolve();
let panelOpen = false;
let lastAnchorAt = null;
let lastAnchor = null;
let anchorDirty = true;
let lastWheelAt = 0;

function requestAnchor() {
  anchorDirty = true;
  lastAnchorAt = null;
}

function withTrailingSlash(value) {
  return value.endsWith('/') ? value : `${value}/`;
}

function finite(value, fallback) {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function parseCalibration(raw) {
  let value = null;
  try {
    value = typeof raw === 'string' ? JSON.parse(raw) : raw;
  } catch {
    value = null;
  }
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const scale = finite(source.scale, 1);
  return {
    x: finite(source.x, 0),
    y: finite(source.y, 0),
    scale: scale > 0 ? scale : 1,
  };
}

function hitTest(layout, point) {
  if (physicalFrame?.phase === 'peek') {
    const { x, y, width, height } = physicalFrame.area;
    if (point.x < x || point.x >= x + width || point.y < y || point.y >= y + height) return false;
  }
  const hits = layout?.hit ?? [];
  for (const hit of hits) {
    const x = Array.isArray(hit) ? hit[0] : hit?.x;
    const y = Array.isArray(hit) ? hit[1] : hit?.y;
    const r = Array.isArray(hit) ? hit[2] : hit?.r;
    if (![x, y, r].every(Number.isFinite)) continue;
    if ((point.x - x) ** 2 + (point.y - y) ** 2 <= (r + 8) ** 2) return true;
  }
  return false;
}

function toStage(event) {
  // Use the input timestamp so a slow render frame cannot amplify a flick.
  return { x: event.clientX, y: event.clientY, t: event.timeStamp };
}

function showBubble(bubble) {
  if (transientBubbleTimer) {
    clearTimeout(transientBubbleTimer);
    transientBubbleTimer = null;
  }
  bubbleEl.textContent = bubble.text;
  bubbleEl.dataset.tone = bubble.tone ?? 'info';
  bubbleEl.classList.add('show');
  if (bubbleHideTimer) clearTimeout(bubbleHideTimer);
  if (bubble.holdMs > 0) {
    bubbleHideTimer = setTimeout(hideBubble, bubble.holdMs + 250);
  }
}

function hideBubble() {
  bubbleEl.classList.remove('show');
  bubbleEl.textContent = '';
}

function showTransientBubble(text, tone = 'info', duration = 1200) {
  if (transientBubbleTimer) clearTimeout(transientBubbleTimer);
  if (bubbleHideTimer) {
    clearTimeout(bubbleHideTimer);
    bubbleHideTimer = null;
  }
  bubbleEl.textContent = text;
  bubbleEl.dataset.tone = tone;
  bubbleEl.classList.add('show');
  transientBubbleTimer = setTimeout(() => {
    transientBubbleTimer = null;
    if (update.bubble) showBubble(update.bubble);
    else hideBubble();
  }, duration);
}

function schedulePreviewWord(delay = null) {
  if (!PREVIEW_WORD || !body || previewWordTimer || previewWordAttempts >= 6) return;
  const waitMs = delay == null
    ? Math.max(0, PREVIEW_WORD_AT - performance.now())
    : Math.max(0, delay);
  previewWordTimer = setTimeout(() => {
    previewWordTimer = null;
    if (!body) return;
    previewWordAttempts += 1;
    body.setRoam('off');
    if (!body.doWord(PREVIEW_WORD)) {
      if (previewWordAttempts < 6) schedulePreviewWord(400);
      else console.warn(`[codex-pet] preview word was not accepted: ${PREVIEW_WORD}`);
      return;
    }
    if (preview) showTransientBubble(`动作预览：${PREVIEW_WORD}`, 'info', 2400);
  }, waitMs);
}

function applyUpdate(next) {
  if (!body || !figureReady) return;
  update = { ...update, ...next };
  if (next.explicitExpression) {
    holdExpression(next.explicitExpression, next.expressionHoldMs);
    if (!next.motion && physics.phase === 'peek') physics.exitPeek(physicsContext());
  } else if (next.expression && !heldExpression()) {
    body.setExpr(next.expression);
  }
  body.setListening(update.state === 'listening');
  body.setThinking(update.state === 'thinking');
  body.setStatus(update.status ?? null);
  body.setRoam(update.roam && !panelOpen ? 'free' : 'off');
  // Ambient idle actions and touch echoes (drop → stand, poke → hop) must not
  // interrupt a carried or hidden pet. Explicit menu actions use onMotion.
  if (next.explicitMotion && next.motion) {
    requestedMotion = null;
    explicitMotions.push({ word: next.motion, expression: next.explicitExpression, holdMs: next.expressionHoldMs });
  } else if (next.motion && !physics.active && !physics.pressing && !explicitMotions.length) {
    requestedMotion = next.motion;
  }
  voiceEl.classList.toggle('show', update.state === 'listening');

  if (next.bubble && next.bubble.id !== bubbleId) {
    bubbleId = next.bubble.id;
    showBubble(next.bubble);
  } else if (!next.bubble && bubbleId && !transientBubbleTimer) {
    bubbleId = 0;
    hideBubble();
  }
}

function receiveUpdate(next) {
  if (!next || typeof next !== 'object') return;
  latestUpdate = { ...latestUpdate, ...next };
  if (figureReady) applyUpdate(next);
  else if (body) mountUpdates.push(next);
}

function finishMount() {
  figureReady = true;
  for (const next of mountUpdates.splice(0)) applyUpdate(next);
}

function positionBubble(layout = null) {
  if (
    !body
    || !bubbleEl.classList.contains('show')
    || !bubbleEl.textContent.trim()
  ) return;
  const currentLayout = layout ?? body.layout();
  const anchor = currentLayout?.bubble ?? { x: stage.W / 2, y: stage.H - 220 };
  const half = bubbleEl.offsetWidth / 2;
  const area = physicalFrame?.area ?? { x: 0, y: 0, width: stage.W, height: stage.H };
  const minY = area.y + bubbleEl.offsetHeight + 36;
  let x = Math.max(area.x + half + 8, Math.min(area.x + area.width - half - 8, anchor.x));
  let y = Math.max(minY, anchor.y - 8);
  if (physicalFrame && anchor.y < minY) {
    // At the ceiling there is no space above the head. Use the inward side.
    const { box } = currentLayout;
    x = anchor.x < area.x + area.width / 2 ? box.x + box.w + half + 8 : box.x - half - 8;
    x = Math.max(area.x + half + 8, Math.min(area.x + area.width - half - 8, x));
    y = Math.max(minY, box.y + box.h / 2);
  }
  bubbleEl.style.left = `${x}px`;
  bubbleEl.style.top = `${y}px`;
}

function applyTheme(accent, eye = null) {
  const color = typeof accent === 'string' && accent ? accent : TERMINAL_ACCENT;
  document.documentElement.style.setProperty('--accent', color);
  document.documentElement.style.setProperty(
    '--skin-eye',
    typeof eye === 'string' && eye ? eye : color,
  );
}

function applyFigureTheme(figure) {
  const meta = figure?.skinMeta && typeof figure.skinMeta === 'object' ? figure.skinMeta : {};
  applyTheme(
    figure?.accent ?? meta.accent ?? character.accent,
    meta.eye ?? meta.eyeColor ?? figure?.accent ?? character.accent,
  );
}

function disposeStaleFigure(figure) {
  try {
    figure?.dispose?.();
  } catch (error) {
    console.error('[codex-pet] figure cleanup failed', error);
  }
}

async function loadXingyinFactory() {
  if (xingyinModule) return xingyinModule;
  const module = await import('./figures/xingyin.js');
  if (typeof module.createXingyinFigure !== 'function') {
    throw new Error('xingyin figure module has no createXingyinFigure export');
  }
  xingyinModule = module.createXingyinFigure;
  return xingyinModule;
}

async function createXingyinFor(next) {
  const createXingyinFigure = await loadXingyinFactory();
  const figure = await createXingyinFigure({
    baseUrl: baseForFigure('xingyin'),
    skin: next.skin,
    calibration: { ...calibration },
    calibrate: CALIBRATE,
    onError(error) {
      console.error('[codex-pet] xingyin asset error', error);
    },
  });
  if (!figure || typeof figure.draw !== 'function') {
    throw new Error('createXingyinFigure returned an invalid figure');
  }
  return figure;
}

async function loadZenbotRigFactory() {
  if (zenbotRigModule) return zenbotRigModule;
  const module = await import('./figures/zenbot-rig.js');
  if (typeof module.createZenbotRigFigure !== 'function') {
    throw new Error('zenbot rig module has no createZenbotRigFigure export');
  }
  zenbotRigModule = module.createZenbotRigFigure;
  return zenbotRigModule;
}

async function createZenbotRigFor(skin = character.skin) {
  const createZenbotRigFigure = await loadZenbotRigFactory();
  const holder = { figure: null };
  const figure = await createZenbotRigFigure({
    baseUrl: '/characters/zenbot/rig/',
    skin,
    calibration: { ...calibration },
    calibrate: CALIBRATE,
    raster: preview,
    onError(error) {
      console.error('[codex-pet] zenbot rig error', error);
    },
    onFailure(error) {
      // Skin changes increment characterVersion but keep the same WebGL instance.
      if (holder.figure && holder.figure === zenbotFigure && body) {
        console.error('[codex-pet] rig failure', error);
        if (character.zenbotRenderer === 'auto') {
          void mountZenbot(character, { fallback: true });
          return;
        }
        useTerminal();
        showTransientBubble('zenbot 加载失败，已回退终端机器人', 'error', 3000);
      }
    },
  });
  if (!figure || typeof figure.draw !== 'function') {
    throw new Error('createZenbotRigFigure returned an invalid figure');
  }
  holder.figure = figure;
  return bindPhysics(figure);
}

async function loadZenbotSpriteFactory() {
  const { createZenbotFigure } = await import('./figures/zenbot.js');
  return createZenbotFigure;
}

async function createZenbotSpriteFor(skin) {
  const create = await loadZenbotSpriteFactory();
  return bindPhysics(await create({ baseUrl: ZENBOT_BASE, skin, calibration: { ...calibration }, calibrate: CALIBRATE }));
}

function mountedPreference(requested, actual) {
  unavailableRenderer = requested !== 'auto' && requested !== actual ? requested : null;
  return requested === 'auto' ? requested : actual;
}

function targetEngine(next) {
  if (next.zenbotRenderer === 'auto') {
    return character.zenbotRenderer === 'auto' && activeZenbotRenderer ? activeZenbotRenderer : 'rig';
  }
  return next.zenbotRenderer ?? 'rig';
}

async function createZenbotFor(next) {
  const engine = targetEngine(next);
  try {
    return await (engine === 'sprite' ? createZenbotSpriteFor(next.skin) : createZenbotRigFor(next.skin));
  } catch (error) {
    if (engine === 'rig' && next.zenbotRenderer !== 'auto') throw error;
    console.warn('[codex-pet] unavailable renderer', engine, error);
    return engine === 'sprite' ? createZenbotRigFor(next.skin) : createZenbotSpriteFor(next.skin);
  }
}

function bindPhysics(figure) {
  // The kit passes its own null skin on mount. Each factory already loaded the selected skin.
  const setSkin = figure.setSkin.bind(figure);
  figure.setSkin = id => id != null && setSkin(id);
  const draw = figure.draw.bind(figure);
  figure.draw = (group, face, frame) => {
    const expression = heldExpression();
    const interaction = physicalFrame?.interaction;
    // The Rig gives the interaction face priority over frame.face during peek and flight.
    return draw(group, face, {
      ...frame,
      face: expression ?? frame.face ?? face,
      explicitExpression: expression,
      interaction: interaction && {
        ...interaction, face: expression ?? interaction.face,
        shakeEnergy: interaction.shakeIntensity / (interaction.motion || 1),
      },
      gaitPhase: body ? body.pet.phase / (Math.PI * 2) : undefined,
      velX: body?.pet.velX,
    });
  };
  return figure;
}

function useTerminal({ notify = false } = {}) {
  const wasReady = figureReady;
  characterVersion += 1;
  if (body && mountedFigure !== 'terminal-bot') {
    body.setFigure(createTerminalBot());
    mountedFigure = 'terminal-bot';
  }
  xingyinFigure = null;
  zenbotFigure = null;
  activeZenbotRenderer = null;
  character = {
    ...character,
    figure: 'terminal-bot',
    label: TERMINAL_LABEL,
    accent: TERMINAL_ACCENT,
  };
  applyTheme(TERMINAL_ACCENT, TERMINAL_ACCENT);
  figureReady = true;
  if (!wasReady) finishMount();
  if (notify) showTransientBubble(`已换上：${TERMINAL_LABEL}`, 'info', 1200);
}

async function mountXingyin(next, { notify = false } = {}) {
  const version = ++characterVersion;
  figureReady = false;
  try {
    const figure = await createXingyinFor(next);
    if (version !== characterVersion) {
      disposeStaleFigure(figure);
      return false;
    }

    xingyinFigure = figure;
    zenbotFigure = null;
    body.setSkin(next.skin);
    body.setFigure(figure);
    mountedFigure = 'xingyin';
    figure.setCalibration?.({ ...calibration });
    character = {
      ...next,
      figure: 'xingyin',
      label: next.label || figure.skinMeta?.label || next.skin,
      accent: figure.accent ?? next.accent,
    };
    applyFigureTheme(figure);
    figureReady = true;
    applyUpdate(latestUpdate);
    if (notify) showTransientBubble(`已换上：${character.label}`, 'info', 1200);
    return true;
  } catch (error) {
    console.error('[codex-pet] failed to create xingyin; falling back to terminal bot', error);
    if (version !== characterVersion) return false;
    xingyinFigure = null;
    if (mountedFigure !== 'terminal-bot') {
      body.setFigure(createTerminalBot());
      mountedFigure = 'terminal-bot';
    }
    character = {
      ...character,
      figure: 'terminal-bot',
      label: TERMINAL_LABEL,
      accent: TERMINAL_ACCENT,
    };
    applyTheme(TERMINAL_ACCENT, TERMINAL_ACCENT);
    figureReady = true;
    applyUpdate(latestUpdate);
    showTransientBubble('星音加载失败，已回退终端机器人', 'error', 3000);
    return false;
  }
}

async function mountZenbot(next, { notify = false, fallback = false } = {}) {
  const version = ++characterVersion;
  figureReady = false;
  try {
    const figure = await (fallback ? createZenbotSpriteFor(next.skin) : createZenbotFor(next));
    if (version !== characterVersion) {
      disposeStaleFigure(figure);
      return false;
    }

    zenbotFigure = figure;
    activeZenbotRenderer = figure.renderer;
    xingyinFigure = null;
    body.setFigure(figure); // kit disposes the previous figure before attaching its replacement.
    mountedFigure = 'zenbot';
    figure.setCalibration?.({ ...calibration });
    character = {
      ...next,
      figure: 'zenbot',
      zenbotRenderer: mountedPreference(next.zenbotRenderer, figure.renderer),
      label: next.label || figure.skinMeta?.label || ZENBOT_LABEL,
      accent: figure.accent ?? next.accent,
    };
    applyFigureTheme(figure);
    finishMount();
    motionControls?.syncCharacter(character);
    if (unavailableRenderer) showTransientBubble('精灵加载失败，已切换至 Rig', 'warn', 2000);
    else if (notify) showTransientBubble(`已换上：${character.label}`, 'info', 1200);
    return true;
  } catch (error) {
    console.error('[codex-pet] failed to create zenbot; falling back to terminal bot', error);
    if (version !== characterVersion) return false;
    zenbotFigure = null;
    activeZenbotRenderer = null;
    if (mountedFigure !== 'terminal-bot') {
      body.setFigure(createTerminalBot());
      mountedFigure = 'terminal-bot';
    }
    character = {
      ...character,
      figure: 'terminal-bot',
      label: TERMINAL_LABEL,
      accent: TERMINAL_ACCENT,
    };
    applyTheme(TERMINAL_ACCENT, TERMINAL_ACCENT);
    finishMount();
    showTransientBubble('zenbot 加载失败，已回退终端机器人', 'error', 3000);
    return false;
  }
}

async function switchCharacter(next) {
  if (!next || typeof next !== 'object') return;
  const figure = 'zenbot';
  const skin = typeof next.skin === 'string' && next.skin ? next.skin : character.skin;
  const label = typeof next.label === 'string' && next.label
    ? next.label
    : figure === 'terminal-bot'
      ? TERMINAL_LABEL
      : figure === 'zenbot'
        ? ZENBOT_LABEL
        : '星音';
  const accent = typeof next.accent === 'string' && next.accent
    ? next.accent
    : figure === 'terminal-bot'
      ? TERMINAL_ACCENT
      : figure === 'zenbot'
        ? ZENBOT_ACCENT
        : character.accent;
  const selected = { figure, skin, label, accent, zenbotRenderer: next.zenbotRenderer ?? character.zenbotRenderer };

  if (figure === 'terminal-bot') {
    useTerminal({ notify: true });
    return;
  }

  applyTheme(accent, accent);
  if (figure === 'zenbot') {
    if (zenbotFigure && mountedFigure === 'zenbot' && activeZenbotRenderer === targetEngine(selected)) {
      character = selected;
      const version = ++characterVersion;
      let switched = true;
      if (skin) {
        switched = typeof zenbotFigure.setSkin === 'function'
          ? Boolean(await zenbotFigure.setSkin(skin))
          : false;
        if (version !== characterVersion) return;
      }
      finishMount();
      motionControls?.syncCharacter(character);
      applyFigureTheme(zenbotFigure);
      showTransientBubble(
        switched ? `已换上：${label}` : '切换皮肤失败',
        switched ? 'info' : 'warn',
        1600,
      );
      return;
    }
    await mountZenbot(selected, { notify: true });
    return;
  }
  if (xingyinFigure && mountedFigure === 'xingyin') {
    characterVersion += 1;
    body.setSkin(skin);
    figureReady = true;
    applyFigureTheme(xingyinFigure);
    showTransientBubble(`已换上：${label}`, 'info', 1200);
    return;
  }
  await mountXingyin(selected, { notify: true });
}

function scheduleCalibrationSave() {
  if (!CALIBRATE || typeof window.pet?.saveCalibration !== 'function') return;
  if (calibrationSaveTimer) clearTimeout(calibrationSaveTimer);
  calibrationSaveTimer = setTimeout(() => {
    calibrationSaveTimer = null;
    const snapshot = { ...calibration };
    calibrationSaveChain = calibrationSaveChain
      .then(() => window.pet.saveCalibration(snapshot))
      .catch((error) => console.error('[codex-pet] calibration persistence failed', error));
  }, 160);
}

function adjustCalibration(event) {
  if (!CALIBRATE || (mountedFigure !== 'xingyin' && mountedFigure !== 'zenbot')) return false;
  const step = event.shiftKey ? 10 : 2;
  let changed = true;
  switch (event.key) {
    case 'ArrowLeft':
      calibration = { ...calibration, x: calibration.x - step };
      break;
    case 'ArrowRight':
      calibration = { ...calibration, x: calibration.x + step };
      break;
    case 'ArrowUp':
      calibration = { ...calibration, y: calibration.y - step };
      break;
    case 'ArrowDown':
      calibration = { ...calibration, y: calibration.y + step };
      break;
    case '+':
    case '=':
      calibration = { ...calibration, scale: round(calibration.scale + .02) };
      break;
    case '-':
    case '_':
      calibration = { ...calibration, scale: Math.max(.05, round(calibration.scale - .02)) };
      break;
    case '0':
      calibration = { x: 0, y: 0, scale: 1 };
      break;
    default:
      changed = false;
  }
  if (!changed) return false;
  xingyinFigure?.setCalibration?.({ ...calibration });
  zenbotFigure?.setCalibration?.({ ...calibration });
  scheduleCalibrationSave();
  return true;
}

function round(value) {
  return Math.round(value * 100) / 100;
}

function createBody(figure) {
  const instance = createPet(
    { petG, shadowEl, fxG },
    {
      figure,
      skin: null,
      bounds: () => stage,
      floorAt: (x, y) => floorAt(x, y),
      enter: 'drop',
      roam: 'off',
      startX: stage.W * .5,
      sfx: { play() {} },
      onEvent(kind, detail) {
        if (kind === 'touch' && detail?.kind) {
          window.pet?.input({ type: 'pet.touch', kind: detail.kind });
        }
        if (kind === 'arrived' && detail?.walkId) {
          // The kit owns the walk; the runtime only needs the final position if
          // a gateway later wants to mirror it.
        }
      },
    },
  );
  instance.setExpr('neutral');
  instance.setRoam('free');
  return instance;
}

let last = performance.now();
const framePacer = new FramePacer({ maxFps: 60 });
let lastPointer = { x: -1e6, y: -1e6 };
let hit = false;

function physicsContext() {
  const pet = body.pet;
  return { stage, areas: displayAreas, floorAt, x: pet.x, y: pet.fy, facing: pet.facing,
    now: performance.now(), airborne: pet.mode === 'air', reducedMotion: reducedMotion.matches };
}

function enterPeek(side, y) {
  if (!body || physics.pressing || (side != null && side !== 'left' && side !== 'right')) return;
  physics.enterPeek({ ...physicsContext(), side, y: Number.isFinite(y) ? y : body.pet.fy - 164 * stage.S });
}

function currentLayout() {
  const layout = body.layout();
  if (!physicalFrame) return layout;
  const { hit, bubble, area, phase } = physicalFrame;
  if (phase === 'peek') {
    const head = hit[0];
    layout.box = { x: head.x - head.r, y: Math.max(area.y, head.y - 130 * stage.S),
      w: 2 * head.r, h: 200 * stage.S };
  }
  return { ...layout, hit, bubble, moving: true, mode: phase };
}

// Clip in stage space, so hiding behind a shared display edge never draws on
// the neighbouring monitor. Leave the kit-owned local SVG coordinates intact.
const clipGroup = document.createElementNS(petG.namespaceURI, 'g');
petG.before(clipGroup);
clipGroup.append(petG);
const shadowKeys = ['cx','cy','rx','ry','opacity'];
let kitTransform, kitShadow;

function restoreKitDrawing() {
  if (!physicalFrame) return;
  // body.render caches the last attributes it wrote. Restore those values even
  // if the next draw happens to reuse exactly the same transform.
  petG.setAttribute('transform', kitTransform);
  shadowKeys.forEach((key, i) => shadowEl.setAttribute(key, kitShadow[i]));
  clipGroup.removeAttribute('clip-path');
  physicalFrame = null;
}

function drawPhysics(snap) {
  const { xf, area, shadow } = snap;
  kitTransform = petG.getAttribute('transform');
  kitShadow = shadowKeys.map(key => shadowEl.getAttribute(key));
  body.pet.xf = xf;
  petG.setAttribute('transform', `translate(${xf.AX} ${xf.AY}) rotate(${xf.rot}) scale(${xf.kx} ${xf.ky}) translate(${-xf.ax} ${-xf.ay})`);
  if (snap.phase === 'peek') {
    clipGroup.setAttribute('clip-path', `inset(${area.y}px ${stage.W - area.x - area.width}px ${stage.H - area.y - area.height}px ${area.x}px) view-box`);
  }
  shadowKeys.forEach(key => shadowEl.setAttribute(key, shadow[key]));
}

function handOff(x, facing, y) {
  const floor = floorAt(x, y);
  Object.assign(body.pet, { x, target: x, fy: floor, gy: floor, targetY: floor, vx: 0, vy: 0,
    facing, faceVis: facing, mode: 'idle', modeT: 0, tilt: 0, tiltV: 0, speed: 0, pulse: null });
  body.setRoam(update.roam && !panelOpen ? 'free' : 'off');
  requestAnchor();
}

function renderPet(dt) {
  if (!figureReady) return;
  restoreKitDrawing();
  if (controls.length && !physics.pressing) {
    const { toss, peek } = controls.shift();
    requestedMotion = null;
    if (peek === 'exit') physics.exitPeek(physicsContext());
    else if (peek) enterPeek(peek);
    if (toss && physics.launch(toss, physicsContext())) {
      flight++;
      chuteTag = chuteCanopy = null;
      requestedCanopy = toss.canopy ?? null;
    }
  }
  if (explicitMotions.length && !physics.pressing && physics.phase === 'peek') {
    physics.exitPeek(physicsContext());
  }
  if (explicitMotions[0]?.word === 'peek' && !physics.active && !physics.pressing) {
    const command = explicitMotions.shift();
    if (command.expression) holdExpression(command.expression, command.holdMs);
    enterPeek();
  }
  if (requestedMotion === 'peek' && !physics.pressing) {
    if (physics.phase === 'peek') physics.exitPeek(physicsContext());
    else enterPeek();
    requestedMotion = null;
  } else if (requestedMotion && physics.phase === 'peek' && !physics.pressing) {
    physics.exitPeek(physicsContext());
  }
  if (physics.active || physics.pressing) {
    const snap = physics.step(dt, physicsContext());
    if (snap.active) {
      physicalFrame = snap;
      body.holdRoam(.1);
      Object.assign(body.pet, { mode: 'idle', pulse: null, facing: snap.facing, faceVis: snap.facing,
        sitK: 0, sq: 0, sqv: 0, stretch: 0, vx: 0, vy: 0 });
    } else if (snap.releasedToBody) handOff(snap.x, snap.facing, snap.y);
  }
  if (!physicalFrame && !physics.pressing && !body.busy()) {
    const command = explicitMotions[0];
    const word = command?.word ?? requestedMotion;
    if (command?.expression && heldExpression() !== command.expression) {
      holdExpression(command.expression, command.holdMs);
    }
    const expression = heldExpression();
    // act() clears expr, and setExpr() ignores calls in crouch/air. Preserve
    // the kit's own expiry clock without interrupting a jump or a look.
    const expiry = body.pet.exprUntil;
    if (word && performMotion(body, word)) {
      if (command) explicitMotions.shift();
      requestedMotion = null;
      if (expression) {
        body.pet.expr = expression;
        body.pet.exprUntil = expiry;
      }
    }
  }
  // Still advance the kit clock for expression fades, blinking, speech and particles.
  body.step(dt);
  if (physicalFrame) {
    const { x, y, facing } = physicalFrame;
    Object.assign(body.pet, { x, fy: y, facing, faceVis: facing });
  }
  body.render();
  if (physicalFrame) drawPhysics(physicalFrame);
  renderParachute();
}

window.__petPhysics = Object.freeze({
  snapshot() {
    if (!body) return null;
    const layout = currentLayout();
    return structuredClone({
      phase: 'none', active: false, x: body.pet.x, y: body.pet.fy, xf: body.pet.xf, hit: layout.hit,
      ...physicalFrame, pressing: physics.pressing, box: layout.box, mode: body.pet.mode,
      expression: heldExpression() ?? zenbotFigure?.stats?.expression ?? body.pet.expr, gesture: body.pet.pulse?.kind, skin: zenbotFigure?.skin, scale: stage.S / 1.18,
      parachute: { open: parachuteView.open, badge: chuteTag?.badge ?? '', text: chuteTag?.text ?? '',
        canopyId: chuteCanopy?.id ?? null, canopyLabel: chuteCanopy?.label ?? '', canopies: canopyRegistry.list(),
        providerId: chuteTag?.providerId ?? null, providers: parachuteTags.list() },
      renderer: activeZenbotRenderer ?? mountedFigure, gravity: physics.gravity, stats: zenbotFigure?.stats, stage, areas: displayAreas,
    });
  },
  enterPeek,
  exitPeek() { if (body) physics.exitPeek(physicsContext()); },
  setBeat(id) { return physics.setBeat(id); },
  setCanopy(id) {
    if (!chuteTag || !canopyRegistry.list().includes(id)) return false;
    chuteCanopy = canopyRegistry.pick(id);
    return true;
  },
});

function publishHit(nextHit) {
  if (document.hidden) return;
  const state = nextHitState(hit, nextHit);
  if (!state.changed) return;
  hit = state.hit;
  window.pet?.setHit(hit);
}

function frame(now) {
  if (!body) return;
  if (document.hidden) {
    last = now;
    requestAnimationFrame(frame);
    return;
  }
  if (!framePacer.shouldRender(now)) {
    requestAnimationFrame(frame);
    return;
  }
  const dt = now >= last
    ? Math.min(.05, Math.max(.001, (now - last) / 1000))
    : .001;
  last = now;
  motionControls?.tick(now);
  renderPet(dt);
  if (update.speaking) body.talk();

  const layout = currentLayout();
  positionBubble(layout);
  const box = layout.box;
  const airborne = !!physicalFrame || layout.mode === 'drag' || layout.mode === 'air';
  const groundY = Number.isFinite(layout.y) ? layout.y : body.bounds.floorY;
  const nextAnchor = {
    x: box.x,
    y: airborne ? box.y : groundY - box.h,
    width: box.w,
    height: box.h,
  };
  const wantsAnchor = !panelOpen || anchorDirty || layout.moving;
  if (wantsAnchor && shouldSendAnchor(now, lastAnchorAt, nextAnchor, lastAnchor, {
    intervalMs: panelOpen ? 16 : 250,
    epsilon: panelOpen ? 0.5 : 1,
  })) {
    lastAnchorAt = now;
    lastAnchor = nextAnchor;
    anchorDirty = false;
    window.pet?.anchor(nextAnchor);
  }
  publishHit(physics.pressing || hitTest(layout, lastPointer));
  requestAnimationFrame(frame);
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  const now = performance.now();
  last = now;
  framePacer.reset();
});

window.addEventListener('mousemove', (event) => {
  if (!body) return;
  lastPointer = toStage(event);
  const move = physics.pointerMove(lastPointer, physicsContext());
  if (!move.handled && !physics.active) body.pointerMove(lastPointer);
  publishHit(physics.pressing || hitTest(currentLayout(), lastPointer));
}, { passive: true });

window.addEventListener('mousedown', (event) => {
  if (!body) return;
  if (event.button !== 0) return;
  const point = toStage(event);
  if (!hitTest(currentLayout(), point)) return;
  lastPointer = point;
  physics.pointerDown(point, physicsContext());
  publishHit(true);
  event.preventDefault();
});

window.addEventListener('mouseup', (event) => {
  if (!body) return;
  if (event.button !== 0) return;
  lastPointer = toStage(event);
  const { kind } = physics.pointerUp(lastPointer, physicsContext());
  if (kind === 'click') {
    if (body.pointerDown(lastPointer)) body.pointerUp(lastPointer);
  } else if (kind === 'throw' || kind === 'drop' || kind === 'peek-poke') {
    window.pet?.input({ type: 'pet.touch', kind: kind === 'peek-poke' ? 'poke' : kind });
  }
});

window.addEventListener('mouseleave', () => {
  if (!body) return;
  body.pointerLeave();
  physics.pointerLeave();
  lastPointer = { x: -1e6, y: -1e6 };
  publishHit(physics.pressing);
});

window.addEventListener('contextmenu', (event) => {
  event.preventDefault();
  window.pet?.menu();
});

window.addEventListener('keydown', (event) => {
  if (adjustCalibration(event)) event.preventDefault();
});

window.addEventListener('resize', () => {
  stage.W = window.innerWidth;
  stage.H = window.innerHeight;
  stage.floorY = floorAt(stage.W / 2);
  body?.resize();
  requestAnchor();
});

window.pet?.onUpdate(receiveUpdate);
window.pet?.onMotion((word) => { requestedMotion = word; });
window.pet?.onControl(control => controls.push(control));
window.pet?.onHitReset?.(() => { hit = false; });
function receiveCharacter(next) {
  if (!body) {
    pendingCharacter = next;
    return;
  }
  // The main process keeps the requested preference. Only retry an unavailable
  // renderer on an explicit selection, not on every palette change.
  if (next.rendererRequested) unavailableRenderer = null;
  else if (unavailableRenderer && next.zenbotRenderer === unavailableRenderer && activeZenbotRenderer) {
    next = { ...next, zenbotRenderer: activeZenbotRenderer };
  }
  const hotSwap = mountedFigure === 'zenbot' && next.figure === 'zenbot' && zenbotFigure
    && targetEngine(next) === activeZenbotRenderer;
  if (!hotSwap && (physics.active || physics.pressing)) {
    physics.cancel();
    restoreKitDrawing();
    handOff(body.pet.x, body.pet.facing, body.pet.fy);
  }
  return switchCharacter(next);
}
window.pet?.onCharacter(receiveCharacter);

async function initializeCharacter() {
  characterVersion += 1;
  let initialError = null;
  let figure = null;
  if (initialFigure === 'xingyin') {
    try {
      figure = await createXingyinFor(character);
    } catch (error) {
      initialError = error;
      console.error('[codex-pet] failed to create xingyin; falling back to terminal bot', error);
    }
  } else if (initialFigure === 'zenbot') {
    try {
      figure = await createZenbotFor(character);
    } catch (error) {
      initialError = error;
      console.error('[codex-pet] failed to create zenbot; falling back to terminal bot', error);
    }
  }

  if (figure) {
    if (initialFigure === 'zenbot') {
      zenbotFigure = figure;
      activeZenbotRenderer = figure.renderer;
      character.zenbotRenderer = mountedPreference(character.zenbotRenderer, figure.renderer);
      xingyinFigure = null;
      mountedFigure = 'zenbot';
    } else {
      xingyinFigure = figure;
      zenbotFigure = null;
      mountedFigure = 'xingyin';
    }
    character = {
      ...character,
      figure: mountedFigure,
      label: figure.skinMeta?.label || character.label,
      accent: figure.accent ?? character.accent,
    };
    body = createBody(figure);
    if (initialFigure === 'xingyin') body.setSkin(character.skin);
    figure.setCalibration?.({ ...calibration });
    applyFigureTheme(figure);
  } else {
    xingyinFigure = null;
    zenbotFigure = null;
    mountedFigure = 'terminal-bot';
    character = {
      ...character,
      figure: 'terminal-bot',
      label: TERMINAL_LABEL,
      accent: TERMINAL_ACCENT,
    };
    body = createBody(createTerminalBot());
    applyTheme(TERMINAL_ACCENT, TERMINAL_ACCENT);
  }

  figureReady = true;
  applyUpdate(latestUpdate);
  if (!frameStarted) {
    frameStarted = true;
    requestAnimationFrame(frame);
  }
  if (initialError) {
    const name = initialFigure === 'zenbot' ? 'zenbot' : '星音';
    showTransientBubble(`${name} 加载失败，已回退终端机器人`, 'error', 3000);
  }

  if (pendingCharacter) {
    const next = pendingCharacter;
    pendingCharacter = null;
    await receiveCharacter(next);
  }
  if (acceptance) {
    body.setRoam('off');
    motionControls = mountMotionControls(body, {
      character,
      getCharacter: () => character,
      selectCharacter: (next) => window.pet.selectCharacter(next),
    });
  }
  if (PREVIEW_WORD) {
    const activeFigure = mountedFigure === 'zenbot'
      ? zenbotFigure
      : mountedFigure === 'xingyin'
        ? xingyinFigure
        : null;
    try {
      await activeFigure?.preloadWord?.(PREVIEW_WORD);
    } catch (error) {
      console.warn(`[codex-pet] preview word preload failed: ${PREVIEW_WORD}`, error);
    }
  }
  schedulePreviewWord();
}

window.pet?.onScale((scale) => {
  stage.S = 1.18 * scale;
  document.documentElement.dataset.petScale = String(scale);
  body?.resize();
  requestAnchor();
});
window.pet?.onDisplays((areas) => {
  displayAreas = Array.isArray(areas) ? areas : [];
  stage.floorY = floorAt(stage.W / 2);
  body?.resize();
  requestAnchor();
});
window.pet?.onPanel(({ open }) => {
  panelOpen = open;
  if (!body) return;
  body.setRoam(open ? 'off' : update.roam ? 'free' : 'off');
  if (open && ['walk', 'run'].includes(body.layout().mode)) body.doWord('stand');
  requestAnchor();
});
window.addEventListener('wheel', (event) => {
  if (!body || !hitTest(currentLayout(), toStage(event))) return;
  event.preventDefault();
  if (performance.now() - lastWheelAt < 100) return;
  lastWheelAt = performance.now();
  void window.pet?.setScale({ delta: event.deltaY < 0 ? 0.1 : -0.1 }).catch(console.error);
}, { passive: false });
window.addEventListener('dblclick', (event) => {
  if (body && hitTest(currentLayout(), toStage(event))) window.pet?.openChat();
});
void initializeCharacter();
