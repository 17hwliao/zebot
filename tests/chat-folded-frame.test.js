import test from 'node:test';
import assert from 'node:assert/strict';
import { foldedOutlinePath, FOLD_SHAPES } from '../src/renderer/chat-folded-frame.js';

function vertices(w, h, shape, variant) {
  const path = foldedOutlinePath(w, h, shape, variant);
  assert.match(path, /^M.+ Z$/);
  return path.slice(1,-2).split(' L').map(pair => pair.split(' ').map(Number));
}

test('every outline is bounded in real pixels and offers three distinct folds', () => {
  for (const shape of FOLD_SHAPES) {
    for (const [w,h] of [[64,36],[180.25,56.75],[322,180],[420,1800]]) {
      const paths = [0,1,2].map(v => vertices(w,h,shape,v));
      assert.equal(new Set(paths.map(points => JSON.stringify(points))).size, 3);
      for (const [x,y] of paths.flat()) assert.ok(x >= 1 && x <= w-1 && y >= 1 && y <= h-1);
    }
  }
});

test('right and left tails are mirrored and stay 16px wide as text wraps', () => {
  for (const w of [115, 210.5, 320, 460]) for (const v of [0,1,2]) {
    const left = vertices(w,92,'bubble-left',v);
    const right = vertices(w,92,'bubble-right',v);
    assert.deepEqual(right, left.map(([x,y]) => [w-x,y]));
    assert.equal(left[0][0] - Math.min(...left.map(([x]) => x)), 16);
    assert.equal(Math.max(...right.map(([x]) => x)) - right[0][0], 16);
  }
});

test('text safe boxes clear the full polygon including the tail and notches', () => {
  for (const [shape, left, right, top] of [
    ['panel',10,10,10], ['ribbon',14,14,5], ['bubble-left',28,14,11], ['bubble-right',14,28,11],
  ]) for (const v of [0,1,2]) {
    const w = 290, h = shape === 'ribbon' ? 36 : 113;
    const points = vertices(w,h,shape,v);
    for (let y = top; y <= h-top; y++) {
      const crossings = [];
      points.forEach(([x1,y1],i) => {
        const [x2,y2] = points[(i+1)%points.length];
        if ((y1 > y) !== (y2 > y)) crossings.push(x1+(x2-x1)*(y-y1)/(y2-y1));
      });
      assert.equal(crossings.filter(x => x <= left).length % 2, 1);
      assert.ok(crossings.every(x => x < left || x > w-right));
    }
  }
});

test('invalid and hidden measurements never generate malformed SVG', () => {
  for (const n of [-1, 0, 1, NaN, Infinity, null, '40']) {
    assert.equal(foldedOutlinePath(n, 100), '');
    assert.equal(foldedOutlinePath(100, n), '');
  }
  assert.equal(foldedOutlinePath(200, 60, 'unknown'), '');
  assert.equal(foldedOutlinePath(200, 60, 'panel', -1), foldedOutlinePath(200,60));
});
