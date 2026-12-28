import assert from 'node:assert/strict';
import test from 'node:test';
import { createPetPhysics, PEEK_MICRO_BEATS, toStage } from '../src/renderer/pet-physics.js';
import { evaluateZenbotRig } from '../src/renderer/characters/zenbot-rig-motions.js';
import { evaluateZenbotRigMotion } from '../src/renderer/figures/zenbot-rig.js';

const ctx = { stage: { W: 1800, H: 1080, S: 1, floorY: 1064 } };
function run(pet, frames, context = ctx) {
  let snap;
  for (let i = 0; i < frames; i++) snap = pet.step(1 / 60, context);
  return snap;
}

function toss(x, y, vx, vy) {
  const pet = createPetPhysics();
  pet.pointerDown({ x: x - vx / 10, y: y - vy / 10, t: 0 }, ctx);
  pet.pointerMove({ x, y, t: 100 }, ctx);
  pet.pointerUp({ x, y, t: 100 }, ctx);
  return pet;
}

test('brief taps stay clicks, a 240ms hold picks up and a still pet pouts', () => {
  const p = createPetPhysics();
  const point = { x: 500, y: 300 };
  p.pointerDown(point, ctx);
  run(p, 10);
  assert.equal(p.pointerUp(point, ctx).kind, 'click');
  p.pointerDown(point, ctx);
  assert.equal(run(p, 15).face, 'surprised');
  assert.equal(run(p, 40).face, 'worried');
  assert.equal(run(p, 150).face, 'pout');
  assert.equal(p.pointerUp(point, ctx).kind, 'drop');
  assert.equal(p.pointerDown(point, ctx).action, 'catch');
  p.cancel();
  assert.ok(!p.active && !p.pressing);
});

test('pendulum responds to reversals, decays and respects reduced motion', () => {
  function swing(reducedMotion) {
    const p = createPetPhysics();
    const context = { ...ctx, reducedMotion };
    p.pointerDown({ x: 600, y: 500, t: 0 }, context);
    p.pointerMove({ x: 730, y: 500, t: 80 }, context);
    const first = run(p, 6, context);
    assert.equal(first.xf.rot, first.interaction.swingAngle * .72);
    p.pointerMove({ x: 480, y: 500, t: 170 }, context);
    const next = run(p, 10, context);
    assert.equal(next.face, 'scared');
    assert.ok(next.interaction.swingAngle < 0);
    assert.ok(Math.abs(run(p, 120, context).interaction.swingAngle) < .1);
    return first.interaction.swingAngle;
  }
  const max = swing(false);
  assert.ok(max > 8 && max <= 38);
  assert.ok(swing(true) <= max * .3);
});

test('upward throw coasts through apex, floats for seconds, cushions and hands off once', () => {
  const p = toss(600, 520, 120, -900);
  let snap = run(p, 1);
  assert.ok(snap.vy < -875 && snap.vx > 0);
  const fall = [];
  while (snap.phase === 'air' && fall.length < 350) {
    if (snap.vy > 0) fall.push(snap);
    snap = run(p, 1);
  }
  assert.ok(fall.length > 150 && fall.every(s => s.vy <= 240));
  assert.equal(fall.at(-1).vy, 240);
  assert.ok(fall.at(-1).interaction.fallBlend > .99);
  assert.ok(snap.justLanded && snap.y === 1064);
  assert.ok(run(p, 4).interaction.landingK > 0);
  assert.equal(run(p, 22).releasedToBody, true);
  assert.equal(run(p, 1).releasedToBody, false);
});

test('top and side rebounds stay inside work area, invalid frame times stay finite', () => {
  for (const [x, vx] of [[170,-950],[1630,950]]) {
    const p = toss(x, 125, vx, -1200);
    const s = run(p, 2);
    assert.ok(s.vx * vx < 0 && s.vy > 0 && s.vy <= 240);
    for (const dt of [Infinity, NaN, -3, 30]) assert.ok(Number.isFinite(p.step(dt, ctx).y));
    const short = { ...ctx, floorAt: () => 330 };
    assert.equal(run(p, 1, short).y, 330);
  }
});

test('snap, poke and pull the head on either side, inward flick exits the snap zone', () => {
  for (const [side, x, sign] of [['left', 12, 1], ['right', 1788, -1]]) {
    const p = toss(x, 490, -sign * 650, 0);
    const snap = run(p, 30);
    assert.equal(snap.phase, 'peek');
    assert.equal(snap.facing, sign);
    assert.equal(snap.interaction.peekSide, side);
    assert.equal(snap.shadow.visible, false);
    const foot = toStage(snap.xf, 128, 256);
    assert.ok(sign > 0 ? foot.x < 0 : foot.x > ctx.stage.W);
    const hit = snap.hit[0];
    assert.ok(hit.x >= hit.r && hit.x + hit.r <= ctx.stage.W);
    p.pointerMove(hit, ctx);
    assert.equal(run(p, 2).interaction.hover, true);
    p.pointerDown(hit, ctx);
    assert.equal(p.pointerUp(hit, ctx).kind, 'peek-poke');
    assert.equal(run(p, 1).face, 'wink');
    p.pointerDown(hit, ctx);
    assert.equal(p.pointerMove({ x: 800, y: 400 }, ctx).startedDrag, true);
    assert.equal(p.phase, 'held');
    assert.equal(toss(x, 490, sign * 700, 0).phase, 'air');
  }
});

