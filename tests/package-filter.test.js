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

test('opt-in portable sprite assets include exactly the manifest and runtime PNGs alongside Rig', () => {
  const skip = rel => shouldSkip('assets/characters/zenbot/' + rel, { includeSprite: true });
  for (const asset of ['manifest.json', 'motions', 'expressions', 'motions/spin.png', 'expressions/neutral.png', 'rig/portrait.png']) {
    assert.equal(skip(asset), false, asset);
  }
  for (const asset of ['rig/_build', 'source', 'motions/_draft.png', 'expressions/notes.txt', 'source/raw.png']) {
    assert.equal(skip(asset), true, asset);
  }
});

test('numbered PNG frames are opt-in sprite resources', () => {
  for (const name of ['dance-5.png', 'walk-2.png']) {
    const file = 'assets/characters/zenbot/motions/' + name;
    assert.equal(shouldSkip(file), true);
    assert.equal(shouldSkip(file, { includeSprite: true }), false);
  }
});
