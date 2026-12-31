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
import { spritePose, spriteTransform } from '../src/renderer/figures/zenbot.js';
import { PEEK_MICRO_BEATS } from '../src/renderer/pet-physics.js';
import { PET_SKINS } from '../src/core/pet-capabilities.js';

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
      assert.equal(pose.motion,mode);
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

async function mount(reducedMotion = false) {
  const idle = new Set();
  class Node {
    attrs = new Map();
    getAttribute(k) { return this.attrs.get(k); }
    setAttribute(k,v) { this.attrs.set(k,v); }
    removeAttribute(k) { this.attrs.delete(k); }
    remove() {}
    append(...children) { children.forEach(c => { c.parentNode=this; }); }
    async decode() { this.naturalWidth=1117; this.naturalHeight=1409; }
  }
  const document = {createElementNS:()=>new Node(),createElement:()=>new Node(),
    defaultView:{ requestIdleCallback:f=>idle.add(f) && f, cancelIdleCallback:f=>idle.delete(f) }};
  const manifest = JSON.parse(readFileSync(new URL('../assets/characters/zenbot/manifest.json',import.meta.url)));
  manifest.motions.wave = {frames:['wave0.png','wave1.png'],fps:10,loop:false};
  const f = await createZenbotFigure({document,manifest,reducedMotion});
  const root = new Node();
  const draw = (t,frame) => { f.draw(root,'neutral',{t,...frame}); return f.stats; };
  return {idle,f,draw};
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
