import { app, BrowserWindow, desktopCapturer, ipcMain, screen, globalShortcut, Menu, Tray, nativeImage, dialog, session, shell, safeStorage } from 'electron';
import { sanitizeGlanceText } from '../renderer/parachute-tags.js';
import path from 'node:path';
import { promises as fs } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { startStaticServer } from './server.js';
import {
  loadConfig,
  normalizeCalibration,
  normalizeChatScene,
  normalizePetGravity,
  normalizeCharacterConfig,
  publicConfig,
  saveConfig,
} from './config.js';
import {
  DEFAULT_SKIN,
  FIGURE_TERMINAL,
  FIGURE_ZENBOT,
  buildMenuModel,
} from './menu-model.js';
import { PetRuntime } from './runtime.js';
import {
  listZenbotRigSkins,
  resolveZenbotRigSkin,
} from '../renderer/characters/zenbot-rig-manifest.js';
import { validateZenbotManifest, ZENBOT_SPRITE_SKINS, resolveZenbotSpriteSkin } from '../renderer/characters/zenbot-manifest.js';
import { VoiceService } from '../voice/index.js';
import { CompanionService } from './companion-service.js';
import { normalizePetScale, pocketBounds, pocketSide } from './pocket-layout.js';
import { normalizePetControlInput } from '../core/pet-capabilities.js';
import {
  clampAnchorToWorkArea,
  resolveActiveDisplay,
} from './display-layout.js';
import {
  API_PRESETS,
  isAllowedExternalUrl,
  inheritedApiKey,
  normalizeApiConfig as normalizeProviderApiConfig,
  publicApiConfig,
} from './api-provider.js';
import {
  AppUpdater,
  RELEASES_PAGE_URL,
  isAllowedReleaseUrl,
} from './updater.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rawArgs = process.argv.slice(1);
const args = new Set(rawArgs);
const MOCK = args.has('--mock');
const SCREENSHOT = args.has('--screenshot');
const ACCEPTANCE = args.has('--acceptance') && !SCREENSHOT;
const DEV = args.has('--dev');
const VOICE = args.has('--voice');
const CALIBRATE = args.has('--calibrate');
const SCREENSHOT_OUT = argValue('out');
const SCREENSHOT_DELAY = Math.max(200, Number(argValue('screenshot-delay')) || 5600);
const PREVIEW_WORD_RAW = argValue('preview-word')?.trim() || null;
const PREVIEW_WORD = PREVIEW_WORD_RAW && /^[a-z][a-z0-9-]*$/i.test(PREVIEW_WORD_RAW)
  ? PREVIEW_WORD_RAW
  : null;
if (PREVIEW_WORD_RAW && !PREVIEW_WORD) {
  console.warn(`[codex-pet] ignored invalid --preview-word value: ${PREVIEW_WORD_RAW}`);
}

const RENDERER_ROOT = path.join(__dirname, '../renderer');
const CHARACTERS_ROOT = path.join(__dirname, '../../assets/characters');
const ZENBOT_ROOT = path.join(CHARACTERS_ROOT, 'zenbot');
const ZENBOT_SPRITE_MANIFEST = path.join(ZENBOT_ROOT, 'manifest.json');
const ZENBOT_RIG_MANIFEST = path.join(ZENBOT_ROOT, 'rig/manifest.json');
const ZENBOT_BASE_URL = '/characters/zenbot/';
const TERMINAL_LABEL = '终端机器人';
const TERMINAL_ACCENT = '#6ee7b7';

function argValue(name) {
  const prefix = `--${name}=`;
  const found = rawArgs.find((arg) => arg.startsWith(prefix));
  return found ? found.slice(prefix.length) : null;
}

function figureName(value) {
  const normalized = value?.trim().toLowerCase();
  return normalized === FIGURE_ZENBOT ? normalized : null;
}

function rendererOverride(argv) {
  return argv.includes('--zenbot-sprite') ? 'sprite' : argv.includes('--zenbot-rig') ? 'rig' : undefined;
}
const FIGURE_OVERRIDE = args.has('--zenbot') || rendererOverride(rawArgs)
  ? FIGURE_ZENBOT
  : figureName(argValue('figure')) ?? figureName(process.env.CODEX_PET_FIGURE);
const PREVIEW_SKIN = argValue('skin')?.trim() || null;
app.setAppUserModelId('local.codex.pet');

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, commandLine) => {
    if (commandLine.includes('--chat')) { void openChat(); return; }
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const requested = commandLine.find((argument) => argument.startsWith('--figure='))?.slice('--figure='.length);
    const figure = rendererOverride(commandLine) || commandLine.includes('--zenbot')
      ? FIGURE_ZENBOT
      : figureName(requested);
    if (figure) void applyCharacterSelection({ figure, zenbotRenderer: rendererOverride(commandLine) }, { persist: false });
    mainWindow.show();
    mainWindow.focus();
  });
}

let mainWindow = null;
let chatWindow = null;
let chat = null;
let quitting = false;
let shuttingDown = false;
let shutdownComplete = false;
let shutdownPromise = null;
let tray = null;
let server = null;
let runtime = null;
let voice = null;
let updater = null;
let updateCheckTimer = null;
let appVersion = '0.1.0';
let config = null;
let latestUpdate = null;
let lastHit = false;
let configQueue = Promise.resolve();
let petAnchor = null;
let stageDisplayId = null;
let chatSide = null;
const SHUTDOWN_TIMEOUT_MS = 5000;

let activeProjectId;
let glanceRequest = null;
let lastGlance = -Infinity;
let disablingGlance = false;

function parachuteMeta() {
  const projects = chat.workspaces.projects;
  const project = projects.find(item => item.id === activeProjectId) ?? projects[0];
  let apiReady = false;
  try {
    chat.api.requireOpen();
    apiReady = Boolean(chat.api.requireConfig());
  } catch { /* Local fields work without credentials. */ }
  return {
    firstMetAt: config.companion.firstMetAt,
    workspaceName: project?.name ?? '',
    screenGlanceEnabled: config.privacy.parachuteScreenGlance === true,
    apiReady,
  };
}

function notifyParachute() {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('pet:parachute-meta', parachuteMeta());
}

