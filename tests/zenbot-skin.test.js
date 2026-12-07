import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  validateZenbotRigManifest,
  listZenbotRigSkins,
  resolveZenbotRigSkin,
  resolveZenbotRigAssetFile,
} from '../src/renderer/characters/zenbot-rig-manifest.js';
import { createZenbotRigFigure } from '../src/renderer/figures/zenbot-rig.js';
import { normalizeCharacterConfig } from '../src/main/config.js';
import { buildMenuModel, FIGURE_ZENBOT, FIGURE_WHALE } from '../src/main/menu-model.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const RIG_ROOT = path.join(ROOT, 'assets/characters/zenbot/rig');
const RIG_MANIFEST_PATH = path.join(RIG_ROOT, 'manifest.json');

function createMockSurface() {
  let uploadedTextures = 0;
  const gl = {
    VERTEX_SHADER: 0x8b31,
    FRAGMENT_SHADER: 0x8b30,
    COMPILE_STATUS: 0x8b81,
    LINK_STATUS: 0x8b82,
    TEXTURE_2D: 0x0de1,
    RGBA: 0x1908,
    UNSIGNED_BYTE: 0x1401,
    TEXTURE_MIN_FILTER: 0x2801,
    TEXTURE_MAG_FILTER: 0x2800,
    TEXTURE_WRAP_S: 0x2802,
    TEXTURE_WRAP_T: 0x2803,
    LINEAR: 0x2601,
    LINEAR_MIPMAP_LINEAR: 0x2703,
    CLAMP_TO_EDGE: 0x812f,
    UNPACK_PREMULTIPLY_ALPHA_WEBGL: 0x9241,
    ARRAY_BUFFER: 0x8892,
    ELEMENT_ARRAY_BUFFER: 0x8893,
    DYNAMIC_DRAW: 0x88e8,
    STATIC_DRAW: 0x88e4,
    COLOR_BUFFER_BIT: 0x4000,
    BLEND: 0x0be2,
    ONE: 1,
    ONE_MINUS_SRC_ALPHA: 0x0303,
    DST_COLOR: 0x0306,
    ZERO: 0,
    FLOAT: 0x1406,
    TRIANGLES: 0x0004,
    UNSIGNED_SHORT: 0x1403,
    TEXTURE0: 0x84c0,
    TEXTURE1: 0x84c1,
    createShader: () => ({}),
    shaderSource: () => {},
    compileShader: () => {},
    getShaderParameter: () => true,
    getShaderInfoLog: () => '',
    createProgram: () => ({}),
    attachShader: () => {},
    linkProgram: () => {},
    getProgramParameter: () => true,
    getProgramInfoLog: () => '',
    getAttribLocation: (_p, n) => (n === 'aPos' ? 0 : 1),
    getUniformLocation: (_p, n) => ({ n }),
    createBuffer: () => ({}),
    bindBuffer: () => {},
    bufferData: () => {},
    bufferSubData: () => {},
    enableVertexAttribArray: () => {},
    vertexAttribPointer: () => {},
    createTexture: () => ({}),
    bindTexture: () => {},
    pixelStorei: () => {},
    texImage2D: () => { uploadedTextures += 1; },
    generateMipmap: () => {},
    texParameteri: () => {},
    activeTexture: () => {},
    viewport: () => {},
    clearColor: () => {},
    clear: () => {},
    useProgram: () => {},
    enable: () => {},
    blendFunc: () => {},
    blendFuncSeparate: () => {},
    uniform4f: () => {},
    uniform1i: () => {},
    uniform1f: () => {},
    drawElements: () => {},
    deleteTexture: () => {},
    deleteBuffer: () => {},
    deleteProgram: () => {},
    deleteShader: () => {},
    isContextLost: () => false,
    getExtension: () => null,
  };

  function makeNode(tag) {
    const attrs = new Map();
    const node = {
      tagName: tag,
      style: {},
      parentNode: null,
      children: [],
      setAttribute(k, v) { attrs.set(k, String(v)); },
      getAttribute(k) { return attrs.get(k) ?? null; },
      removeAttribute(k) { attrs.delete(k); },
      append(...items) { this.children.push(...items); },
      replaceChildren() { this.children.length = 0; },
      remove() {},
    };
    if (tag === 'canvas') {
      node.width = 0;
      node.height = 0;
      node.getContext = (kind) => (kind === 'webgl2' || kind === 'webgl' ? gl : null);
      node.addEventListener = () => {};
      node.removeEventListener = () => {};
    }
    if (tag === 'img') {
      node.naturalWidth = 64;
      node.naturalHeight = 64;
      node.width = 64;
      node.height = 64;
      node.decode = () => Promise.resolve();
    }
    return node;
  }

  return {
    document: {
      createElementNS: (_ns, tag) => makeNode(tag),
      createElement: (tag) => makeNode(tag),
    },
    petG: makeNode('g'),
    get uploadedTextures() { return uploadedTextures; },
  };
}

