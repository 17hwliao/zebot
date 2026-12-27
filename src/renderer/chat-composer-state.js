function activityText({ processingAudio, recording, uncertain, active }, ready, needsApiConfig) {
  if (processingAudio) return '正在本机转写语音，请稍候…';
  if (recording) return '录音中，结束后可修改识别文字（最长 2 分钟）';
  if (uncertain) return '发送结果不明，请点击刷新核实记录';
  if (active) return '正在处理…';
  if (ready) return 'Enter 发送 · Shift+Enter 换行';
  if (needsApiConfig) return '连接后再发送 · 草稿和图片留在本机';
  return '本地面板未就绪，请刷新重试';
}

export function resolveComposerState(input) {
  const { connected, backendConnected, backendReady, sending, active, uncertain,
    processingAudio, recording, recordStarting, importing } = input;
  const busy = Boolean(sending || active || uncertain || processingAudio || recording || recordStarting || importing);
  const ready = Boolean(connected && backendConnected && backendReady !== false);
  const needsApiConfig = Boolean(connected && backendConnected && backendReady === false);
  const base = { ready, needsApiConfig, title: '', activityText: activityText(input, ready, needsApiConfig) };

  if (sending) return { ...base, mode: 'sending', label: '提交中…', disabled: true };
  if (ready) return { ...base, mode: 'send', label: '发送 ↑', disabled: busy };
  if (needsApiConfig) {
    return { ...base, mode: 'connect-api', label: '连接模型', disabled: busy, title: '打开模型 API 设置' };
  }
  return { ...base, mode: 'unavailable', label: connected ? '连接已断开' : '准备中…', disabled: true };
}
