import test from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import { PET_ACTIONS } from '../src/core/pet-capabilities.js';
import {
  buildFigureItems,
  buildMenuModel,
  buildSkinItems,
  skinListFromManifest,
} from '../src/main/menu-model.js';

const skins = [
  { id: 'muse', label: '星音', accent: '#ff6b9d', eye: '#ffd166' },
  { id: 'casual', label: '便装', accent: '#5aaef0' },
  { id: 'formal', label: '礼服', accent: '#c084fc' },
  { id: 'school', label: '校服', accent: '#34d399' },
  { id: 'winter', label: '冬装', accent: '#93c5fd' },
  { id: 'summer', label: '夏装', accent: '#fbbf24' },
  { id: 'festival', label: '节日', accent: '#fb7185' },
  { id: 'sleep', label: '睡衣', accent: '#a78bfa' },
  { id: 'lounge', label: '居家', accent: '#f97316' },
];

test('the motion menu dispatches all 17 pet actions, including dance', () => {
  const played = [];
  const menu = buildMenuModel({ onMotion: word => played.push(word) });
  const actions = menu.find(item => item.id === 'motion').submenu;
  assert.equal(actions.find(item => item.id === 'dance').label, '跳舞');
  for (const item of actions) item.click();
  assert.deepEqual(played.sort(), [...PET_ACTIONS].sort());
});

test('nine skins keep manifest order and labels', () => {
  const items = buildSkinItems({ figure: 'xingyin', skin: 'muse', skins });
  assert.equal(items.length, 9);
  assert.deepEqual(items.map((item) => item.id), skins.map((skin) => skin.id));
  assert.deepEqual(items.map((item) => item.label), skins.map((skin) => skin.label));
});

test('only the current xingyin skin is radio checked', () => {
  const star = buildSkinItems({ figure: 'xingyin', skin: 'winter', skins });
  assert.equal(star.filter((item) => item.checked).length, 1);
  assert.equal(star.find((item) => item.checked).id, 'winter');
  const terminal = buildSkinItems({ figure: 'terminal-bot', skin: 'winter', skins });
  assert.equal(terminal.some((item) => item.checked), false);
});

test('character menu offers zenbot skins and only the zenbot figure', () => {
  let selectedSkin = null;
  let selectedFigure = null;
  const menu = buildMenuModel({
    visible: true,
    figure: 'zenbot',
    skin: 'formal',
    skins,
    manifestReady: true,
    onSelectSkin: (id) => { selectedSkin = id; },
    onSelectFigure: (figure) => { selectedFigure = figure; },
  });
  const skinMenu = menu.find((item) => item.id === 'change-skin');
  const figureMenu = menu.find((item) => item.id === 'change-figure');
  assert.equal(skinMenu.label, 'zenbot 配色 / 服装');
  assert.equal(skinMenu.submenu.find((item) => item.checked).id, 'formal');
  assert.equal(figureMenu.submenu.find((item) => item.checked).id, 'zenbot');
  skinMenu.submenu[1].click();
  figureMenu.submenu.find((item) => item.id === 'zenbot').click();
  assert.equal(selectedSkin, 'casual');
  assert.equal(selectedFigure, 'zenbot');
});

test('display menu appears only with multiple displays and marks the active one', () => {
  let selected = null;
  const menu = buildMenuModel({
    displays: [
      { id: 1, label: '显示器 1（主）', checked: true },
      { id: 2, label: '显示器 2', checked: false },
    ],
    onSelectDisplay: (id) => { selected = id; },
  });
  const displayMenu = menu.find((item) => item.id === 'display');
  assert.equal(displayMenu.submenu.length, 2);
  assert.equal(displayMenu.submenu.find((item) => item.checked).id, '1');
  displayMenu.submenu[1].click();
  assert.equal(selected, 2);
  const single = buildMenuModel({ displays: [{ id: 1, label: '显示器 1', checked: true }] });
  assert.equal(single.some((item) => item.id === 'display'), false);
});

test('zenbot is offered as a figure and is disabled without its manifest', () => {
  const available = buildFigureItems({ figure: 'zenbot', zenbotAvailable: true });
  assert.deepEqual(available.map((item) => item.id), ['zenbot']);
  assert.equal(available.find((item) => item.checked).id, 'zenbot');
  assert.equal(available.find((item) => item.id === 'zenbot').enabled, true);

  const missing = buildFigureItems({ figure: 'xingyin', zenbotAvailable: false });
  assert.equal(missing.find((item) => item.id === 'zenbot').enabled, false);
});

