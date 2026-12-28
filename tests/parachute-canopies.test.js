import test from 'node:test';
import assert from 'node:assert/strict';
import { PARACHUTE_CANOPIES, createParachuteCanopyRegistry } from '../src/renderer/parachute-canopies.js';

test('five chibi canopies have distinct identities, ornaments and expressions', () => {
  assert.deepEqual(createParachuteCanopyRegistry().list(),
    ['zenbot-smile', 'neko-wink', 'starry-sparkle', 'sakura-shy', 'bunny-cozy']);
  for (const key of ['label', 'face', 'ornament', 'accent']) {
    assert.equal(new Set(PARACHUTE_CANOPIES.map(c => c[key])).size, 5);
  }
});

test('canopies can be registered, selected, replaced and removed independently', () => {
  const registry = createParachuteCanopyRegistry({ canopies: [] });
  const custom = { ...PARACHUTE_CANOPIES[0], id: 'sky', label: '晴空', ornament: 'bunny' };
  assert.equal(registry.pick(), null);
  registry.register(custom);
  assert.deepEqual(registry.pick(), custom);
  assert.equal(registry.pick().id, 'sky');
  registry.register({ ...custom, accent: '#112233' });
  assert.equal(registry.pick('sky').accent, '#112233');
  assert.deepEqual(registry.list(), ['sky']);
  assert.equal(registry.unregister('sky'), true);
  assert.equal(registry.pick('sky'), null);
  assert.throws(() => registry.register({ ...custom, mid: 'url(external)' }), TypeError);
  assert.throws(() => registry.register({ ...custom, id: '' }), TypeError);
});

test('random selection skips the previous canopy even after an explicit selection', () => {
  const registry = createParachuteCanopyRegistry({ rng: () => 0 });
  assert.equal(registry.pick('zenbot-smile').id, 'zenbot-smile');
  assert.equal(registry.pick('missing'), null);
  assert.equal(registry.pick().id, 'neko-wink');
  assert.equal(registry.pick().id, 'zenbot-smile');
  assert.equal(createParachuteCanopyRegistry({ rng: () => .999 }).pick().id, 'bunny-cozy');
});
