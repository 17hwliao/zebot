import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampAnchorToWorkArea,
  clampPointToVirtualDesktop,
  displayForPoint,
  resolveActiveDisplay,
  startupDisplay,
  virtualDesktopBounds,
} from '../src/main/display-layout.js';

function display(id, x, y, width, height) {
  return { id, workArea: { x, y, width, height } };
}

test('virtual desktop spans displays on both sides of negative coordinates', () => {
  const displays = [
    display('left', -1920, 0, 1920, 1080),
    display('right', 0, 0, 2560, 1440),
  ];
  assert.deepEqual(virtualDesktopBounds(displays), {
    x: -1920,
    y: 0,
    width: 4480,
    height: 1440,
  });
});

test('virtual desktop spans vertically stacked logical work areas', () => {
  const displays = [
    display('top', 0, -1200, 1920, 1200),
    display('bottom', 0, 0, 1920, 1080),
  ];
  assert.deepEqual(virtualDesktopBounds(displays), {
    x: 0,
    y: -1200,
    width: 1920,
    height: 2280,
  });
});

test('virtual desktop keeps gaps between displays inside its union bounds', () => {
  const displays = [
    display('left', 0, 0, 1280, 720),
    display('right', 1440, 120, 1920, 1080),
  ];
  assert.deepEqual(virtualDesktopBounds(displays), {
    x: 0,
    y: 0,
    width: 3360,
    height: 1200,
  });
});

test('padding expands outward with integer bounds', () => {
  const displays = [display('scaled', -1280, 20, 1280, 1000)];
  const bounds = virtualDesktopBounds(displays, 12);
  assert.deepEqual(bounds, { x: -1292, y: 8, width: 1304, height: 1024 });
  assert.ok(Object.values(bounds).every(Number.isInteger));
});

test('invalid and zero-area work areas are ignored', () => {
  const valid = display('valid', 100, -50, 800, 600);
  const displays = [
    null,
    undefined,
    {},
    { workArea: null },
    { workArea: { x: 0, y: 0, width: 0, height: 100 } },
    { workArea: { x: 0, y: 0, width: 100, height: 0 } },
    { workArea: { x: 0, y: 0, width: -10, height: 100 } },
    { workArea: { x: Number.NaN, y: 0, width: 100, height: 100 } },
    { workArea: { x: 0, y: 0, width: 100, height: Infinity } },
    valid,
  ];
  assert.deepEqual(virtualDesktopBounds(displays), {
    x: 100,
    y: -50,
    width: 800,
    height: 600,
  });
  assert.equal(displayForPoint(displays, { x: 500, y: 250 }), valid);
});

test('empty or entirely invalid display lists produce no bounds or display', () => {
  assert.equal(virtualDesktopBounds([]), null);
  assert.equal(virtualDesktopBounds([null, { workArea: { width: 0, height: 0 } }]), null);
  assert.equal(displayForPoint([], { x: 0, y: 0 }), null);
  assert.equal(displayForPoint([null], { x: 0, y: 0 }), null);
});

test('point lookup returns the first containing valid display for overlaps', () => {
  const first = display('first', 0, 0, 1920, 1080);
  const second = display('second', -500, 200, 800, 600);
  assert.equal(displayForPoint([null, first, second], { x: 100, y: 300 }), first);
  assert.equal(displayForPoint([first, second], { x: -200, y: 300 }), second);
});

test('point lookup falls back to the nearest rectangle across a gap', () => {
  const left = display('left', 0, 0, 100, 100);
  const right = display('right', 300, 0, 100, 100);
  assert.equal(displayForPoint([left, right], { x: 140, y: 50 }), left);
  assert.equal(displayForPoint([left, right], { x: 260, y: 50 }), right);
  assert.equal(displayForPoint([left, right], { x: 50, y: 170 }), left);
  assert.equal(displayForPoint([left, right], { x: 375, y: 50 }), right);
});

test('startup display follows the cursor and falls back to the primary display', () => {
  const left = display('left', 0, 0, 1920, 1080);
  const right = display('right', 1920, 0, 2560, 1440);
  assert.equal(startupDisplay([left, right], { x: 2300, y: 400 }, 'left'), right);
  assert.equal(startupDisplay([left, right], { x: 1915, y: 400 }, 'left'), left);
  assert.equal(startupDisplay([left, right], null, 'right'), right);
  assert.equal(startupDisplay([left, right], { x: Number.NaN, y: 0 }, 'right'), right);
  assert.equal(startupDisplay([], { x: 0, y: 0 }, 'left'), null);
});

test('clamp keeps points inside the virtual desktop with an optional margin', () => {
  const bounds = { x: -1920, y: 0, width: 3840, height: 1080 };
  assert.deepEqual(
    clampPointToVirtualDesktop({ x: 100, y: 200 }, bounds),
    { x: 100, y: 200 },
  );
  assert.deepEqual(
    clampPointToVirtualDesktop({ x: -2500, y: 1500 }, bounds, 10),
    { x: -1910, y: 1070 },
  );
  assert.deepEqual(
    clampPointToVirtualDesktop({ x: 5000, y: -500 }, bounds, 10),
    { x: 1910, y: 10 },
  );
  assert.deepEqual(
    clampPointToVirtualDesktop({ x: 0, y: 0 }, { x: 10, y: 20, width: 0, height: 0 }, 5),
    { x: 10, y: 20 },
  );
});

test('resolveActiveDisplay keeps current screen on unrelated hotplug and falls back when removed', () => {
  const primary = display('main', 0, 0, 1920, 1080);
  const side = display('side', 1920, 0, 1280, 720);
  const rotated = display('rot', -1080, 0, 1080, 1920);

  assert.equal(resolveActiveDisplay([primary, side], 'main', { x: 2100, y: 200 }, 'main'), primary);
  assert.equal(resolveActiveDisplay([primary, rotated], 'side', { x: -500, y: 500 }, 'main'), rotated);
  assert.equal(resolveActiveDisplay([primary], 'side', null, 'main'), primary);
});

test('clampAnchorToWorkArea keeps pet anchor inside resized, mixed-DPI, or rotated work areas', () => {
  const portrait = { x: 0, y: 0, width: 1080, height: 1920 };
  assert.deepEqual(
    clampAnchorToWorkArea({ x: 1800, y: 900, width: 180, height: 240 }, portrait),
    { x: 900, y: 900, width: 180, height: 240 },
  );
  assert.deepEqual(
    clampAnchorToWorkArea({ x: -120, y: 2500, width: 180, height: 240 }, portrait),
    { x: 0, y: 1680, width: 180, height: 240 },
  );
  assert.equal(clampAnchorToWorkArea(null, portrait), null);
});
