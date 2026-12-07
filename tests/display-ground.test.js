import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DISPLAY_GROUND_INSET,
  displayForStagePoint,
  floorForStagePoint,
} from '../src/renderer/display-ground.js';

const top = { id: 'top', x: 0, y: -1080, width: 2560, height: 1080, primary: false };
const bottom = { id: 'bottom', x: 0, y: 0, width: 2560, height: 1440, primary: true };

test('overlapping X ranges select a display by the pointer Y', () => {
  assert.equal(displayForStagePoint([top, bottom], 1200, -800), top);
  assert.equal(displayForStagePoint([top, bottom], 1200, 800), bottom);
  assert.equal(floorForStagePoint([top, bottom], 1200, -800, 3000), -DISPLAY_GROUND_INSET);
  assert.equal(
    floorForStagePoint([top, bottom], 1200, 800, 3000),
    1440 - DISPLAY_GROUND_INSET,
  );
});

test('points in a display gap choose the nearest work area', () => {
  const left = { x: 0, y: 0, width: 1000, height: 800 };
  const right = { x: 1200, y: 0, width: 1000, height: 800 };
  assert.equal(displayForStagePoint([left, right], 1050, 400), left);
  assert.equal(displayForStagePoint([left, right], 1150, 400), right);
  assert.equal(displayForStagePoint([left, right], 1100, 1600), left);
});

test('an X-only lookup prefers the primary display when it spans that X', () => {
  const primaryTop = { x: 0, y: 0, width: 1920, height: 1080, primary: true };
  const lower = { x: 0, y: 1080, width: 1920, height: 1080 };
  assert.equal(displayForStagePoint([lower, primaryTop], 900), primaryTop);
  assert.equal(displayForStagePoint([primaryTop, lower], 900), primaryTop);
});

test('invalid displays are ignored and a fallback floor is preserved', () => {
  const valid = { x: -100, y: 50, width: 500, height: 400, primary: true };
  const areas = [null, {}, { x: 0, y: 0, width: 0, height: 100 }, valid];
  assert.equal(displayForStagePoint(areas, 0, 100), valid);
  assert.equal(floorForStagePoint(areas, 0, 100, 900), 434);
  assert.equal(floorForStagePoint([], 0, 100, 900), 900);
  assert.equal(displayForStagePoint([], 0, 100), null);
});
