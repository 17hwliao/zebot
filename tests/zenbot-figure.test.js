import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ZENBOT_GESTURES,
  ZENBOT_PARTICLES,
  chooseZenbotExpression,
  chooseZenbotMotion,
  createZenbotFigure,
} from '../src/renderer/figures/zenbot.js';

test('zenbot figure module imports in Node and exposes its pure selectors', () => {
  assert.equal(typeof chooseZenbotExpression, 'function');
  assert.equal(typeof chooseZenbotMotion, 'function');
  assert.equal(typeof createZenbotFigure, 'function');
  assert.equal(typeof globalThis.document, 'undefined');
  assert.deepEqual(ZENBOT_GESTURES, ['nod', 'shake', 'spin', 'wave', 'bow', 'shiver', 'flap']);
  assert.deepEqual(ZENBOT_PARTICLES, {
    heart: false,
    z: false,
    tear: false,
    note: false,
  });
});

test('expressions follow the kit face names and manifest aliases', () => {
  const aliases = {
    listening: 'neutral',
    sleep: 'sleepy',
    content: 'happy',
    waking: 'sleepy',
    dragged: 'scared',
  };
  assert.equal(chooseZenbotExpression('happy', aliases), 'happy');
  assert.equal(chooseZenbotExpression('listening', aliases), 'neutral');
  assert.equal(chooseZenbotExpression('sleep', aliases), 'sleepy');
  assert.equal(chooseZenbotExpression('waking', aliases), 'sleepy');
  assert.equal(chooseZenbotExpression('dragged', aliases), 'scared');
  assert.equal(chooseZenbotExpression('not-a-face', aliases), 'neutral');
  assert.equal(chooseZenbotExpression(undefined, aliases), 'neutral');
});

test('gestures win over the current body mode', () => {
  for (const kind of ZENBOT_GESTURES) {
    assert.equal(chooseZenbotMotion({ mode: 'walk', gesture: { kind, k: 0.4 } }), kind);
  }
});

test('body modes map to the matching zenbot keyframe', () => {
  assert.equal(chooseZenbotMotion({ mode: 'walk' }), 'walk');
  assert.equal(chooseZenbotMotion({ mode: 'run' }), 'run');
  assert.equal(chooseZenbotMotion({ mode: 'look' }), 'look');
  assert.equal(chooseZenbotMotion({ mode: 'sit' }), 'sit');
  assert.equal(chooseZenbotMotion({ mode: 'sleep' }), 'sleep');
  assert.equal(chooseZenbotMotion({ mode: 'dizzy' }), 'dizzy');
  assert.equal(chooseZenbotMotion({ mode: 'dance' }), 'dance');
  assert.equal(chooseZenbotMotion({ mode: 'air' }), 'jump');
  assert.equal(chooseZenbotMotion({ mode: 'wake' }), 'stand');
  assert.equal(chooseZenbotMotion({ mode: 'idle' }), null);
});

test('crouch distinguishes a full jump from a small hop by jump speed', () => {
  assert.equal(chooseZenbotMotion({ mode: 'crouch', jumpV: 720 }), 'jump');
  assert.equal(chooseZenbotMotion({ mode: 'crouch', jumpV: 480 }), 'hop');
  assert.equal(chooseZenbotMotion({ mode: 'crouch' }), 'hop');
});

test('a facing change asks for the turn keyframe when nothing else is playing', () => {
  assert.equal(chooseZenbotMotion({ mode: 'idle' }, { turn: true }), 'turn');
  assert.equal(chooseZenbotMotion({ mode: 'walk' }, { turn: true }), 'walk');
  assert.equal(chooseZenbotMotion({ mode: 'idle', gesture: { kind: 'nod', k: 0.2 } }, { turn: true }), 'nod');
});

test('factory rejects cleanly instead of touching document during Node import', async () => {
  await assert.rejects(createZenbotFigure(), /requires a DOM document/);
});

import { readFileSync } from 'node:fs';
import { spritePose, spriteTransform, selectSpriteFrameIndex } from '../src/renderer/figures/zenbot.js';
import { PEEK_MICRO_BEATS } from '../src/renderer/pet-physics.js';
import { PET_SKINS } from '../src/core/pet-capabilities.js';