async function screenGlance() {
  const meta = parachuteMeta();
  if (disablingGlance || !meta.screenGlanceEnabled) return { ok: false, reason: 'disabled' };
  if (!meta.apiReady) return { ok: false, reason: 'not-ready' };
  if (glanceRequest || performance.now() - lastGlance < 45000) return { ok: false, reason: 'cooldown' };
  const request = new AbortController();
  glanceRequest = request;
  lastGlance = performance.now();
  let buffer;
  try {
    const displayId = String(stageDisplay().id);
    const sources = await desktopCapturer.getSources({
      types: ['screen'], thumbnailSize: { width: 640, height: 360 },
    });
    request.signal.throwIfAborted();
    const source = sources.find(s => s.display_id === displayId) ?? (sources.length === 1 && !sources[0].display_id ? sources[0] : null);
    if (!source || source.thumbnail.isEmpty() || String(stageDisplay().id) !== displayId) throw new Error();
    buffer = source.thumbnail.toPNG();
    const text = sanitizeGlanceText(await chat.api.glanceImage({ buffer, mime: 'image/png', signal: request.signal }));
    request.signal.throwIfAborted();
    return text ? { ok: true, text } : { ok: false, reason: 'failed' };
  } catch {
    return { ok: false, reason: 'failed' };
  } finally {
    buffer?.fill(0);
    glanceRequest = null;
  }
}

function apiPayload() {
  let safe;
  try {
    safe = publicApiConfig(config.api);
  } catch {
    safe = publicConfig(config).api;
  }
  return {
    ...safe,
    presets: API_PRESETS,
  };
}

async function persistConfig(next) {
  await saveConfig(app.getPath('userData'), next, { storage: safeStorage });
}

async function decryptStoredApiKey(value) {
  if (!value?.api?.keyEncrypted) return value;
  // Keep the original ciphertext through unrelated preference writes if decryption fails.
  value.api.apiKey = '';
  try {
    if (!await safeStorage.isAsyncEncryptionAvailable()) return value;
    const decrypted = await safeStorage.decryptStringAsync(Buffer.from(value.api.keyEncrypted, 'base64'));
    value.api.apiKey = decrypted.result;
    delete value.api.keyEncrypted;
  } catch {
    console.error('[codex-pet] failed to decrypt stored API key');
  }
  return value;
}

let zenbotRigCatalog = {
  valid: false,
  manifest: null,
  skins: [],
};

let characterState = {
  figure: FIGURE_TERMINAL,
  skin: DEFAULT_SKIN,
  zenbotRenderer: 'rig',
  label: TERMINAL_LABEL,
  accent: TERMINAL_ACCENT,
  calibration: { x: 0, y: 0, scale: 1 },
};

function workArea() {
  return screen.getPrimaryDisplay().workArea;
}

function stageDisplay() {
  const displays = screen.getAllDisplays();
  const display = resolveActiveDisplay(
    displays,
    stageDisplayId,
    screen.getCursorScreenPoint(),
    screen.getPrimaryDisplay().id,
  ) ?? screen.getPrimaryDisplay();
  stageDisplayId = display?.id ?? null;
  return display;
}

function stageWorkArea() {
  return stageDisplay()?.workArea ?? workArea();
}

function placeWindow(win) {
  if (ACCEPTANCE) {
    const area = workArea();
    const width = Math.min(900, area.width);
    const height = Math.min(620, area.height);
    win.setBounds({
      x: area.x + Math.round((area.width - width) / 2),
      y: area.y + Math.round((area.height - height) / 2),
      width,
      height,
    });
    return;
  }
  const area = stageWorkArea();
  const current = win.getBounds();
  if (Object.keys(area).some((key) => Math.abs(area[key] - current[key]) > 1)) win.setBounds(area);
}

function displayAreasForWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) return [];
  const bounds = mainWindow.getBounds();
  const primaryId = screen.getPrimaryDisplay().id;
  return screen.getAllDisplays().map((display) => ({
    x: display.workArea.x - bounds.x,
    y: display.workArea.y - bounds.y,
    width: display.workArea.width,
    height: display.workArea.height,
    primary: display.id === primaryId,
  }));
}

function sendDisplays() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send('pet:displays', displayAreasForWindow());
}

function createWindow() {
  const win = new BrowserWindow({
    show: false,
    transparent: !ACCEPTANCE,
    frame: ACCEPTANCE,
    resizable: ACCEPTANCE,
    movable: ACCEPTANCE,
    minimizable: ACCEPTANCE,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: !ACCEPTANCE,
    hasShadow: ACCEPTANCE,
    focusable: !SCREENSHOT,
    backgroundColor: ACCEPTANCE ? '#0b1118' : '#00000000',
    webPreferences: {
      preload: path.join(__dirname, '../preload/preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
    },
  });
  win.setMenuBarVisibility(false);
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event) => event.preventDefault());
  win.setAlwaysOnTop(true, 'floating');
  try {
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  } catch {
    // Windows ignores this; macOS may accept it.
  }
  win.setIgnoreMouseEvents(!ACCEPTANCE, { forward: true });
  placeWindow(win);

  win.once('ready-to-show', () => {
    if (ACCEPTANCE) win.show();
    else if (SCREENSHOT) {
      win.setOpacity(0);
      win.setIgnoreMouseEvents(true, { forward: true });
      win.showInactive();
    } else win.showInactive();
    if (DEV && !SCREENSHOT) win.webContents.openDevTools({ mode: 'detach' });
  });

  win.webContents.on('did-finish-load', () => {
    win.webContents.send('pet:displays', displayAreasForWindow());
    win.webContents.send('pet:gravity', config.window.petGravity);
    win.webContents.send('pet:panel', { open: Boolean(chatWindow?.isVisible()) });
    if (latestUpdate) win.webContents.send('pet:update', latestUpdate);
    if (SCREENSHOT) {
      setTimeout(async () => {
        try {
          const image = await win.webContents.capturePage();
          const out = SCREENSHOT_OUT
            ? path.resolve(SCREENSHOT_OUT)
            : path.join(__dirname, '../../docs/preview.png');
          await fs.mkdir(path.dirname(out), { recursive: true });
          await fs.writeFile(out, image.toPNG());
          console.log(`[codex-pet] preview: ${out}`);
        } catch (error) {
          console.error('[codex-pet] screenshot failed', error);
        } finally {
          app.quit();
        }
      }, SCREENSHOT_DELAY);
    }
  });
  win.webContents.on('console-message', (_event, level, message, line, sourceId) => {
    if (DEV || SCREENSHOT) console.log(`[renderer:${level}] ${message} (${sourceId}:${line})`);
  });
  win.webContents.on('render-process-gone', (_event, details) => {
    console.error('[codex-pet] renderer gone', details);
  });

  win.on('closed', () => {
    if (mainWindow === win) mainWindow = null;
  });
  win.on('blur', () => {
    if (SCREENSHOT || ACCEPTANCE) return;
    lastHit = false;
    win.setIgnoreMouseEvents(true, { forward: true });
  });
  win.on('focus', () => {
    if (SCREENSHOT || ACCEPTANCE || win.webContents.isDestroyed()) return;
    win.webContents.send('pet:hit-reset');
  });

  return win;
}

