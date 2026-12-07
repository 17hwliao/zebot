import test from 'node:test';
import assert from 'node:assert/strict';
import { formatThreadDate } from '../src/renderer/date-format.js';

test('thread dates accept provider milliseconds and legacy seconds', () => {
  const milliseconds = Date.parse('2026-11-30T12:00:00+08:00');
  assert.equal(
    formatThreadDate(milliseconds, { timeZone: 'Asia/Shanghai' }),
    '11月30日',
  );
  assert.equal(
    formatThreadDate(milliseconds / 1000, { timeZone: 'Asia/Shanghai' }),
    '11月30日',
  );
});

test('thread dates render safely for invalid values and other locales', () => {
  assert.equal(formatThreadDate(null), '');
  assert.equal(formatThreadDate('not-a-date'), '');
  assert.equal(formatThreadDate(Number.NaN), '');
  assert.equal(
    formatThreadDate(
      Date.parse('2026-01-02T12:00:00Z'),
      { locale: 'en-US', timeZone: 'UTC' },
    ),
    'Jan 2',
  );
});
