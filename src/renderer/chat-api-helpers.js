const endpoints = {
  openai: '/chat/completions',
  anthropic: '/messages',
  gemini: '/models/{model}:streamGenerateContent',
};

export function normalizeRelayBaseUrl(rawUrl, protocol = 'openai', { autoAppendPath = false } = {}) {
  const fail = error => ({ ok: false, baseUrl: '', previewEndpoint: '', changed: false, error });
  if (!Object.hasOwn(endpoints, protocol)) return fail('请选择协议');
  let value = typeof rawUrl === 'string' ? rawUrl.trim() : '';
  if (!value) return fail('请填写 API 地址');
  if (/[\s\\?#]/.test(value)) return fail('地址不能包含空格、反斜杠、查询参数或片段');
  if (!value.includes('://')) {
    if (/^(localhost|127\.0\.0\.1|\[?::1\]?)([:/]|$)/i.test(value)) return fail('本机地址请写明 http:// 或 https://');
    if (!autoAppendPath || !/^[\p{L}\p{N}.-]+\.[\p{L}\p{N}-]+(:\d+)?(\/|$)/u.test(value)) return fail('请填写完整的 HTTPS 地址');
    value = 'https://' + value;
  }
  let url;
  try { url = new URL(value); } catch { return fail('API 地址无效'); }
  if (url.username || url.password || value.split('://')[1].split('/')[0].includes('@')) return fail('地址中不能有用户名或密码');
  if (isPlaceholderBaseUrl(url)) return fail('请将示例地址换成你的 API 站地址');
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) return fail('远程地址必须使用 HTTPS');
  let path = url.pathname.replace(/\/+$/, '')
    .replace(/\/(?:chat\/completions|messages|models|responses|models\/[^/]+:streamGenerateContent)$/i, '')
    .replace(/\/+$/, '');
  if (!path && autoAppendPath) path = protocol === 'gemini' ? '/v1beta' : '/v1';
  const baseUrl = url.origin + path;
  return { ok: true, baseUrl, changed: baseUrl !== rawUrl, previewEndpoint: baseUrl + endpoints[protocol], error: '' };
}

export function groupPresets(presets) {
  return [['domestic', '国产大模型'], ['relay', '个人 API 站与本地'], ['global', '国际官方与聚合']]
    .map(([group, label]) => ({ group, label, items: presets.filter(item => item.group === group && !item.aliasOf) }))
    .filter(section => section.items.length);
}

export function isPlaceholderBaseUrl(url) {
  try { return new URL(url).hostname === 'api.example.com'; }
  catch { return false; }
}

export function canResetBaseUrl(preset, currentBaseUrl) {
  return Boolean(preset?.baseUrl && !preset.protocolEditable && currentBaseUrl.trim() !== preset.baseUrl);
}

export function guideFor(preset) {
  return {
    text: preset.guide, steps: preset.steps, keyHint: preset.keyHint,
    url: preset.keyUrl, defaultBaseUrl: preset.baseUrl,
    action: !preset.keyUrl ? '' : preset.id === 'ollama' ? '下载 Ollama ↗' : '去获取 Key ↗',
  };
}