let zenbotSpriteCatalog = { valid: false, skins: [] };

async function loadZenbotSpriteCatalog() {
  try {
    const manifest = validateZenbotManifest(JSON.parse(await fs.readFile(ZENBOT_SPRITE_MANIFEST, 'utf8')));
    await fs.access(path.join(ZENBOT_ROOT, manifest.expressions[manifest.defaultExpression].file));
    const skins = ZENBOT_SPRITE_SKINS.map(item => resolveZenbotSpriteSkin(item.id, manifest));
    zenbotSpriteCatalog = { valid:true, skins, manifest };
  } catch (error) {
    if (error.code !== 'ENOENT') console.warn('[zenbot] sprite manifest unavailable', error.message);
  }
}

function resolveZenbotRenderer(preferred) {
  if (preferred === 'sprite' && zenbotSpriteCatalog.valid) return 'sprite';
  if (zenbotRigCatalog.valid) return 'rig';
  return zenbotSpriteCatalog.valid ? 'sprite' : null;
}

function currentSkins() {
  return resolveZenbotRenderer(characterState.zenbotRenderer) === 'sprite'
    ? zenbotSpriteCatalog.skins : zenbotRigCatalog.skins;
}

async function loadZenbotRigCatalog() {
  try {
    const raw = JSON.parse(await fs.readFile(ZENBOT_RIG_MANIFEST, 'utf8'));
    if (raw?.schemaVersion !== 1) throw new Error('rig manifest schemaVersion must be 1');
    if (raw?.id !== 'zenbot-rig') throw new Error('rig manifest id must be "zenbot-rig"');
    if (!Array.isArray(raw.parts) || !raw.parts.length) throw new Error('rig manifest has no parts');
    if (!raw.deformers || typeof raw.deformers !== 'object') throw new Error('rig manifest has no deformers');
    const skins = listZenbotRigSkins(raw);
    zenbotRigCatalog = { valid: true, manifest: raw, skins };
    console.log(
      `[codex-pet] zenbot rig manifest ready (${raw.parts.length} parts, `
      + `${Object.keys(raw.expressions ?? {}).length} expressions`
      + `${skins.length > 1 ? `, ${skins.length} skins` : ''})`,
    );
  } catch (error) {
    zenbotRigCatalog = { valid: false, manifest: null, skins: [] };
    if (error?.code === 'ENOENT') {
      console.warn('[codex-pet] rig missing; checking sprite availability');
    } else {
      console.error(`[codex-pet] zenbot rig manifest unavailable: ${error?.message ?? error}`);
    }
  }
}

function characterFrom(figure, skin, calibration, preferred) {
  const normalizedCalibration = normalizeCalibration(calibration);
  const renderer = resolveZenbotRenderer(preferred);
  if (figure === FIGURE_ZENBOT && renderer) {
    const resolvedSkin = renderer === 'rig' ? resolveZenbotRigSkin(skin, zenbotRigCatalog.manifest)
      : resolveZenbotSpriteSkin(skin, zenbotSpriteCatalog.manifest) ?? zenbotSpriteCatalog.skins[0];
    return {
      figure: FIGURE_ZENBOT,
      skin: resolvedSkin?.id ?? normalizeCharacterConfig({ skin }).skin,
      zenbotRenderer: preferred === 'auto' ? 'auto' : renderer,
      label: resolvedSkin ? `zenbot · ${resolvedSkin.label}` : 'zenbot',
      accent: resolvedSkin?.accent ?? '#63d8ff',
      calibration: normalizedCalibration,
    };
  }
  return {
    figure: FIGURE_TERMINAL,
    skin: normalizeCharacterConfig({ skin }).skin,
    zenbotRenderer: 'rig',
    label: TERMINAL_LABEL,
    accent: TERMINAL_ACCENT,
    calibration: normalizedCalibration,
  };
}

function initialCharacter() {
  const stored = normalizeCharacterConfig(config.character);
  let figure = FIGURE_OVERRIDE ?? stored.figure;
  const requestedSkin = PREVIEW_SKIN ?? stored.skins?.[figure] ?? stored.skin;
  const character = characterFrom(figure, requestedSkin, stored.calibration, rendererOverride(rawArgs) ?? stored.zenbotRenderer);
  if (PREVIEW_SKIN) {
    console.log(`[codex-pet] preview skin: ${character.skin} (not persisted)`);
  }
  return character;
}

function characterEvent() {
  return {
    figure: characterState.figure,
    skin: characterState.skin,
    zenbotRenderer: characterState.zenbotRenderer,
    label: characterState.label,
    accent: characterState.accent,
  };
}

function sendCharacter(rendererRequested) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send('pet:character', { ...characterEvent(), rendererRequested });
}

