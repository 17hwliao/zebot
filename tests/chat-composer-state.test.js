import assert from 'node:assert/strict';
import test from 'node:test';
import {
  resolveChromeToggleState, resolveComposerLayoutState, resolveComposerState,
} from '../src/renderer/chat-composer-state.js';

test('chrome toggle describes the next action and reports the current expansion', () => {
  assert.deepEqual(resolveChromeToggleState(false), {
    collapsed: false, expanded: true, label: '收起顶栏', title: '收起顶部栏以扩大聊天区域',
  });
  assert.deepEqual(resolveChromeToggleState(true), {
    collapsed: true, expanded: false, label: '展开顶栏', title: '展开顶部标题与切换栏',
  });
  assert.deepEqual(resolveChromeToggleState(), resolveChromeToggleState(false));
  assert.deepEqual(resolveChromeToggleState(1), resolveChromeToggleState(true));
});

test('composer rows and accessible actions follow compact and expanded layouts', () => {
  assert.deepEqual(resolveComposerLayoutState(true), {
    compact: true, expanded: false, rows: 1, label: '展开输入工具', title: '展开多行输入、图片与录音',
  });
  assert.deepEqual(resolveComposerLayoutState(false), {
    compact: false, expanded: true, rows: 3, label: '收起为单行输入框', title: '收起为单行输入框',
  });
  assert.deepEqual(resolveComposerLayoutState(0), resolveComposerLayoutState(false));
  assert.deepEqual(resolveComposerLayoutState(1), resolveComposerLayoutState(true));
});

const online = { connected: true, backendConnected: true };
const unconfigured = { ...online, backendReady: false };

test('an online shell without API settings offers a clickable setup action', () => {
  assert.deepEqual(resolveComposerState(unconfigured), {
    ready: false, needsApiConfig: true, mode: 'connect-api', disabled: false,
    label: '连接模型', title: '打开模型 API 设置',
    activityText: '连接后再发送 · 草稿和图片留在本机',
  });
});

test('only explicit false requires setup when connected', () => {
  for (const backendReady of [true, undefined]) {
    assert.deepEqual(resolveComposerState({ ...online, backendReady }), {
      ready: true, needsApiConfig: false, mode: 'send', disabled: false,
      label: '发送 ↑', title: '', activityText: 'Enter 发送 · Shift+Enter 换行',
    });
  }
});

test('startup, bootstrap failure and lost connection never offer API setup or send', () => {
  for (const input of [{}, { ...unconfigured, connected: false },
    { ...unconfigured, backendConnected: false }, { ...online, backendReady: true, backendConnected: false }]) {
    assert.deepEqual(resolveComposerState(input), {
      ready: false, needsApiConfig: false, mode: 'unavailable', disabled: true,
      label: input.connected ? '连接已断开' : '准备中…', title: '', activityText: '本地面板未就绪，请刷新重试',
    });
  }
});

test('submission overrides every connection mode and clears the setup tooltip', () => {
  for (const input of [online, unconfigured, {}]) {
    assert.deepEqual(resolveComposerState({ ...input, sending: true }), {
      ...resolveComposerState(input), mode: 'sending', disabled: true, label: '提交中…', title: '',
    });
  }
});

test('each busy condition independently blocks both actions and respects activity priority', () => {
  const conditions = [
    ['processingAudio', '正在本机转写语音，请稍候…'],
    ['recording', '录音中，结束后可修改识别文字（最长 2 分钟）'],
    ['uncertain', '发送结果不明，请点击刷新核实记录'],
    ['active', '正在处理…'],
    ['recordStarting'],
    ['importing'],
  ];
  for (const input of [online, unconfigured]) {
    const idle = resolveComposerState(input);
    const combined = { ...input };
    for (const [flag, activityText = idle.activityText] of conditions.toReversed()) {
      combined[flag] = true;
      const expected = { ...idle, disabled: true, activityText };
      assert.deepEqual(resolveComposerState({ ...input, [flag]: true }), expected, flag);
      assert.deepEqual(resolveComposerState(combined), expected, flag);
    }
  }
});
