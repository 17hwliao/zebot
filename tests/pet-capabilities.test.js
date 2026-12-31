import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import {
  PET_ACTIONS, PET_EXPRESSIONS, PET_SKINS, PET_CANOPIES,
  petActionToolSchema, petControlToolSchema, normalizePetActionInput, normalizePetControlInput,
  buildPetSystemPrompt, parsePetDirective, summarizePetResults,
} from '../src/core/pet-capabilities.js';
import { MOTIONS } from '../src/core/actions.js';

test('tool schemas match the full shipped rig and canopy catalog', () => {
  const rig = JSON.parse(readFileSync(new URL('../assets/characters/zenbot/rig/manifest.json', import.meta.url)));
  const action = petActionToolSchema().properties, control = petControlToolSchema().properties;
  assert.deepEqual(PET_ACTIONS, MOTIONS);
  assert.equal(new Set(action.action.enum).size, 17);
  assert.ok(PET_ACTIONS.includes('dance') && PET_ACTIONS.includes('peek'));
  assert.equal(PET_EXPRESSIONS.length, 19);
  assert.deepEqual(action.expression.enum, Object.keys(rig.expressions));
  assert.deepEqual(control.skin.enum, rig.schemes.map(s => s.id));
  assert.equal(Object.keys(PET_SKINS).length, 7);
  assert.deepEqual(control.toss.properties.canopy.enum, Object.keys(PET_CANOPIES));
  assert.equal(Object.keys(PET_CANOPIES).length, 5);
});

test('custom role and capability instructions coexist, text fallback gives examples', () => {
  const prompt = buildPetSystemPrompt('严谨审查');
  assert.ok(prompt.startsWith('严谨审查') && prompt.includes('pet_action') && prompt.includes('pet_control'));
  for (const key of [...PET_ACTIONS,...PET_EXPRESSIONS,...Object.keys(PET_SKINS),...Object.keys(PET_CANOPIES)]) {
    assert.ok(prompt.includes(key), key);
  }
  const text = buildPetSystemPrompt('', { textOnly:true });
  assert.match(text, /Zenbot/);
  assert.ok(text.includes('[[control:skin=crimson]]') && text.includes('[[expression:shy]]'));
});

test('only valid pet arguments reach the desktop', () => {
  assert.equal(normalizePetActionInput({action:'sleep',expression:'invalid'}), null);
  assert.deepEqual(normalizePetActionInput({expression:'shy'}), {expression:'shy'});
  assert.equal(normalizePetControlInput({skin:'__proto__', gravity:NaN, scale:'0.6', peek:'up', toss:{power:'bad'}}), null);
  assert.deepEqual(normalizePetControlInput({gravity:0,scale:4,toss:true,secret:'no'}), {gravity:.4,scale:1.4,toss:{power:'normal'}});
  assert.deepEqual(normalizePetControlInput({gravity:4,scale:-1}), {gravity:2.5,scale:.4});
});

test('text-only action, expression and control directives produce readable receipts', () => {
  assert.deepEqual(parsePetDirective('action:jump,expression:happy'), {action:'jump',expression:'happy'});
  assert.deepEqual(parsePetDirective('expression:wink'), {expression:'wink'});
  for (const [key,value] of Object.entries({skin:'crimson',gravity:.5,scale:.9,peek:'left'})) {
    assert.deepEqual(parsePetDirective('control:'+key+'='+value), {control:{[key]:value}});
  }
  const toss = parsePetDirective('control:toss=high,canopy=neko-wink');
  assert.deepEqual(toss.control.toss, {power:'high',canopy:'neko-wink'});
  assert.match(summarizePetResults([toss]), /猫耳/);
  assert.match(summarizePetResults([{expression:'shy'}]), /害羞/);
});

test('pet_control accepts only supported explicit renderer selections', () => {
  assert.deepEqual(petControlToolSchema().properties.renderer.enum, ['rig', 'sprite']);
  for (const renderer of ['rig', 'sprite']) {
    assert.deepEqual(normalizePetControlInput({ renderer, skin: 'crimson' }), { renderer, skin: 'crimson' });
    assert.deepEqual(parsePetDirective('control:renderer=' + renderer), { control: { renderer } });
  }
  assert.equal(normalizePetControlInput({ renderer: 'auto' }), null);
  assert.equal(parsePetDirective('control:renderer=other'), null);
});