function menuState(surface) {
  const displays = screen.getAllDisplays();
  const primaryId = screen.getPrimaryDisplay().id;
  const currentDisplayId = stageDisplay()?.id;
  return {
    surface,
    visible: mainWindow?.isVisible() ?? false,
    figure: characterState.figure,
    skin: characterState.skin,
    skins: currentSkins(),
    manifestReady: Boolean(resolveZenbotRenderer()),
    zenbotAvailable: Boolean(resolveZenbotRenderer()),
    zenbotRenderer: characterState.zenbotRenderer,
    zenbotRigAvailable: zenbotRigCatalog.valid,
    zenbotSpriteAvailable: zenbotSpriteCatalog.valid,
    onSelectZenbotRenderer: zenbotRenderer => void applyCharacterSelection({ figure: FIGURE_ZENBOT, zenbotRenderer }),
    displays: displays.map((display, index) => ({
      id: display.id,
      label: `显示器 ${index + 1}${display.id === primaryId ? '（主）' : ''}`,
      checked: display.id === currentDisplayId,
    })),
    onToggleWindow: () => {
      if (!mainWindow) return;
      if (mainWindow.isVisible()) { mainWindow.hide(); chatWindow?.hide(); }
      else mainWindow.showInactive();
    },
    onWake: () => runtime?.input({ type: 'voice.wake', keyword: surface }),
    onSelectSkin: (skin) => {
      void applyCharacterSelection({ figure: characterState.figure, skin });
    },
    onMotion: (word) => mainWindow?.webContents.send('pet:motion', word),
    onSelectFigure: (figure) => {
      const rememberedSkin = config.character?.skins?.[figure] ?? characterState.skin;
      void applyCharacterSelection({ figure, skin: rememberedSkin });
    },
    onSelectDisplay: (id) => {
      const next = screen.getAllDisplays().find((display) => String(display.id) === String(id));
      if (!next || next.id === stageDisplay()?.id) return;
      stageDisplayId = next.id;
      chatSide = null;
      if (petAnchor && next.workArea) {
        petAnchor = clampAnchorToWorkArea(petAnchor, next.workArea);
      }
      if (mainWindow && !mainWindow.isDestroyed()) placeWindow(mainWindow);
      sendDisplays();
      if (chatWindow && !chatWindow.isDestroyed()) positionChat(chatWindow);
      rebuildTrayMenu();
    },
    onQuit: () => app.quit(),
  };
}

function accentImage(accent) {
  const match = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(accent ?? '');
  if (!match) return undefined;
  const hex = match[1].length === 3
    ? match[1].split('').map((part) => part + part).join('')
    : match[1];
  const red = Number.parseInt(hex.slice(0, 2), 16);
  const green = Number.parseInt(hex.slice(2, 4), 16);
  const blue = Number.parseInt(hex.slice(4, 6), 16);
  const size = 12;
  const radius = 5;
  const bitmap = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const distance = Math.hypot(x - 5.5, y - 5.5);
      const alpha = Math.max(0, Math.min(1, radius + 1 - distance));
      const offset = (y * size + x) * 4;
      bitmap[offset] = Math.round(blue * alpha);
      bitmap[offset + 1] = Math.round(green * alpha);
      bitmap[offset + 2] = Math.round(red * alpha);
      bitmap[offset + 3] = Math.round(255 * alpha);
    }
  }
  try {
    return nativeImage.createFromBitmap(bitmap, { width: size, height: size, scaleFactor: 1 });
  } catch {
    return undefined;
  }
}

function electronMenu(items) {
  return items.map((item) => {
    const { accent, ...entry } = item;
    if (Array.isArray(entry.submenu)) entry.submenu = electronMenu(entry.submenu);
    if (accent) {
      const icon = accentImage(accent);
      if (icon) entry.icon = icon;
    }
    return entry;
  });
}

function rebuildTrayMenu() {
  if (!tray || tray.isDestroyed()) return;
  try {
    tray.setContextMenu(Menu.buildFromTemplate(electronMenu(chatMenu('tray'))));
  } catch (error) {
    console.error('[codex-pet] failed to rebuild tray menu', error);
  }
}

function showMenu() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const menu = Menu.buildFromTemplate(electronMenu(chatMenu('context')));
  menu.popup({ window: mainWindow });
}

function createTray() {
  const iconPath = path.join(__dirname, '../../assets/tray.png');
  try {
    const image = nativeImage.createFromPath(iconPath).resize({ width: 16, height: 16 });
    tray = new Tray(image);
    tray.setToolTip('Codex Pet');
    rebuildTrayMenu();
    tray.on('click', () => { void openChat(); });
  } catch (error) {
    console.warn('[codex-pet] tray unavailable', error.message);
  }
}

function chatMenu(surface) {
  const latest = updater?.status()?.hasUpdate ? `（发现 v${updater.status().latestVersion}）` : `（v${appVersion}）`;
  return [
    { label: '打开袖珍聊天    Ctrl+Alt+C', click: () => { void openChat(); } },
    { label: '人物大小', submenu: [
      { label: '放大', click: () => { void setPetScale({ delta: 0.1 }); } },
      { label: '缩小', click: () => { void setPetScale({ delta: -0.1 }); } },
      { label: '恢复 70%', click: () => { void setPetScale({ scale: 0.7 }); } },
    ] },
    { label: `检查更新${latest}`, click: () => { void openUpdatesPanel(); } },
    { type: 'separator' },
    ...buildMenuModel(menuState(surface)),
  ];
}

async function openUpdatesPanel() {
  await openChat();
  if (chatWindow && !chatWindow.isDestroyed()) {
    chatWindow.webContents.send('companion:event', { method: 'ui/open-updates', params: {} });
  }
  void updater?.check();
}

function positionChat(win) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const bounds = mainWindow.getBounds();
  const anchor = petAnchor
    ? { x: bounds.x + petAnchor.x, y: bounds.y + petAnchor.y, width: petAnchor.width, height: petAnchor.height }
    : { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height - 220, width: 150, height: 204 };
  const matching = Object.fromEntries(Object.entries(anchor).map(([key, value]) => [key, Math.round(value)]));
  const area = screen.getDisplayMatching(matching).workArea;
  const side = pocketSide(matching, area, chatSide);
  const next = pocketBounds(matching, area, side);
  const current = win.getBounds();
  chatSide = side;
  const resized = next.width !== current.width || next.height !== current.height;
  if (resized) win.setBounds(next);
  else if (next.x !== current.x || next.y !== current.y) win.setPosition(next.x, next.y);
}

