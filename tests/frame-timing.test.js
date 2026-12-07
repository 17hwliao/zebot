import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FramePacer,
  nextHitState,
  shouldSendAnchor,
} from '../src/renderer/frame-timing.js';

test('rendering is capped at 60 frames per second', () => {
  const frameMs = 1000 / 60;
  const pacer = new FramePacer({ maxFps: 60 });
  assert.equal(pacer.shouldRender(0), true);
  assert.equal(pacer.shouldRender(frameMs - 1), false);
  assert.equal(pacer.shouldRender(frameMs), true);
  assert.equal(pacer.shouldRender(frameMs * 2), true);
});

test('60Hz frame callbacks keep a 60fps render rate despite timestamp rounding', () => {
  const pacer = new FramePacer({ maxFps: 60 });
  let renders = 0;
  for (let frameIndex = 0; frameIndex < 60; frameIndex += 1) {
    const now = frameIndex * 1000 / 60;
    if (!pacer.shouldRender(now)) continue;
    renders += 1;
  }
  assert.equal(renders, 60);
});

test('high-refresh frame callbacks sustain an average 60fps render rate', () => {
  for (const refreshRate of [60, 120, 144, 165, 240]) {
    const pacer = new FramePacer({ maxFps: 60 });
    const rendered = [];
    for (let frameIndex = 0; frameIndex <= refreshRate * 10; frameIndex += 1) {
      const now = frameIndex * 1000 / refreshRate;
      if (pacer.shouldRender(now)) rendered.push(now);
    }
    const elapsedSeconds = (rendered.at(-1) - rendered[0]) / 1000;
    const averageFps = (rendered.length - 1) / elapsedSeconds;
    assert.ok(
      averageFps >= 59.5 && averageFps <= 60.5,
      `${refreshRate}Hz produced ${averageFps.toFixed(3)}fps`,
    );
  }
});

test('render timing tolerates a clock rollback', () => {
  const pacer = new FramePacer({ maxFps: 60 });
  assert.equal(pacer.shouldRender(500), true);
  assert.equal(pacer.shouldRender(100), true);
  assert.equal(pacer.shouldRender(116.7), true);
});

test('anchors honor the 250ms send interval and 1px movement threshold', () => {
  const last = { x: 20, y: 30, width: 120, height: 80 };
  const moved = { ...last, x: 21 };

  assert.equal(shouldSendAnchor(100, null, moved, null), true);
  assert.equal(shouldSendAnchor(349, 100, moved, last), false);
  assert.equal(shouldSendAnchor(350, 100, { ...last, x: 20.9 }, last), false);
  assert.equal(shouldSendAnchor(350, 100, moved, last), true);
});

test('unchanged anchors still send a one-second heartbeat', () => {
  const anchor = { x: 20, y: 30, width: 120, height: 80 };
  const nudged = { ...anchor, x: 20.5 };

  assert.equal(shouldSendAnchor(1099, 100, nudged, anchor), false);
  assert.equal(shouldSendAnchor(1100, 100, nudged, anchor), true);
});

test('anchors tolerate a clock rollback and compare short dimension names', () => {
  assert.equal(
    shouldSendAnchor(50, 100, { x: 20, y: 30, width: 120, height: 80 }, { x: 20, y: 30, width: 120, height: 80 }),
    true,
  );
  assert.equal(
    shouldSendAnchor(350, 100, { x: 20, y: 30, w: 120, h: 81 }, { x: 20, y: 30, w: 120, h: 80 }),
    true,
  );
});

test('hit state is sent only when it changes', () => {
  assert.deepEqual(nextHitState(false, true), { hit: true, changed: true });
  assert.deepEqual(nextHitState(true, 1), { hit: true, changed: false });
  assert.deepEqual(nextHitState(true, false), { hit: false, changed: true });
  assert.deepEqual(nextHitState(false, 0), { hit: false, changed: false });
});
