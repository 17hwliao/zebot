import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { readdirSync } from 'node:fs';
import { shouldSkip } from '../scripts/package-filter.mjs';

test('portable assets ship only the Zenbot rig, without build or source materials', () => {
  const base = 'assets/characters/zenbot/';
  for (const dir of ['expressions', 'motions', 'manifest.json', 'rig/_build', 'source']) {
    assert.ok(shouldSkip(base + dir));
    assert.ok(shouldSkip(path.resolve(base, dir, 'sample.png')));
  }
  assert.ok(shouldSkip('assets/characters/xingyin'));
  for (const item of ['manifest.json', 'parts/a.png', 'expressions/a.png', 'schemes/a.png', 'portrait.png']) {
    assert.equal(shouldSkip(path.resolve(base, 'rig', item)), false);
  }
  const shipped = readdirSync(base, { recursive: true }).filter(file => !shouldSkip(base + file));
  assert.ok(shipped.includes(path.join('rig', 'portrait.png')));
  assert.ok(shipped.every(file => file.split(path.sep)[0] === 'rig'));
});