test('eight unique peek beats loop, follow resized displays and leave via air', () => {
  const p = createPetPhysics();
  const area = { x: 900, y: 90, width: 900, height: 900 };
  const context = { ...ctx, x: 1300, areas: [area], side: 'right', y: 50 };
  p.enterPeek(context);
  const beats = new Set();
  for (let i = 0; i < 1800; i++) beats.add(run(p, 1, context).interaction.microBeatId);
  assert.deepEqual([...beats], PEEK_MICRO_BEATS.map(b => b.id));
  assert.equal(beats.size, 8);
  area.width = 750;
  const s = run(p, 1, context);
  assert.equal(s.hit[0].x + s.hit[0].r, 1650);
  assert.equal(s.y, 225);
  p.exitPeek(context);
  assert.equal(p.phase, 'air');
  assert.equal(run(p, 300, context).phase, 'none');
});

test('external and builtin rig engines animate each interaction with finite offsets', () => {
  for (const interaction of [
    { kind: 'held', face: 'scared', swingAngle: 32, swingVel: -230, shakeIntensity: .9 },
    { kind: 'air', face: 'surprised', fallBlend: 0 },
    { kind: 'air', face: 'happy', fallBlend: 1 },
    { kind: 'landing', face: 'confused', landingK: .7 },
    { kind: 'peek', face: 'wink', microHeadRot: 6, microGazeX: 4, microGazeY: -2 },
  ]) {
    const frame = { mode: 'idle', interaction };
    const { deformers: d, expression } = evaluateZenbotRig(frame, .45);
    const pose = evaluateZenbotRigMotion(null, frame, .45);
    assert.equal(expression.face, interaction.face);
    assert.ok(Object.values(d).every(v => Object.values(v).every(Number.isFinite)));
    assert.ok(Object.values(pose).every(Number.isFinite));
    assert.ok(Math.abs(d.arm_l.a - pose.armLRot) < .001 && Math.abs(d.arm_r.a - pose.armRRot) < .001);
    assert.ok(Math.abs(d.hair_back.a) <= 3.5 && Math.abs(d.skirt.a) <= 4);
    if (interaction.kind === 'held') {
      assert.ok(d.leg_l.a * d.leg_r.a < 0 && d.arm_l.a > 35 && d.arm_r.a < -35);
    } else if (interaction.kind === 'air') {
      assert.equal(d.arm_l.a > 45, !!interaction.fallBlend);
      assert.equal(d.hair_back.ty < 0 && d.skirt.ty < 0, !!interaction.fallBlend);
    } else if (interaction.kind === 'landing') {
      assert.ok(d.body.sy < 1 && d.body.sx > 1);
    } else {
      assert.ok(d.head.a > 0 && expression.gazeX === 4 && expression.gazeY === -2);
    }
  }
});

test('gravity shortens flight, while a stronger release travels higher and farther', () => {
  function fly(g, speed) {
    const p = createPetPhysics({ gravityScale: g });
    const context = { stage: { W: 4200, H: 2400, S: 1 }, reducedMotion: true };
    p.pointerDown({ x: 800 - speed / 10, y: 1550 + speed / 10, t: 0 }, context);
    p.pointerUp({ x: 800, y: 1550, t: 100 }, context);
    let peak = 0;
    for (let frames = 1; frames <= 1500; frames++) {
      const s = run(p, 1, context);
      peak = Math.max(peak, 1764 - s.y);
      if (s.justLanded) return { peak, frames, distance: s.x - 800 };
    }
    assert.fail('did not land');
  }
  const [light, standard, heavy] = [.5, 1, 2].map(g => fly(g, 700));
  assert.ok(light.peak > standard.peak && standard.peak >= 2 * heavy.peak);
  assert.ok(light.frames > standard.frames && standard.frames > heavy.frames);
  const soft = fly(1, 450), hard = fly(1, 1400);
  assert.ok(hard.peak > soft.peak * 2 && hard.distance > soft.distance * 2);
});

test('recent acceleration wins, a pause cancels the throw and airborne changes take effect', () => {
  const p = createPetPhysics();
  function release(t) {
    p.pointerDown({ x: 550, y: 600, t: 0 }, ctx);
    p.pointerMove({ x: 520, y: 570, t: 70 }, ctx);
    p.pointerMove({ x: 550, y: 500, t: 100 }, ctx);
    p.pointerUp({ x: 550, y: 500, t }, ctx);
    return run(p, 1);
  }
  assert.ok(release(100).vx > 0);
  p.cancel();
  const drop = release(191);
  assert.equal(drop.vx, 0);
  assert.ok(drop.vy > 0);
  p.setGravity(4);
  assert.equal(p.gravity, 2.5);
  assert.ok(run(p, 30).vy > 240);
});

test('agent toss launches from floor or peek, respects gravity and enters parachute descent', () => {
  const launch = (power, gravityScale) => {
    const p = createPetPhysics({ gravityScale });
    assert.ok(p.launch({ power }, { ...ctx, x:900, y:1064 }));
    const initial = run(p, 1);
    assert.ok(initial.phase === 'air' && initial.vy < 0);
    let opened = false;
    for (let i = 0; i < 600 && p.active; i++) {
      const snap = run(p, 1);
      if (snap.phase === 'air' && snap.interaction.fallBlend > .7) opened = true;
    }
    assert.ok(opened && !p.active);
    return -initial.vy;
  };
  assert.ok(launch('high', .5) > launch('high', 1));
  assert.ok(launch('normal', 1) > launch('soft', 1));
  const p = createPetPhysics();
  p.enterPeek({ ...ctx, side:'left', x:0, y:600 });
  run(p, 20);
  p.launch({}, ctx);
  assert.equal(run(p, 1).phase, 'air');
});