function setPetGravity(value) {
  return queueConfigTask(async () => {
    const petGravity = normalizePetGravity(value);
    const next = { ...config.window, petGravity };
    await persistConfig({ ...config, window: next });
    config.window = next;
    for (const win of [mainWindow, chatWindow]) {
      if (win && !win.isDestroyed()) win.webContents.send('pet:gravity', petGravity);
    }
    return petGravity;
  });
}

async function applyPetControl(input) {
  const control = normalizePetControlInput(input);
  if (!control) throw new Error('桌宠设置无效');
  const { renderer, skin, gravity, scale, peek, toss } = control;
  if (skin || renderer) {
    const result = await applyCharacterSelection({ figure: FIGURE_ZENBOT, skin, zenbotRenderer: renderer });
    if (!result.ok) throw new Error('桌宠渲染器或配色不可用');
  }
  if (gravity !== undefined) await setPetGravity(gravity);
  if (scale !== undefined) await setPetScale({ scale });
  if (peek || toss) {
    if (!mainWindow || mainWindow.isDestroyed()) throw new Error('桌宠窗口未就绪');
    mainWindow.webContents.send('pet:control', { peek, toss });
  }
  runtime?.input({ type: 'pet.control' });
}

function setPetScale({ scale, delta } = {}) {
  return queueCharacterTask(async () => {
    const requested = typeof delta === 'number' && Number.isFinite(delta)
      ? config.window.petScale + Math.max(-0.2, Math.min(0.2, delta)) : scale;
    if (typeof requested !== 'number' || !Number.isFinite(requested)) throw new Error('无效人物大小');
    const nextScale = normalizePetScale(requested);
    const next = { ...config, window: { ...config.window, petScale: nextScale } };
    await persistConfig(next);
    config.window = next.window;
    if (mainWindow && !mainWindow.isDestroyed()) placeWindow(mainWindow);
    for (const win of [mainWindow, chatWindow]) if (win && !win.isDestroyed()) win.webContents.send('pet:scale', nextScale);
    return nextScale;
  });
}

async function openChat() {
  if (!server || !chat) return;
  if (chatWindow && !chatWindow.isDestroyed()) {
    positionChat(chatWindow);
    if (chatWindow.isMinimized()) chatWindow.restore();
    chatWindow.show();
    chatWindow.focus();
    return;
  }
  chatWindow = new BrowserWindow({
    title: 'Zenbot · 袖珍聊天', width: 352, height: 488,
    frame: false, transparent: true, resizable: false, maximizable: false,
    minimizable: false, fullscreenable: false, skipTaskbar: true,
    show: false, backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, '../preload/preload.cjs'),
      contextIsolation: true, nodeIntegration: false, sandbox: true,
    },
  });
  const win = chatWindow;
  win.setAlwaysOnTop(true, 'floating');
  positionChat(win);
  win.setMenuBarVisibility(false);
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event) => event.preventDefault());
  win.on('close', (event) => { if (!quitting) { event.preventDefault(); win.hide(); } });
  win.on('show', () => mainWindow?.webContents.send('pet:panel', { open: true }));
  win.on('hide', () => {
    win.webContents.send('companion:event', { method: 'ui/hidden', params: {} });
    mainWindow?.webContents.send('pet:panel', { open: false });
  });
  win.on('closed', () => { if (chatWindow === win) chatWindow = null; });
  win.once('ready-to-show', () => { win.show(); win.focus(); });
  const url = new URL('/chat.html', server.url);
  await win.loadURL(url.toString());
}

function fromPetWindow(event) {
  return event.sender === mainWindow?.webContents && event.senderFrame === event.sender.mainFrame;
}