test('zenbot rig manifest validates dual-axis schemes/outfits and rejects unsafe scheme dirs', () => {
  const raw = JSON.parse(fs.readFileSync(RIG_MANIFEST_PATH, 'utf8'));
  const manifest = validateZenbotRigManifest(raw);
  const skins = listZenbotRigSkins(manifest);
  assert.ok(skins.length >= 7, `expected at least 7 zenbot skins, got ${skins.length}`);
  assert.equal(skins[0].id, 'aurora-default');

  const resolved = resolveZenbotRigSkin('crimson-default', manifest);
  assert.equal(resolved.id, 'crimson-default');
  assert.equal(resolved.accent, '#FF2E55');
  assert.equal(resolveZenbotRigAssetFile('parts/sit-full.png', resolved, 'sit_full'), 'schemes/crimson/parts/sit-full.png');

  const bareScheme = resolveZenbotRigSkin('qwen', manifest);
  assert.equal(bareScheme.id, 'qwen-default');

  const fallback = resolveZenbotRigSkin('unknown-skin', manifest);
  assert.equal(fallback.id, 'aurora-default');

  const badManifest = structuredClone(raw);
  badManifest.schemes = [{ id: 'evil', label: 'Bad', accent: '#112233', dir: '../escape' }];
  assert.throws(() => validateZenbotRigManifest(badManifest), /unsafe|parent path/i);
});

test('zenbot rig hot-switches skins 50 times in place without recreating WebGL context', async () => {
  const raw = JSON.parse(fs.readFileSync(RIG_MANIFEST_PATH, 'utf8'));
  const surface = createMockSurface();
  const rig = await createZenbotRigFigure({
    document: surface.document,
    manifest: raw,
    loadReferenceManifest: false,
    skin: 'aurora-default',
  });
  assert.equal(rig.skin, 'aurora-default');
  rig.draw(surface.petG, 'neutral', { mode: 'idle', t: 0.1 });

  const skinIds = rig.skins.map((s) => s.id);
  for (let i = 0; i < 50; i += 1) {
    const target = skinIds[i % skinIds.length];
    const ok = await rig.setSkin(target);
    assert.equal(ok, true);
    assert.equal(rig.skin, target);
  }
  assert.equal(rig.state, 'ready');
  assert.ok(surface.uploadedTextures > 20);
  rig.dispose();
});

test('character config isolates zenbot and whale skins and menu exposes zenbot skin submenu', () => {
  const cfg = normalizeCharacterConfig({
    figure: 'zenbot',
    skin: 'crimson-default',
    skins: { zenbot: 'crimson-default', whale: 'qwen-cape' },
  });
  assert.equal(cfg.skins.zenbot, 'crimson-default');
  assert.equal(cfg.skins.whale, 'qwen-cape');

  const zenbotMenu = buildMenuModel({
    figure: FIGURE_ZENBOT,
    skin: 'crimson-default',
    manifestReady: true,
    skins: [
      { id: 'aurora-default', label: '原版（极光蓝）', accent: '#4D9CFF' },
      { id: 'crimson-default', label: '绯红 Neon', accent: '#FF2E55' },
    ],
  });
  const skinItem = zenbotMenu.find((item) => item.id === 'change-skin');
  assert.ok(skinItem, 'zenbot menu should include change-skin submenu');
  assert.equal(skinItem.label, 'zenbot 配色 / 服装');
  assert.equal(skinItem.submenu.find((s) => s.id === 'crimson-default')?.checked, true);

  const whaleMenu = buildMenuModel({
    figure: FIGURE_WHALE,
    skin: 'qwen-cape',
    manifestReady: true,
    skins: [{ id: 'qwen-cape', label: '紫 · 披风', accent: '#7F69F0' }],
  });
  assert.equal(whaleMenu.find((item) => item.id === 'change-skin')?.label, '鲸鱼娘配色 / 服装');
});