test('explicit expressions and physical cues use the manifest aliases before validation', () => {
  const { expressionAliases } = JSON.parse(readFileSync(new URL('../assets/characters/zenbot/manifest.json',import.meta.url)));
  const interaction = {kind:'peek',face:'dizzy'};
  assert.equal(spritePose({interaction},false,expressionAliases).expression,'confused');
  assert.equal(spritePose({interaction,explicitExpression:'dragged'},false,expressionAliases).expression,'scared');
  assert.equal(spritePose({face:'sleep'},false,expressionAliases).expression,'sleepy');
  assert.equal(spritePose({interaction}).expression,'neutral');
});

test('interaction artwork follows all beats, held intensity, launch, chute and landing', () => {
  const pick = interaction => spritePose({interaction});
  for (const {face} of PEEK_MICRO_BEATS) assert.deepEqual(pick({kind:'peek',face}), {expression:face,motion:null,seated:false});
  assert.equal(pick({kind:'held',swingAngle:-17}).motion,'shiver');
  assert.equal(pick({kind:'held',face:'dizzy'}).motion,'dizzy');
  assert.equal(pick({kind:'held',face:'scared'}).expression,'scared');
  assert.equal(pick({kind:'air',fallBlend:.25}).motion,'jump');
  assert.equal(pick({kind:'air',fallBlend:.3}).motion,'flap');
  assert.equal(pick({kind:'landing'}).motion,'stand');
});

test('seated gestures preserve their base and transforms include signed spin, turn and talk', () => {
  for (const mode of ['sit','sleep']) {
    for (const kind of ZENBOT_GESTURES) {
      const frame = {mode,t:1,gesture:{kind,k:.48}};
      const pose = spritePose(frame);
      assert.equal(pose.motion,mode === 'sit' && kind !== 'spin' ? 'sit-' + kind : mode);
      const result = spriteTransform(frame,pose,1,0,false);
      assert.notDeepEqual(result,spriteTransform({mode,t:1},pose,1,0,false));
      if (kind === 'spin') assert.ok(result.sx < -.9);
    }
    assert.ok(spriteTransform({mode,t:1},spritePose({mode}),.48,0,false).sx < .7);
    assert.notEqual(spriteTransform({mode,t:1,talk:1},spritePose({mode}),1,0,false).ty,
      spriteTransform({mode,t:1},spritePose({mode}),1,0,false).ty);
  }
  assert.equal(spritePose({mode:'dance',sit:.9}).motion,'dance');
});

async function mount(reducedMotion = false, clipLength = 2) {
  const idle = new Set();
  class Node {
    attrs = new Map();
    getAttribute(k) { return this.attrs.get(k); }
    setAttribute(k,v) { this.attrs.set(k,v); }
    removeAttribute(k) { this.attrs.delete(k); if (k === 'src') this.src = ''; }
    remove() {}
    append(...children) { this.firstChild ??= children[0]; children.forEach(c => { c.parentNode=this; }); }
    async decode() {
      await Promise.resolve();
      if (!this.src) throw new Error('Image decode aborted');
      this.naturalWidth=1117; this.naturalHeight=1409;
    }
  }
  const document = {createElementNS:()=>new Node(),createElement:()=>new Node(),
    defaultView:{ requestIdleCallback:f=>idle.add(f) && f, cancelIdleCallback:f=>idle.delete(f) }};
  const manifest = JSON.parse(readFileSync(new URL('../assets/characters/zenbot/manifest.json',import.meta.url)));
  manifest.motions.wave = {frames:Array.from({length:clipLength}, (_, i) => 'wave'+i+'.png'),fps:10,loop:false};
  const f = await createZenbotFigure({document,manifest,reducedMotion});
  const root = new Node();
  const draw = (t,frame) => { f.draw(root,'neutral',{t,...frame}); return f.stats; };
  return {idle,f,draw,root};
}