function registerChat() {
  const loginOptions = { path: process.execPath, args: [app.getAppPath(), '--chat'] };
  chat = new CompanionService({
    userData: app.getPath('userData'),
    defaultCwd: app.getAppPath(),
    searchRoots: [path.join(app.getPath('documents'), 'ChatGPT'), app.getPath('desktop')],
    apiConfig: config.api,
    onPetControl: applyPetControl,
    onPetEvent: (event) => runtime?.input(event),
  });
  chat.on('event', (event) => {
    if (chatWindow && !chatWindow.isDestroyed()) chatWindow.webContents.send('companion:event', event);
  });
  session.defaultSession.setPermissionRequestHandler((contents, permission, callback, details) => {
    callback(permission === 'media' && contents === chatWindow?.webContents
      && !details.mediaTypes?.includes('video')
      && contents.getURL() === new URL('/chat.html', server.url).toString());
  });
  session.defaultSession.setPermissionCheckHandler((contents, permission, _origin, details) => permission === 'media'
    && details.mediaType !== 'video'
    && contents === chatWindow?.webContents);
  ipcMain.on('pet:open-chat', (event) => {
    if (fromPetWindow(event)) void openChat();
  });
  ipcMain.on('pet:anchor', (event, value) => {
    if (!fromPetWindow(event) || !value || ![value.x, value.y, value.width, value.height].every(Number.isFinite)) return;
    if (value.width <= 0 || value.height <= 0) return;
    petAnchor = value;
    if (chatWindow?.isVisible()) positionChat(chatWindow);
  });
  ipcMain.handle('pet:set-scale', (event, payload) => {
    if (![mainWindow?.webContents, chatWindow?.webContents].includes(event.sender) || event.senderFrame !== event.sender.mainFrame) throw new Error('无权修改人物大小');
    return setPetScale(payload);
  });
  const handlers = {
    bootstrap: async () => ({ ...await chat.bootstrap(), defaultCwd: app.getAppPath(),
      petGravity: config.window.petGravity,
      parachuteScreenGlance: config.privacy.parachuteScreenGlance,
      updatesAutoCheck: config.updates?.autoCheck !== false,
      appVersion,
      update: updater?.status() ?? null,
      petScale: config.window.petScale, startup: app.getLoginItemSettings(loginOptions).openAtLogin,
      chatScene: config.window.chatScene,
      pinned: chatWindow?.isAlwaysOnTop() ?? true, muted: config.window.chatMuted, api: apiPayload() }),
    'update-status': () => updater?.status() ?? null,
    'update-check': () => updater ? updater.check() : null,
    'update-download': () => {
      if (!updater) throw new Error('更新服务未就绪');
      return updater.download();
    },
    'update-install': () => {
      if (!updater) throw new Error('更新服务未就绪');
      return updater.install();
    },
    'update-open-release': async (payload) => {
      const target = typeof payload?.url === 'string' && payload.url ? payload.url : (updater?.status()?.releaseUrl || RELEASES_PAGE_URL);
      if (!isAllowedReleaseUrl(target)) throw new Error('不允许打开该发布页链接');
      await shell.openExternal(target);
      return { ok: true };
    },
    connect: (payload) => chat.connect(payload),
    disconnect: () => chat.disconnect(),
    'api-settings': (patch) => queueConfigTask(async () => {
      if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new Error('无效 API 设置');
      const merged = { ...config.api, ...patch };
      if (!Object.prototype.hasOwnProperty.call(patch, 'apiKey')) {
        merged.apiKey = inheritedApiKey(config.api, patch);
      }
      const next = normalizeProviderApiConfig(merged);
      if (config.api.keyEncrypted && !next.apiKey && config.api.preset === next.preset && config.api.baseUrl === next.baseUrl) {
        throw new Error('无法读取已保存的密钥，请重新填写后保存');
      }
      await persistConfig({ ...config, api: next });
      glanceRequest?.abort();
      config.api = next;
      const result = await chat.setApiConfig(next);
      notifyParachute();
      return { ...result, api: apiPayload() };
    }),
    'api-test': (patch) => chat.testApi(patch),
    'api-models': (patch) => chat.fetchApiModels(patch),
    'open-external': async (payload) => {
      const url = payload?.url;
      if (!isAllowedExternalUrl(url)) throw new Error('不允许打开该外部链接');
      await shell.openExternal(url);
    },
    'memory-clear': () => chat.clearMemory(),
    'search-workspaces': ({ query }) => chat.workspaces.search(query),
    'use-workspace': async ({ path: directory }) => {
      const item = await chat.workspaces.use(directory);
      activeProjectId = item.id;
      notifyParachute();
      return item;
    },
    hide: () => chatWindow?.hide(),
    threads: (payload) => {
      if (payload.projectId && payload.projectId !== activeProjectId) {
        activeProjectId = payload.projectId;
        notifyParachute();
      }
      return chat.threads(payload);
    },
    read: (payload) => chat.read(payload),
    select: async ({ threadId }) => {
      await chat.select(threadId);
      runtime?.adapter?.stop?.();
      runtime?.input({ type: 'session.selected', session: threadId });
      if (threadId) {
        runtime?.input({ type: 'session.attached', session: threadId });
        if (chat.active.has(threadId)) runtime?.input({ type: 'turn.started' });
      }
    },
    create: ({ projectId, cwd, model }) => chat.create({ projectId, cwd, model }),
    send: (payload) => chat.send(payload),
    interrupt: (payload) => chat.interrupt(payload),
    answer: (payload) => chat.answer(payload),
    'choose-folder': async () => {
      const result = await dialog.showOpenDialog(chatWindow, { properties: ['openDirectory'], title: '选择项目文件夹' });
      return result.canceled ? null : result.filePaths[0];
    },
    'choose-images': async () => {
      const result = await dialog.showOpenDialog(chatWindow, {
        properties: ['openFile', 'multiSelections'], title: '添加图片',
        filters: [{ name: '图片', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif'] }],
      });
      if (result.canceled) return [];
      if (result.filePaths.length > 8) throw new Error('每次最多添加 8 张图片');
      const imported = [];
      try {
        for (const file of result.filePaths) imported.push(await chat.importImage(file));
        return imported;
      } catch (error) {
        for (const record of imported) await chat.removeAttachment(record.id);
        throw error;
      }
    },
    'import-attachment': (payload) => chat.importBytes(payload),
    'remove-attachment': ({ id }) => chat.removeAttachment(id),
    transcribe: ({ id }) => chat.transcribe(id),
    settings: async (payload) => {
      const { petGravity, pinned, startup, muted, chatScene, parachuteScreenGlance, updatesAutoCheck } = payload && typeof payload === 'object' ? payload : {};
      if (typeof updatesAutoCheck === 'boolean') {
        await queueConfigTask(async () => {
          const updates = { ...(config.updates ?? {}), autoCheck: updatesAutoCheck };
          await persistConfig({ ...config, updates });
          config.updates = updates;
        });
      }
      if (typeof parachuteScreenGlance === 'boolean') {
        if (!parachuteScreenGlance) {
          disablingGlance = true;
          glanceRequest?.abort();
        }
        try {
          await queueConfigTask(async () => {
            const privacy = { ...config.privacy, parachuteScreenGlance };
            await persistConfig({ ...config, privacy });
            config.privacy = privacy;
            notifyParachute();
          });
        } finally {
          if (!parachuteScreenGlance) disablingGlance = false;
        }
      }
      if (typeof petGravity === 'number') await setPetGravity(petGravity);
      if (typeof muted === 'boolean' || typeof chatScene === 'string') await queueConfigTask(async () => {
        const next = { ...config.window };
        if (typeof muted === 'boolean') next.chatMuted = muted;
        if (typeof chatScene === 'string') next.chatScene = normalizeChatScene(chatScene);
        await persistConfig({ ...config, window: next });
        config.window = next;
      });
      if (typeof pinned === 'boolean') chatWindow?.setAlwaysOnTop(pinned);
      if (typeof startup === 'boolean') app.setLoginItemSettings({
        ...loginOptions, openAtLogin: startup, name: 'ZenbotCodexPet',
      });
      return { petGravity: config.window.petGravity, chatScene: config.window.chatScene, parachuteScreenGlance: config.privacy.parachuteScreenGlance,
        updatesAutoCheck: config.updates?.autoCheck !== false,
        pinned: chatWindow?.isAlwaysOnTop() ?? false, startup: app.getLoginItemSettings(loginOptions).openAtLogin };
    },
  };
  for (const [name, handler] of Object.entries(handlers)) ipcMain.handle(`companion:${name}`, async (event, payload = {}) => {
    if (event.sender !== chatWindow?.webContents || event.senderFrame !== chatWindow.webContents.mainFrame) {
      return { ok: false, error: '此窗口无权访问会话' };
    }
    try { return { ok: true, data: await handler(payload) }; }
    catch (error) {
      const threadId = typeof payload?.threadId === 'string' ? payload.threadId : null;
      const uncertain = threadId && chat.isUncertain(threadId);
      return {
        ok: false,
        error: String(error.message ?? error),
        code: error.code,
        ...(uncertain ? { uncertain: true, threadId } : {}),
      };
    }
  });
}

function queueConfigTask(task) {
  if (shuttingDown) return Promise.reject(new Error('应用正在退出，配置未保存'));
  const run = configQueue.then(task, task);
  configQueue = run.catch(() => {});
  return run;
}

function queueCharacterTask(task) {
  return queueConfigTask(task);
}

function applyCharacterSelection(patch = {}, { persist = true } = {}) {
  return queueCharacterTask(async () => {
    const previous = characterState;
    try {
      const figure = patch.figure ?? previous.figure;
      if (figure !== FIGURE_ZENBOT) {
        throw new Error(`unknown figure "${figure}"`);
      }
      const preferred = patch.zenbotRenderer ?? previous.zenbotRenderer;
      if (!['rig','sprite','auto'].includes(preferred) || !resolveZenbotRenderer(preferred) ||
          (patch.zenbotRenderer && preferred !== 'auto' && resolveZenbotRenderer(preferred) !== preferred)) {
        throw new Error('requested renderer is unavailable');
      }
      const skin = typeof patch.skin === 'string' ? patch.skin : previous.skin;
      const next = characterFrom(figure, skin, previous.calibration, preferred);

      if (persist) {
        const nextSkins = {
          ...(config.character?.skins ?? {}),
          [next.figure]: next.skin,
        };
        const nextConfig = {
          ...config,
          character: {
            figure: next.figure,
            skin: next.skin,
            skins: nextSkins,
            // Skin-only changes must not persist a temporary CLI override.
            zenbotRenderer: patch.zenbotRenderer ?? config.character.zenbotRenderer,
            calibration: normalizeCalibration(next.calibration),
          },
        };
        await persistConfig(nextConfig);
        config.character = nextConfig.character;
      }

      characterState = next;
      rebuildTrayMenu();
      sendCharacter(patch.zenbotRenderer != null);
      return { ok: true, character: characterEvent() };
    } catch (error) {
      console.error('[codex-pet] character selection failed; restored previous state', error);
      characterState = previous;
      rebuildTrayMenu();
      return { ok: false, error: String(error?.message ?? error) };
    }
  });
}

function cycleSkin() {
  const skins = currentSkins();
  if (!skins.length) return;
  const index = skins.findIndex((skin) => skin.id === characterState.skin);
  const next = skins[(index + 1) % skins.length];
  void applyCharacterSelection({ figure: FIGURE_ZENBOT, skin: next.id });
}

function calibrationPayload(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const { x, y, scale } = value;
  if (![x, y, scale].every((number) => typeof number === 'number' && Number.isFinite(number))) {
    return null;
  }
  if (scale <= 0) return null;
  return normalizeCalibration({ x, y, scale });
}

function persistCalibration(value) {
  return queueCharacterTask(async () => {
    const calibration = calibrationPayload(value);
    if (!calibration) throw new Error('invalid calibration payload');

    const persisted = normalizeCharacterConfig(config.character);
    const nextConfig = {
      ...config,
      character: { ...persisted, calibration },
    };
    await persistConfig(nextConfig);
    config.character = nextConfig.character;
    characterState = { ...characterState, calibration };
    return calibration;
  });
}

async function boot() {
  try {
    const pkg = JSON.parse(await fs.readFile(path.join(__dirname, '../../package.json'), 'utf8'));
    if (typeof pkg?.version === 'string' && pkg.version.trim()) appVersion = pkg.version.trim();
  } catch {
    appVersion = app.getVersion() || '0.1.0';
  }
  config = await decryptStoredApiKey(await loadConfig(app.getPath('userData'), { storage: safeStorage }));
  updater = new AppUpdater({
    currentVersion: appVersion,
    userData: app.getPath('userData'),
    execPath: process.execPath,
    appPath: app.getAppPath(),
    onQuitForUpdate: () => app.quit(),
    showItemInFolder: (target) => shell.showItemInFolder(target),
  });
  updater.on('status', (status) => {
    if (chatWindow && !chatWindow.isDestroyed()) {
      chatWindow.webContents.send('companion:event', { method: 'update/status', params: status });
    }
    rebuildTrayMenu();
  });
  if (!config.companion.firstMetAt) {
    config.companion.firstMetAt = new Date().toISOString();
    await persistConfig(config).catch(() => console.warn('[codex-pet] 无法保存首次相识日期'));
  }
  if (VOICE) config.voice.enabled = true;
  await Promise.all([loadZenbotRigCatalog(), loadZenbotSpriteCatalog()]);
  characterState = initialCharacter();

  server = await startStaticServer(RENDERER_ROOT, {
    mounts: {
      '/characters/zenbot/rig/': path.join(ZENBOT_ROOT, 'rig'),
      '/characters/zenbot/': ZENBOT_ROOT,
    },
  });
  mainWindow = createWindow();
  const refreshDisplays = () => {
    const prevId = stageDisplayId;
    const active = stageDisplay();
    if (active?.id !== prevId) chatSide = null;
    if (petAnchor && active?.workArea) {
      petAnchor = clampAnchorToWorkArea(petAnchor, active.workArea);
    }
    if (mainWindow && !mainWindow.isDestroyed()) placeWindow(mainWindow);
    sendDisplays();
    if (chatWindow && !chatWindow.isDestroyed()) positionChat(chatWindow);
    rebuildTrayMenu();
  };
  screen.on('display-added', refreshDisplays);
  screen.on('display-removed', refreshDisplays);
  screen.on('display-metrics-changed', refreshDisplays);

  runtime = new PetRuntime({
    config,
    mock: MOCK,
  });
  runtime.on('update', (update) => {
    latestUpdate = update;
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('pet:update', update);
  });
  if (!ACCEPTANCE) runtime.start();
  registerChat();

  voice = new VoiceService({
    config: config.voice,
    keywordsFile: config.voice.keywordsFile || path.join(__dirname, '../../assets/keywords.txt'),
    onKeyword: (keyword) => runtime?.input({ type: 'voice.wake', keyword }),
    onCommand: (text) => runtime?.input({ type: 'voice.command', text }),
  });
  voice.on('status', (status) => {
    const detail = status.detail ? ` (${status.detail})` : '';
    console.log(`[codex-pet] voice: ${status.state} — ${status.message}${detail}`);
  });
  if (config.voice?.enabled) voice.start();

  ipcMain.handle('pet:parachute-meta', async event => {
    if (!fromPetWindow(event)) return null;
    await chat.workspaces.ready;
    return parachuteMeta();
  });
  ipcMain.handle('pet:screen-glance', event => fromPetWindow(event)
    ? screenGlance() : { ok: false, reason: 'disabled' });

  ipcMain.on('pet:hit', (event, hit) => {
    if (!fromPetWindow(event)) return;
    if (!mainWindow || SCREENSHOT || ACCEPTANCE) return;
    const next = Boolean(hit);
    if (next === lastHit) return;
    lastHit = next;
    mainWindow.setIgnoreMouseEvents(!next, { forward: true });
  });
  ipcMain.on('pet:input', (event, payload) => {
    if (!fromPetWindow(event)) return;
    if (payload && typeof payload.type === 'string') runtime?.input(payload);
  });
  ipcMain.on('pet:menu', (event) => { if (fromPetWindow(event)) showMenu(); });
  ipcMain.on('pet:quit', (event) => { if (fromPetWindow(event)) app.quit(); });
  ipcMain.handle('pet:config', (event) => {
    if (!fromPetWindow(event)) throw new Error('无权读取桌宠配置');
    return publicConfig(config);
  });
  ipcMain.handle('pet:select-character', (event, patch) => {
    if (!fromPetWindow(event)) throw new Error('无权切换人物');
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return { ok: false };
    return applyCharacterSelection({ figure: patch.figure, skin: patch.skin, zenbotRenderer: patch.zenbotRenderer });
  });
  ipcMain.handle('pet:save-calibration', async (event, calibration) => {
    if (!fromPetWindow(event)) throw new Error('无权修改人物校准');
    try {
      return await persistCalibration(calibration);
    } catch (error) {
      console.error('[codex-pet] calibration save failed', error);
      throw new Error('calibration save failed');
    }
  });

  const url = new URL(server.url);
  url.pathname = '/index.html';
  url.searchParams.set('figure', characterState.figure);
  url.searchParams.set('skin', characterState.skin);
  url.searchParams.set('petGravity', String(config.window.petGravity));
  url.searchParams.set('characterBase', ZENBOT_BASE_URL);
  url.searchParams.set('zenbotRenderer', characterState.zenbotRenderer);
  url.searchParams.set('calibrate', CALIBRATE ? '1' : '0');
  url.searchParams.set('calibration', JSON.stringify(characterState.calibration));
  url.searchParams.set('petScale', String(config.window.petScale));
  if (SCREENSHOT || ACCEPTANCE) url.searchParams.set('preview', '1');
  if (ACCEPTANCE) url.searchParams.set('acceptance', '1');
  if (PREVIEW_WORD) {
    url.searchParams.set('previewWord', PREVIEW_WORD);
    url.searchParams.set(
      'previewWordAt',
      '1200',
    );
  }
  await mainWindow.loadURL(url.toString());

  createTray();
  if (args.has('--chat')) await openChat();
  if (config.updates?.autoCheck !== false && !SCREENSHOT && !ACCEPTANCE && !MOCK && process.env.ZENBOT_NO_AUTO_UPDATE !== '1') {
    updateCheckTimer = setTimeout(() => {
      updateCheckTimer = null;
      void updater?.check();
    }, 8000);
  }

  globalShortcut.register('CommandOrControl+Alt+Space', () => {
    runtime?.input({ type: 'voice.wake', keyword: 'hotkey' });
  });
  globalShortcut.register('CommandOrControl+Alt+S', cycleSkin);
  globalShortcut.register('CommandOrControl+Alt+C', () => { void openChat(); });
  globalShortcut.register('CommandOrControl+Alt+P', () => {
    if (!mainWindow) return;
    mainWindow.isVisible() ? mainWindow.hide() : mainWindow.showInactive();
  });
  globalShortcut.register('CommandOrControl+Alt+Q', () => app.quit());
}

if (gotLock) app.whenReady().then(boot).catch((error) => {
  console.error('[codex-pet] failed to start', error);
  app.quit();
});

async function settleShutdownTask(label, task) {
  try {
    await task();
  } catch (error) {
    console.error(`[codex-pet] ${label} cleanup failed`, error);
  }
}

function stopLocalServices() {
  globalShortcut.unregisterAll();
  if (updateCheckTimer) {
    clearTimeout(updateCheckTimer);
    updateCheckTimer = null;
  }
  updater?.cleanup();
  runtime?.stop();
  voice?.stop();
  if (tray && !tray.isDestroyed()) tray.destroy();
  tray = null;
}

function beginShutdown(event) {
  if (shutdownComplete) return;
  event.preventDefault();
  if (shuttingDown) return;
  shuttingDown = true;
  quitting = true;
  stopLocalServices();

  let timer = null;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => {
      console.error(`[codex-pet] shutdown exceeded ${SHUTDOWN_TIMEOUT_MS}ms; exiting`);
      resolve('timeout');
    }, SHUTDOWN_TIMEOUT_MS);
  });
  const cleanup = Promise.all([
    settleShutdownTask('config', () => Promise.resolve(configQueue)),
    settleShutdownTask('conversation', () => chat?.cleanup?.()),
    settleShutdownTask('static server', () => server?.close?.()),
  ]);
  shutdownPromise = Promise.race([cleanup, timeout]).finally(() => {
    if (timer) clearTimeout(timer);
    shutdownComplete = true;
    app.quit();
  });
}

app.on('before-quit', beginShutdown);
app.on('will-quit', () => {
  if (!shutdownComplete) {
    console.error('[codex-pet] will-quit reached before asynchronous cleanup completed');
  }
  stopLocalServices();
});

app.on('window-all-closed', () => {
  if (!tray || SCREENSHOT) app.quit();
});
