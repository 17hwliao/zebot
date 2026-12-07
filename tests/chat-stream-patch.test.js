import test from 'node:test';
import assert from 'node:assert/strict';

import {
  formatPetActionStatus,
  formatToolDetails,
  patchRenderedItem,
} from '../src/renderer/chat-render-patch.js';

test('patchRenderedItem updates streaming agent message in place without touching siblings', () => {
  const sibling = { content: { textContent: '历史消息 1' } };
  const active = { content: { textContent: '你好' } };

  const patched = patchRenderedItem(active, {
    id: 'msg-live',
    type: 'agentMessage',
    text: '你好，世界',
  });

  assert.equal(patched, true);
  assert.equal(active.content.textContent, '你好，世界');
  assert.equal(sibling.content.textContent, '历史消息 1');
});

test('patchRenderedItem updates command output in place and falls back when node record is missing', () => {
  const detailsRecord = { details: { textContent: 'npm test\n\n' } };
  const ok = patchRenderedItem(detailsRecord, {
    id: 'cmd-1',
    type: 'commandExecution',
    command: 'npm test',
    aggregatedOutput: 'pass 188',
  });

  assert.equal(ok, true);
  assert.equal(detailsRecord.details.textContent, 'npm test\n\npass 188');
  assert.equal(formatToolDetails({ command: 'ls', aggregatedOutput: 'a.txt' }), 'ls\n\na.txt');
  assert.equal(patchRenderedItem(null, { id: 'x', type: 'agentMessage', text: 'hi' }), false);
  assert.equal(patchRenderedItem({}, { id: 'x', type: 'agentMessage', text: 'hi' }), false);
});

test('formatPetActionStatus formats queued, played, and dropped receipts', () => {
  assert.equal(formatPetActionStatus('played'), '已执行');
  assert.equal(formatPetActionStatus('queued'), '排队中');
  assert.equal(formatPetActionStatus('dropped'), '已跳过');
  assert.equal(formatPetActionStatus('unknown'), '');
});
