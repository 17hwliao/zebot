import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeMetDays, sanitizeGlanceText, createDefaultParachuteRegistry, createParachuteTagRegistry,
} from '../src/renderer/parachute-tags.js';

test('met days count local calendar days including the first day', () => {
  const first = new Date(2026, 11, 31, 23, 59).toISOString();
  const now = new Date(2027, 0, 1, 0, 1).getTime();
  assert.equal(computeMetDays(first, now), 2);
  for (const invalid of ['', null, 'invalid', new Date(now + 86400000)]) assert.equal(computeMetDays(invalid, now), 1);
});

test('labels are single-line, stripped of quotes and punctuation, and bounded by Unicode characters', () => {
  assert.equal(sanitizeGlanceText('  “正在\n看漫画！” '), '正在看漫画');
  assert.equal(sanitizeGlanceText('🐱🐾好呀', 2), '🐱🐾');
  assert.equal(sanitizeGlanceText('一二三四五六七八九十十一十二'), '一二三四五六七八九十十一');
  for (const value of ['“” \n …', {}, null]) assert.equal(sanitizeGlanceText(value), '');
});

test('custom providers support weighting, isolation, replacement and removal', () => {
  let n = .24;
  const tags = createParachuteTagRegistry({ now: () => 10, rng: () => n });
  assert.equal(tags.pick(), null);
  assert.throws(() => tags.register({ id: 'x', weight: 0, resolve: () => 'x' }));
  tags.register({ id: 'a', badge: '时间', resolve: ({ nowMs }) => String(nowMs) });
  tags.register({ id: 'b', weight: 3, badge: '天气', resolve: ctx => ctx.weather });
  tags.register({ id: 'c', resolve() { throw new Error(); } });
  tags.register({ id: 'd', enabled: () => false, resolve: () => '不可见' });
  assert.deepEqual(tags.pick({ weather: '晴' }), { providerId: 'a', badge: '时间', text: '10' });
  assert.equal(tags.pick({ weather: '晴' }).text, '晴');
  assert.equal(tags.unregister('b'), true);
  assert.equal(tags.pick().providerId, 'a');
  tags.register({ id: 'a', resolve: () => '替换' });
  assert.equal(tags.pick().text, '替换');
  assert.deepEqual(tags.list(), ['a', 'c', 'd']);
  n = .26;
  const weighted = createParachuteTagRegistry({ rng: () => n });
  weighted.register({ id:'a', resolve: () => '一' });
  weighted.register({ id:'b', weight:3, resolve: () => '二' });
  assert.equal(weighted.pick().text, '二');
});

test('default providers avoid consecutive repeats and reject stale or disabled observations', () => {
  const tags = createDefaultParachuteRegistry({ now: () => 50000, rng: () => 0 });
  assert.deepEqual(tags.list(), ['met-days','screen-glance','workspace-activity','time-vibe','pet-mood']);
  const ctx = { workspaceName: 'zebot', screenGlanceText:'看漫画', screenGlanceAt:5000 };
  assert.equal(tags.pick(ctx).text, '相识第 1 天');
  assert.equal(tags.pick(ctx).text, '陪你看 zebot');
  for (const id of tags.list()) if (id !== 'screen-glance') tags.unregister(id);
  assert.equal(tags.pick(ctx), null);
  ctx.screenGlanceAt++;
  assert.equal(tags.pick({ ...ctx, screenGlanceEnabled:false }), null);
  assert.equal(tags.pick(ctx).text, '看漫画');
});