test('crossfade, pose snap, overlays, predecode cancellation, palettes and frame sequencing', async () => {
  for (const reduced of [false,true]) {
    const {idle,f,draw} = await mount(reduced);
    assert.equal(idle.size,1);
    const first = draw(1,{talk:1,blink:1});
    assert.equal(first.blink,reduced ? 0 : 1);
    assert.equal(first.talk > 0,!reduced);
    assert.equal(first.sy !== 1,!reduced);
    await f.preloadWord('shy');
    draw(2,{face:'shy'});
    assert.equal(draw(2.07,{face:'shy'}).activeFrames,reduced ? 1 : 2);
    const wave = {gesture:{kind:'wave',k:.4},talk:1};
    await f.preloadWord('wave');
    const motion = draw(3,wave);
    assert.equal(motion.transitionMode,reduced ? 'direct' : 'snap');
    assert.equal(motion.talk,0);
    assert.equal(draw(3.03,wave).activeFrames,1);
    await new Promise(resolve=>setImmediate(resolve));
    assert.match(draw(3.4,wave).file,/wave1.png$/);
    for (const id of Object.keys(PET_SKINS)) {
      assert.equal(f.setSkin(id),true);
      assert.equal(f.skin,id+'-default');
      assert.equal(f.stats.filtered,id !== 'aurora');
    }
    assert.equal(f.setSkin('invalid'),false);
    f.dispose();
    assert.equal(idle.size,0);
    assert.equal(f.stats.cachedImages,0);
    assert.equal(f.setSkin('crimson'),false);
  }
});

test('over-capacity sprite preload preserves the active image and in-flight decodes', async () => {
  const {f,draw} = await mount(false,132);
  const current = draw(0,{}).file;
  const clip = await f.preloadWord('wave');
  assert.equal(clip.length,132);
  assert.equal(f.stats.cachedImages,128);
  assert.equal(draw(1,{}).file,current);
  assert.equal(f.stats.decodedImages,128);
  f.dispose();
});

test('preloadWord decodes a complete clip and idle batches keep the entire library resident', async () => {
  const { idle, f } = await mount();
  const before = f.stats.decodedImages;
  await f.preloadWord('dance');
  assert.equal(f.stats.decodedImages, before + 6);
  while (idle.size) {
    const batch = idle.values().next().value;
    idle.delete(batch);
    batch();
  }
  await new Promise(resolve => setImmediate(resolve));
  // The test fixture replaces one still (wave) with a two-frame clip.
  assert.equal(f.stats.cachedImages, 80);
  assert.equal(f.stats.decodedImages, 80);
  assert.equal(f.stats.pendingIdle, false);
  f.dispose();
});

test('shake and seated clips follow gesture beats without sliding the whole drawing', () => {
  const { motions } = JSON.parse(readFileSync(new URL('../assets/characters/zenbot/manifest.json',import.meta.url)));
  const index = (id, k, t = 0) => selectSpriteFrameIndex(id, motions[id],
    { gesture: { kind:id.replace(/^sit-/, ''), k } }, 1, t);
  const beats = (id, n) => Array.from({length:n}, (_, i) => index(id, i/n));
  for (const id of ['shake','sit-shake']) {
    assert.deepEqual(beats(id, 8), [0,1,2,1,0,1,2,3]);
    assert.equal(index(id, 1), 3);
    const frame = { mode:id === 'shake' ? 'idle' : 'sit', gesture:{kind:'shake',k:.125}, t:1 };
    const result = spriteTransform(frame, spritePose(frame), 1, 0, false, {multiFrame:true});
    assert.equal(result.tx, 0);
    assert.ok(Math.abs(result.a - 1.4) < .001);
  }
  assert.deepEqual(beats('sit-nod',4), [0,1,0,1]);
  assert.deepEqual(beats('sit-wave',12), [0,1,0,1,0,1,0,1,0,1,0,1]);
  assert.deepEqual(beats('sit-flap',10), [0,1,2,3,0,1,2,3,0,1]);
  assert.deepEqual([0,.1,.78,.8].map(k => index('sit-bow',k)), [1,0,0,1]);
  assert.deepEqual([0,.08,.15].map(t => index('sit-shiver',0,t)), [0,1,0]);
});

test('seated face follows all expressions and clears for gestures and standing', async () => {
  const { expressions } = JSON.parse(readFileSync(new URL('../assets/characters/zenbot/manifest.json',import.meta.url)));
  for (const reduced of [false,true]) {
    const { f, draw } = await mount(reduced);
    await Promise.all(['sit','sit-wave',...Object.keys(expressions)].map(id => f.preloadWord(id)));
    const frame = {mode:'sit',face:'content',blink:1,talk:1};
    const resting = draw(1,frame);
    assert.equal(resting.blink,reduced ? 0 : 1);
    assert.equal(resting.talk > 0,!reduced);
    for (const explicitExpression of Object.keys(expressions)) {
      const stats = draw(2,{...frame,explicitExpression});
      assert.equal(stats.activeId,'sit');
      assert.equal(stats.seatedExpression,explicitExpression);
      assert.equal(stats.seatedOverlay,explicitExpression !== 'neutral');
    }
    assert.equal(draw(3,{...frame,face:'shy',gesture:{kind:'wave',k:.3}}).seatedOverlay,false);
    assert.equal(draw(4,{mode:'idle',face:'happy'}).seatedOverlay,false);
    f.dispose();
  }
});

