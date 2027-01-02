import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import {
  ZENBOT_EXPRESSION_IDS,
  ZENBOT_MOTION_IDS,
  listZenbotAssets,
  resolveZenbotAsset,
  validateZenbotManifest,
} from '../src/renderer/characters/zenbot-manifest.js';

const ROOT = new URL('../assets/characters/zenbot/', import.meta.url);
const MANIFEST_URL = new URL('manifest.json', ROOT);

function rawManifest() {
  return JSON.parse(readFileSync(MANIFEST_URL, 'utf8'));
}

function availableFiles() {
  const files = new Set();
  for (const group of ['expressions', 'motions']) {
    for (const name of readdirSync(new URL(`${group}/`, ROOT))) {
      if (name.toLowerCase().endsWith('.png')) files.add(`${group}/${name}`);
    }
  }
  return files;
}

function pngInfo(path) {
  const bytes = readFileSync(new URL(path, ROOT));
  assert.deepEqual([...bytes.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10], path);
  return {
    width: bytes.readUInt32BE(16),
    height: bytes.readUInt32BE(20),
    rgba: bytes[25] === 6,
  };
}

test('shipped zenbot manifest validates with 19 expressions, 18 base motions and six seated clips', () => {
  const raw = rawManifest();
  const files = availableFiles();
  const manifest = validateZenbotManifest(raw, { availableFiles: files });

  assert.equal(manifest.schemaVersion, 1);
  assert.equal(manifest.id, 'zenbot');
  assert.equal(manifest.name, 'zenbot');
  assert.equal(manifest.license, 'user-owned-local');
  assert.equal(manifest.defaultExpression, 'neutral');
  assert.equal(manifest.defaultMotion, 'stand');
  assert.deepEqual(manifest.drawing.referenceCanvas, [1117, 1409]);
  assert.equal(manifest.drawing.logoHeight, 292);
  assert.deepEqual(manifest.defaults.hit, [128, 118, 142]);
  assert.deepEqual(Object.keys(manifest.expressions), ZENBOT_EXPRESSION_IDS);
  const ids = Object.keys(manifest.motions);
  assert.deepEqual(ids.filter(id => !id.startsWith('sit-')), ZENBOT_MOTION_IDS);
  assert.equal(ids.length, ZENBOT_MOTION_IDS.length + 6);
  assert.equal(listZenbotAssets(manifest).length, 73);
  assert.equal(new Set(listZenbotAssets(manifest)).size, 73);
});

test('walk, shake and seated clips use 24 numbered RGBA frames with authored timing', () => {
  const { motions } = validateZenbotManifest(rawManifest(), { availableFiles: availableFiles() });
  for (const [id, count, fps, loop, seconds] of [
    ['walk',4,8,true,12], ['shake',4,10,false,.8], ['sit-wave',2,6,true,1.7],
    ['sit-nod',2,5,true,.8], ['sit-shake',4,10,false,.8], ['sit-bow',2,4,false,1.7],
    ['sit-flap',4,10,true,1.5], ['sit-shiver',2,14,true,1.9],
  ]) {
    const clip = motions[id];
    const files = Array.from({length:count}, (_, i) => 'motions/' + id + '-' + i + '.png');
    assert.deepEqual(clip.frames, files);
    assert.deepEqual([clip.file, clip.fps, clip.loop, clip.seconds], [files[0], fps, loop, seconds]);
    for (const file of files) assert.ok(pngInfo(file).rgba, file);
  }
});

test('every zenbot sprite exists as an RGBA PNG', () => {
  const manifest = validateZenbotManifest(rawManifest(), { availableFiles: availableFiles() });
  for (const file of listZenbotAssets(manifest)) {
    const info = pngInfo(file);
    assert.equal(info.rgba, true, file);
    assert.ok(info.width > 0 && info.height > 0, file);
  }
});

test('motion normalization records the scale and centered turn frames', () => {
  const manifest = validateZenbotManifest(rawManifest());
  assert.equal(manifest.motions.hop.scale, 1.24);
  assert.equal(manifest.motions.flap.scale, 1.18);
  assert.equal(manifest.motions.turn.offsetX, 0);
  assert.equal(manifest.motions.sit.lasting, true);
  assert.equal(manifest.motions.sleep.lasting, true);
  assert.equal(manifest.motions.walk.seconds, 12);
  assert.equal(manifest.motions.dance.seconds, 3.4);
});

test('expression aliases resolve body poses that zenbot does not draw separately', () => {
  const manifest = validateZenbotManifest(rawManifest());
  assert.equal(manifest.expressionAliases.sleep, 'sleepy');
  assert.equal(manifest.expressionAliases.waking, 'sleepy');
  assert.equal(manifest.expressionAliases.dragged, 'scared');
  assert.equal(manifest.expressionAliases.run, 'determined');
  assert.equal(resolveZenbotAsset(manifest, 'expression', 'happy').file, 'expressions/happy.png');
  assert.equal(resolveZenbotAsset(manifest, 'motion', 'flap').file, 'motions/flap-0.png');
});