test('Zenbot renderer radio menu tracks selection and available catalogs', () => {
  let selected;
  const menu = buildMenuModel({ figure: 'zenbot', zenbotRenderer: 'sprite', zenbotRigAvailable: true,
    zenbotSpriteAvailable: true, onSelectZenbotRenderer: id => { selected = id; } });
  const engines = menu.find(entry => entry.id === 'change-zenbot-renderer').submenu;
  assert.deepEqual(engines.map(item => item.id), ['rig', 'sprite', 'auto']);
  assert.deepEqual(engines.map(item => item.checked), [false, true, false]);
  engines[0].click();
  assert.equal(selected, 'rig');
});

test('legacy figures and skins are absent from selectable menus', () => {
  for (const figure of ['xingyin', 'terminal-bot', 'whale']) {
    const menu = buildMenuModel({ figure, skins, manifestReady: true });
    assert.equal(menu.some((item) => item.id === 'change-skin'), false);
    assert.deepEqual(menu.find((item) => item.id === 'change-figure').submenu.map((item) => item.id), ['zenbot']);
  }
  const zenbotMenu = buildMenuModel({ figure: 'zenbot', skins, manifestReady: true });
  assert.equal(zenbotMenu.find((item) => item.id === 'change-skin')?.label, 'zenbot 配色 / 服装');
});

test('skin menu is omitted without a valid manifest', () => {
  const menu = buildMenuModel({ figure: 'terminal-bot', skins, manifestReady: false });
  assert.equal(menu.some((item) => item.id === 'change-skin'), false);
  assert.equal(menu.some((item) => item.id === 'change-figure'), true);
});

test('manifest skin metadata supplies stable ids and labels', () => {
  const manifest = {
    skins: {
      muse: { name: '默认星音', color: '#ff6b9d' },
      casual: { displayName: '便装', theme: { accent: '#5aaef0', eye: '#fff' } },
    },
  };
  const getSkin = (source, id) => source.skins[id];
  const list = skinListFromManifest(manifest, getSkin);
  assert.deepEqual(list, [
    { id: 'muse', label: '默认星音', accent: '#ff6b9d', eye: '#ff6b9d' },
    { id: 'casual', label: '便装', accent: '#5aaef0', eye: '#fff' },
  ]);
});

test('the xingyin manifest exposes the expected nine ordered skins', async () => {
  const raw = JSON.parse(await fs.readFile(
    new URL('../assets/characters/xingyin/manifest.json', import.meta.url),
    'utf8',
  ));
  const list = skinListFromManifest(
    raw,
    (manifest, id) => manifest.skins.find((skin) => skin.id === id),
  );
  assert.deepEqual(list.map((skin) => [skin.id, skin.label]), [
    ['muse', '星音'],
    ['amber-scholar', '琥珀学者'],
    ['azure-fan', '青扇'],
    ['ink-fox', '墨狐'],
    ['ivory-dragon', '象牙龙'],
    ['moon-piano', '月琴'],
    ['noir-gold', '夜金'],
    ['ocean-maid', '海之女仆'],
    ['violet-stars', '紫星'],
  ]);
});

test('both renderers expose the same seven selectable Zenbot colors', async () => {
  const { ZENBOT_SPRITE_SKINS } = await import('../src/renderer/characters/zenbot-manifest.js');
  const { listZenbotRigSkins } = await import('../src/renderer/characters/zenbot-rig-manifest.js');
  const rig = JSON.parse(await fs.readFile(new URL('../assets/characters/zenbot/rig/manifest.json', import.meta.url)));
  for (const zenbotRenderer of ['rig', 'sprite']) {
    let color;
    const menu = buildMenuModel({
      figure: 'zenbot', skin: 'qwen-default', zenbotRenderer,
      zenbotRigAvailable: zenbotRenderer === 'rig', zenbotSpriteAvailable: zenbotRenderer === 'sprite',
      skins: zenbotRenderer === 'rig' ? listZenbotRigSkins(rig) : ZENBOT_SPRITE_SKINS,
      onSelectSkin: id => { color = id; },
    });
    const items = menu.find(item => item.id === 'change-skin').submenu;
    assert.equal(items.length, 7);
    assert.deepEqual(items.map(item => item.id).sort(), ZENBOT_SPRITE_SKINS.map(skin => skin.id).sort());
    assert.deepEqual(items.filter(item => item.checked).map(item => item.id), ['qwen-default']);
    items[0].click();
    assert.equal(color, items[0].id);
  }
});