test('gait phase drives both strides independent of clock with direct single-layer swaps', async () => {
  for (const mode of ['walk', 'run']) {
    const { f, draw } = await mount();
    await f.preloadWord(mode);
    draw(0, { mode, gaitPhase: 0 });
    for (const [i, gaitPhase] of [.25, .5, -.25, 1, 3.25, 5.5].entries()) {
      const s = draw(.1 + i, { mode, gaitPhase });
      assert.equal(s.frameIndex, (i + 1) % 4);
      assert.ok(s.file.endsWith(mode + '-' + s.frameIndex + '.png'));
      assert.equal(s.activeFrames, 1);
      assert.equal(s.transitionMode, 'direct');
    }
    assert.equal(draw(6.2, { mode }).frameIndex, Math.floor(6.2 * (mode === 'walk' ? 8 : 12)) % 4);
    f.dispose();
  }
});

test('turn follows facing progress with light compression, dance loops six distinct poses', async () => {
  const { f, draw } = await mount();
  await Promise.all(['turn', 'dance'].map(id => f.preloadWord(id)));
  draw(0, { facing: 1 });
  for (let i = 0; i < 4; i++) {
    const s = draw(1 + i * .11, { facing: -1 });
    assert.equal(s.frameIndex, i);
    assert.ok(s.file.endsWith('turn-' + i + '.png'));
    assert.ok(s.sx > .87 && s.activeFrames === 1);
    if (i) assert.equal(s.transitionMode, 'direct');
  }
  for (let i = 0; i < 13; i++) {
    const s = draw(2 + (i ? i + .01 : 0) / 5.5, { mode: 'dance' });
    assert.ok(s.file.endsWith('dance-' + i % 6 + '.png'));
    assert.ok(Math.abs(s.tilt) <= 1.1 && s.activeFrames === 1);
    if (i) assert.equal(s.transitionMode, 'direct');
  }
  assert.equal(f.groupTilt('dance', 7, 0), 0);
  f.dispose();
});

test('gesture flap follows 2.5 strokes and parachute flap uses the clock', async () => {
  const { f, draw } = await mount();
  await f.preloadWord('flap');
  for (let i = 0; i < 10; i++) {
    const s = draw(i * .17, { gesture: { kind: 'flap', k: (i + .25) / 10 } });
    assert.equal(s.frameIndex, i % 4);
    assert.equal(s.activeFrames, 1);
    if (i) assert.equal(s.transitionMode, 'direct');
  }
  draw(2, { mode: 'idle' });
  for (let i = 0; i < 9; i++) {
    const s = draw(3 + i * .101, { interaction: { kind: 'air', fallBlend: 1 } });
    assert.ok(s.file.endsWith('flap-' + i % 4 + '.png'));
    assert.equal(s.activeFrames, 1);
    if (i) assert.equal(s.transitionMode, 'direct');
  }
  f.dispose();
});

test('the sprite counters the kit mirror and takeoff squash without affecting parachute scale', async () => {
  const { f, draw, root } = await mount();
  await Promise.all(['turn', 'flap'].map(id => f.preloadWord(id)));
  draw(0, { facing: 1 });
  draw(.1, { facing: -.125 });
  assert.match(root.firstChild.getAttribute('transform'), /scale\(8 1\)/);
  root.transform = { baseVal: { numberOfItems: 1, getItem: () => ({
    type: 3, SVG_TRANSFORM_SCALE: 3, matrix: { a: -1.2, d: .8 },
  }) } };
  draw(1, { facing: -1, gesture: { kind: 'flap', k: .12 } });
  const [, x, y] = root.firstChild.getAttribute('transform').match(/scale\((\S+) ([\d.]+)\)/);
  assert.ok(Math.abs(1.5 * x / y - 1.08) < .0001);
  assert.ok(Math.abs(x * y - 1) < .0001);
  draw(2, { facing: -1, interaction: { kind: 'air', fallBlend: 1 } });
  assert.equal(root.firstChild.getAttribute('transform'), undefined);
  f.dispose();
});