test('a missing motion is dropped when disk availability is known', () => {
  const files = availableFiles();
  files.delete('motions/hop.png');
  const manifest = validateZenbotManifest(rawManifest(), { availableFiles: files });
  assert.equal(manifest.motions.hop, undefined);
  assert.equal(manifest.motions.stand.file, 'motions/stand.png');
});

test('a missing neutral expression or stand motion fails loudly', () => {
  const noNeutral = availableFiles();
  noNeutral.delete('expressions/neutral.png');
  assert.throws(
    () => validateZenbotManifest(rawManifest(), { availableFiles: noNeutral }),
    /neutral expression/,
  );

  const noStand = availableFiles();
  noStand.delete('motions/stand.png');
  assert.throws(
    () => validateZenbotManifest(rawManifest(), { availableFiles: noStand }),
    /stand motion/,
  );
});

test('unsafe sprite paths and wrong schemas are rejected', () => {
  const schema = rawManifest();
  schema.schemaVersion = 2;
  assert.throws(() => validateZenbotManifest(schema), /schemaVersion/);

  for (const file of ['../evil.png', '/absolute.png', 'C:\\evil.png', 'image.jpg', 'folder/%2e%2e/evil.png']) {
    const raw = rawManifest();
    raw.expressions.happy.file = file;
    assert.throws(() => validateZenbotManifest(raw), /asset|path|png|unsafe|relative|segment/i, file);
  }
});

test('aliases and preload entries pointing at missing assets are removed', () => {
  const raw = rawManifest();
  raw.expressionAliases.sleep = 'not-an-expression';
  raw.timing.preload = ['expression:happy', 'motion:nope', 'bad-key'];
  const manifest = validateZenbotManifest(raw);
  assert.equal(manifest.expressionAliases.sleep, undefined);
  assert.deepEqual(manifest.timing.preload, ['expression:happy']);
});

test('unknown fields survive validation at every level', () => {
  const raw = rawManifest();
  raw.vendor = { note: 'local' };
  raw.drawing.guide = 'kept';
  raw.defaults.extra = 7;
  raw.expressions.happy.pixelDensity = 2;
  raw.motions.wave.future = true;
  const manifest = validateZenbotManifest(raw);
  assert.deepEqual(manifest.vendor, { note: 'local' });
  assert.equal(manifest.drawing.guide, 'kept');
  assert.equal(manifest.defaults.extra, 7);
  assert.equal(manifest.expressions.happy.pixelDensity, 2);
  assert.equal(manifest.motions.wave.future, true);
  assert.notEqual(manifest, raw);
});

test('sprite frames, palettes and timing are normalized and reject unsafe inputs', () => {
  const raw = rawManifest();
  raw.skins = { crimson:{dir:'skins/crimson',filterMatrix:Array(20).fill(0)} };
  raw.motions.wave = {frames:['a.png','b.png']};
  const m = validateZenbotManifest(raw);
  assert.equal(m.timing.poseSnapMs,65);
  assert.equal(m.motions.wave.file,'a.png');
  assert.equal(m.motions.wave.fps,12);
  assert.equal(m.motions.wave.loop,false);
  assert.ok(listZenbotAssets(m).includes('b.png'));
  for (const patch of [{frames:[]},{frames:['../a.png']},{fps:0},{loop:1}]) {
    assert.throws(() => validateZenbotManifest({...raw,motions:{...raw.motions,wave:{...raw.motions.wave,...patch}}}));
  }
  for (const skin of [{dir:'../x'},{dir:'https://x'},{filterMatrix:[1]}, {accent:'bad'}]) {
    assert.throws(() => validateZenbotManifest({...raw,skins:{qwen:skin}}));
  }
  assert.throws(() => validateZenbotManifest({...raw,timing:{poseSnapMs:-1}}));
});

test('all 22 animation frames are centered RGBA assets with the intended cadence', () => {
  const raw = rawManifest();
  const manifest = validateZenbotManifest(raw, { availableFiles: availableFiles() });
  assert.equal(Object.hasOwn(raw.motions.turn, 'offsetX'), false);
  for (const [id, fps] of Object.entries({ walk: 8, run: 12, dance: 5.5, flap: 10, turn: 10 })) {
    const asset = manifest.motions[id];
    const frames = Array.from({ length: id === 'dance' ? 6 : 4 }, (_, i) => 'motions/' + id + '-' + i + '.png');
    assert.deepEqual(asset.frames, frames);
    assert.equal(raw.motions[id].file, frames[0]);
    assert.equal(asset.fps, fps);
    assert.equal(asset.loop, id !== 'turn');
    assert.ok(manifest.timing.preload.includes('motion:' + id));
    for (const file of frames) assert.deepEqual(pngInfo(file), { width: 558, height: 704, rgba: true }, file);
  }
});

test('explicit loop flags take priority over motion defaults in both directions', () => {
  const raw = rawManifest();
  raw.motions.walk.loop = false;
  assert.equal(validateZenbotManifest(raw).motions.walk.loop, false);
  assert.equal(validateZenbotManifest(raw).motions.flap.loop, true);
});
