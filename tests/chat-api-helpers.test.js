import assert from 'node:assert/strict';
import test from 'node:test';
import { API_PRESETS } from '../src/main/api-provider.js';
import { canResetBaseUrl, isPlaceholderBaseUrl, normalizeRelayBaseUrl, groupPresets, guideFor } from '../src/renderer/chat-api-helpers.js';

const auto = { autoAppendPath: true };
test('presets group in display order, hide aliases and provide the relevant action', () => {
  const groups = groupPresets([...API_PRESETS].reverse());
  assert.deepEqual(groups.map(({ group, items }) => [group, items.length]), [['domestic', 10], ['relay', 3], ['global', 4]]);
  for (const item of groups.flatMap(group => group.items)) {
    const guide = guideFor(item);
    assert.equal(guide.url, item.keyUrl);
    assert.equal(guide.text, item.guide);
    assert.deepEqual(guide.steps, item.steps);
    assert.equal(guide.keyHint, item.keyHint);
    assert.equal(guide.defaultBaseUrl, item.baseUrl);
    assert.equal(guide.action, item.protocolEditable ? '' : item.id === 'ollama' ? '下载 Ollama ↗' : '去获取 Key ↗');
  }
});

test('relay roots and endpoint previews follow the selected protocol', () => {
  for (const [protocol, path, suffix] of [['openai', '/v1', '/chat/completions'],
    ['anthropic', '/v1', '/messages'], ['gemini', '/v1beta', '/models/{model}:streamGenerateContent']]) {
    const baseUrl = 'https://relay.example' + path;
    assert.deepEqual(normalizeRelayBaseUrl(' relay.example/ ', protocol, auto), {
      ok: true, baseUrl, changed: true, error: '', previewEndpoint: baseUrl + suffix,
    });
    assert.equal(normalizeRelayBaseUrl(baseUrl, protocol, auto).changed, false);
  }
  assert.equal(normalizeRelayBaseUrl('https://example.org').baseUrl, 'https://example.org');
});

test('pasted endpoints preserve proxy prefixes and strip terminal routes', () => {
  for (const suffix of ['chat/completions', 'models', 'messages', 'responses', 'models/gem:streamGenerateContent']) {
    const base = 'https://relay.example/proxy/v3';
    assert.equal(normalizeRelayBaseUrl(base + '/' + suffix + '///', 'openai', auto).baseUrl, base);
  }
  for (const host of ['localhost', '127.0.0.1', '[::1]']) {
    assert.equal(normalizeRelayBaseUrl('http://' + host + ':8080', 'gemini', auto).baseUrl, 'http://' + host + ':8080/v1beta');
  }
});

test('reject unsafe or ambiguous addresses without echoing any credentials', () => {
  for (const value of ['localhost:4000', '127.0.0.1', 'http://localhost.example', 'http://remote.test',
    'ftp://remote.test', 'javascript:alert(1)', 'https://user:secret@remote.test', 'https://remote.test/?key=secret',
    'https://remote.test/#secret', 'https://bad url', '']) {
    const result = normalizeRelayBaseUrl(value, 'openai', auto);
    assert.equal(result.ok, false, value);
    assert.ok(result.error && !result.previewEndpoint && !result.baseUrl);
    assert.doesNotMatch(JSON.stringify(result), /secret/);
  }
});

test('only official addresses may reset, and station placeholders cannot be submitted', () => {
  for (const preset of API_PRESETS) {
    assert.equal(canResetBaseUrl(preset, ' ' + preset.baseUrl + ' '), false);
    for (const value of ['', 'https://new.example/v1']) {
      assert.equal(canResetBaseUrl(preset, value), !['custom', 'relay'].includes(preset.id));
    }
  }
  assert.equal(canResetBaseUrl(null, ''), false);
  assert.ok(isPlaceholderBaseUrl('https://api.example.com/v1/'));
  for (const url of ['', undefined, 'https://relay.example.com/v1', 'https://api.example.com.other/v1']) {
    assert.equal(isPlaceholderBaseUrl(url), false);
  }
  assert.equal(normalizeRelayBaseUrl('api.example.com', 'openai', auto).ok, false);
  assert.equal(normalizeRelayBaseUrl('我的站点.cn', 'openai', auto).ok, true);
});
