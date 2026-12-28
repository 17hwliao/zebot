import test from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  API_PRESETS,
  isAllowedExternalUrl,
  API_PROTOCOLS,
  DEFAULT_SYSTEM_PROMPT,
  PET_ACTIONS,
  ApiChatService,
  inheritedApiKey,
  normalizeApiConfig,
  publicApiConfig,
} from '../src/main/api-provider.js';

function stepClock(start = 1700000000000) {
  let current = start;
  return () => {
    current += 1000;
    return current;
  };
}

async function makeTempDirectory() {
  return fs.mkdtemp(path.join(os.tmpdir(), 'codex-pet-api-provider-'));
}

async function cleanupService(service, userData) {
  await service.cleanup().catch(() => {});
  await fs.rm(userData, { recursive: true, force: true }).catch(() => {});
}

async function makeFixture(context, options = {}) {
  const userData = await makeTempDirectory();
  const fetchImpl = options.fetchImpl ?? (async () => {
    throw new Error('unexpected network request');
  });
  const service = new ApiChatService({
    userData,
    fetchImpl,
    getAttachment: options.getAttachment,
    markAttachmentUsed: options.markAttachmentUsed,
    onPetEvent: options.onPetEvent,
    now: options.now ?? stepClock(),
    config: options.config,
  });
  context.after(() => cleanupService(service, userData));
  return { service, userData };
}

function sseResponse(chunks) {
  const encoder = new TextEncoder();
  return new Response(new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  }), {
    status: 200,
    headers: { 'content-type': 'text/event-stream; charset=utf-8' },
  });
}

function jsonResponse(value, { status = 200, statusText } = {}) {
  return new Response(JSON.stringify(value), {
    status,
    statusText,
    headers: { 'content-type': 'application/json' },
  });
}

for (const protocol of ['openai', 'anthropic', 'gemini']) {
  test('glanceImage uses an isolated non-streaming image request for ' + protocol, async t => {
    const apiKey = 'private-key-for-glance';
    const buffer = Buffer.from('synthetic image');
    const encoded = buffer.toString('base64');
    let request;
    const { service, userData } = await makeFixture(t, {
      config: { preset: protocol, model: 'vision', apiKey },
      fetchImpl: async (url, init) => {
        request = { url, ...init, body: JSON.parse(init.body) };
        const text = '阅读中';
        return jsonResponse(protocol === 'gemini' ? { candidates: [{ content: { parts: [{ text }] } }] }
          : protocol === 'anthropic' ? { content: [{ type: 'text', text }] }
            : { choices: [{ message: { content: text } }] });
      },
    });
    await service.storageReady;
    const before = await fs.readdir(userData);
    assert.equal(await service.glanceImage({ buffer, mime: 'image/png', prompt: '测试' }), '阅读中');
    const { url, headers, body, redirect } = request;
    assert.equal(redirect, 'error');
    assert.ok(!url.includes(apiKey) && !body.tools && !body.system && !body.systemInstruction);
    assert.equal((body.contents ?? body.messages).length, 1);
    if (protocol === 'gemini') {
      assert.match(url, /models\/vision:generateContent$/);
      assert.equal(headers['x-goog-api-key'], apiKey);
      assert.equal(body.generationConfig.maxOutputTokens, 48);
      assert.equal(body.contents[0].parts[1].inlineData.data, encoded);
    } else {
      assert.equal(body.stream, false);
      assert.equal(body.max_tokens, 48);
      const image = body.messages[0].content[1];
      if (protocol === 'anthropic') {
        assert.equal(headers['x-api-key'], apiKey);
        assert.equal(image.source.data, encoded);
      } else {
        assert.equal(headers.Authorization, 'Bearer ' + apiKey);
        assert.equal(image.image_url.url, 'data:image/png;base64,' + encoded);
      }
    }
    assert.deepEqual(service.memory.threads, []);
    assert.deepEqual(await fs.readdir(userData), before);
  });
}

test('glanceImage blocks missing credentials, redacts failures and handles cancellation', async t => {
  let calls = 0;
  const { service } = await makeFixture(t, { fetchImpl: async () => {
    calls++;
    throw new Error('sk-secret-test');
  } });
  const image = { buffer: Buffer.from('test') };
  await assert.rejects(service.glanceImage(image), { code: 'NOT_CONFIGURED' });
  service.setConfig({ preset: 'openai', apiKey: '' });
  await assert.rejects(service.glanceImage(image), { code: 'MISSING_API_KEY' });
  service.setConfig({ preset: 'openai', apiKey: 'sk-secret-test' });
  await assert.rejects(service.glanceImage({ ...image, signal: AbortSignal.abort() }), { code: 'GLANCE_FAILED' });
  assert.equal(calls, 0);
  await assert.rejects(service.glanceImage(image), error =>
    error.code === 'GLANCE_FAILED' && !String(error).includes('sk-secret-test') && !error.cause);
  assert.equal(calls, 1);
});

test('glanceImage rejects unsupported images, empty output and echoed secrets, and cancels in flight', async t => {
  const apiKey = 'sk-private-glance';
  const responses = [
    new Response(apiKey, { status: 400 }),
    Response.json({ choices: [{ message: { content: ' ' } }] }),
    Response.json({ choices: [{ message: { content: apiKey } }] }),
  ];
  const { service } = await makeFixture(t, {
    fetchImpl: async () => responses.shift() ?? new Promise(() => {}),
  });
  service.setConfig({ preset: 'openai', apiKey });
  const buffer = Buffer.from('synthetic image');
  const failed = error => error.code === 'GLANCE_FAILED' && !String(error).includes(apiKey);
  for (let i = 0; i < 3; i++) await assert.rejects(service.glanceImage({ buffer }), failed);
  assert.equal(responses.length, 0);
  const controller = new AbortController();
  const pending = service.glanceImage({ buffer, signal: controller.signal });
  controller.abort();
  await assert.rejects(pending, failed);
});

function controlledSseResponse() {
  const encoder = new TextEncoder();
  let controller;
  const response = new Response(new ReadableStream({
    start(streamController) {
      controller = streamController;
    },
  }), {
    status: 200,
    headers: { 'content-type': 'text/event-stream; charset=utf-8' },
  });
  return {
    response,
    write(chunk) {
      controller.enqueue(encoder.encode(chunk));
    },
    close() {
      controller.close();
    },
  };
}

async function waitFor(predicate, timeout = 1000) {
  const startedAt = Date.now();
  while (!predicate()) {
    if (Date.now() - startedAt > timeout) throw new Error('condition timed out');
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

function openAiConfig(overrides = {}) {
  return {
    preset: 'openai',
    apiKey: 'sk-test-secret',
    model: 'gpt-test',
    temperature: 0.2,
    maxTokens: 512,
    timeoutMs: 5000,
    ...overrides,
  };
}

function openAiSse(content) {
  return `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`;
}

function eventMethods(events) {
  return events.map((event) => event.method);
}

async function writeImage(userData, name = 'image.png', bytes = Buffer.from('89504e470d0a1a0a', 'hex')) {
  const file = path.join(userData, name);
  await fs.writeFile(file, bytes);
  return file;
}

test('API presets and config normalization expose safe public settings', () => {
  const ids = API_PRESETS.map((preset) => preset.id);
  for (const id of [
    'openai',
    'deepseek',
    'openrouter',
    'moonshot',
    'kimi',
    'qwen',
    'dashscope',
    'siliconflow',
    'ollama',
    'anthropic',
    'gemini',
    'custom',
  ]) {
    assert.ok(ids.includes(id), `missing preset ${id}`);
  }
  for (const preset of API_PRESETS) {
    assert.equal(typeof preset.label, 'string');
    assert.ok(API_PROTOCOLS.includes(preset.protocol));
    assert.match(preset.baseUrl, /^https?:\/\//);
    assert.equal(typeof preset.defaultModel, 'string');
    assert.ok(Array.isArray(preset.models));
    assert.ok(preset.models.length > 0);
  }

  const normalized = normalizeApiConfig({
    preset: 'custom',
    protocol: 'openai',
    baseUrl: 'http://localhost:8000/v1/',
    apiKey: '  local-secret  ',
    model: 'local-model',
    systemPrompt: '自定义系统提示',
    temperature: 0,
    maxTokens: 1,
    timeoutMs: 5000,
  });
  assert.equal(normalized.baseUrl, 'http://localhost:8000/v1');
  assert.equal(normalized.apiKey, 'local-secret');
  assert.equal(normalized.model, 'local-model');
  assert.equal(normalized.systemPrompt, '自定义系统提示');
  assert.equal(normalizeApiConfig({ preset: 'openai', apiKey: '' }).systemPrompt, DEFAULT_SYSTEM_PROMPT);

  const publicConfig = publicApiConfig(normalized);
  assert.equal(Object.hasOwn(publicConfig, 'apiKey'), false);
  assert.equal(publicConfig.hasApiKey, true);
  assert.equal(publicApiConfig(publicConfig).hasApiKey, true);
  assert.equal(publicApiConfig(normalizeApiConfig({ preset: 'openai', apiKey: '' })).hasApiKey, false);

  assert.throws(
    () => normalizeApiConfig({ preset: 'custom', baseUrl: 'http://example.com/v1', model: 'x' }),
    /https/,
  );
  assert.throws(
    () => normalizeApiConfig({ preset: 'openai', temperature: 2.01 }),
    /temperature/,
  );
  assert.throws(
    () => normalizeApiConfig({ preset: 'openai', maxTokens: 32769 }),
    /maxTokens/,
  );
  assert.throws(
    () => normalizeApiConfig({ preset: 'openai', timeoutMs: 4999 }),
    /timeoutMs/,
  );
  assert.throws(
    () => normalizeApiConfig({ preset: 'openai', protocol: 'unknown' }),
    /协议/,
  );
  assert.throws(
    () => normalizeApiConfig({ preset: 'anthropic', temperature: 1.01 }),
    /temperature/,
  );
  assert.equal(
    normalizeApiConfig({ preset: 'anthropic', temperature: 1 }).temperature,
    1,
  );
  assert.ok(PET_ACTIONS.includes('wave'));
  assert.equal(PET_ACTIONS.includes('dance'), true);
  assert.equal(PET_ACTIONS.includes('sleep'), false);
  assert.equal(PET_ACTIONS.includes('dizzy'), false);
});

test('local memory trims old threads and turns and paginates newest-first', async (context) => {
  const userData = await makeTempDirectory();
  const cwd = path.join(os.tmpdir(), 'codex-pet-api-workspace');
  const threads = Array.from({ length: 205 }, (_, index) => ({
    id: `thread-${index}`,
    name: `Thread ${index}`,
    preview: `preview ${index}`,
    cwd,
    projectId: 'project',
    model: 'gpt-test',
    createdAt: 1000 + index,
    updatedAt: 1000 + index,
    turns: index === 204
      ? Array.from({ length: 505 }, (_, turnIndex) => ({
          id: `turn-${turnIndex}`,
          status: 'completed',
          user: {
            id: `user-${turnIndex}`,
            role: 'user',
            text: `question ${turnIndex}`,
            attachments: [],
            action: null,
            createdAt: turnIndex + 1,
          },
          assistant: {
            id: `assistant-${turnIndex}`,
            role: 'assistant',
            text: `answer ${turnIndex}`,
            attachments: [],
            action: null,
            createdAt: turnIndex + 1,
          },
          error: null,
          createdAt: turnIndex + 1,
          updatedAt: turnIndex + 1,
        }))
      : [],
  }));
  await fs.writeFile(
    path.join(userData, 'api-memory.json'),
    JSON.stringify({ version: 1, selected: 'thread-204', threads }),
  );
  const service = new ApiChatService({
    userData,
    fetchImpl: async () => {
      throw new Error('unexpected network request');
    },
    now: stepClock(),
    config: openAiConfig(),
  });
  context.after(() => cleanupService(service, userData));

  const bootstrap = await service.bootstrap();
  assert.equal(bootstrap.ready, true);
  assert.equal(bootstrap.configured, true);
  assert.equal(bootstrap.selected, 'thread-204');

  const firstPage = await service.threads({ cwd, projectId: 'project' });
  assert.equal(firstPage.data.length, 40);
  assert.ok(firstPage.nextCursor);
  const allThreads = [...firstPage.data];
  let cursor = firstPage.nextCursor;
  while (cursor) {
    const page = await service.threads({ cwd, projectId: 'project', cursor });
    allThreads.push(...page.data);
    cursor = page.nextCursor;
  }
  assert.equal(allThreads.length, 200);
  assert.equal(allThreads[0].id, 'thread-204');
  assert.equal(allThreads.at(-1).id, 'thread-5');
  assert.ok(!allThreads.some((thread) => ['thread-0', 'thread-1', 'thread-2', 'thread-3', 'thread-4'].includes(thread.id)));

  const newestThread = service.memory.threads.find((thread) => thread.id === 'thread-204');
  assert.equal(newestThread.turns.length, 500);
  const firstTurns = await service.read({ threadId: 'thread-204' });
  assert.equal(firstTurns.data.length, 15);
  assert.equal(firstTurns.data[0].id, 'turn-504');
  assert.equal(firstTurns.data.at(-1).id, 'turn-490');
  assert.equal(firstTurns.activeTurnId, null);
  const secondTurns = await service.read({ threadId: 'thread-204', cursor: firstTurns.nextCursor });
  assert.equal(secondTurns.data[0].id, 'turn-489');
  assert.equal(secondTurns.data.at(-1).id, 'turn-475');

  await service.memory.save();
  const persisted = JSON.parse(await fs.readFile(path.join(userData, 'api-memory.json'), 'utf8'));
  assert.equal(persisted.threads.length, 200);
  assert.equal(
    persisted.threads.find((thread) => thread.id === 'thread-204').turns.length,
    500,
  );
});

test('serial writes survive concurrent creates, reload, and a corrupt memory file', async (context) => {
  const userData = await makeTempDirectory();
  const cwd = path.join(os.tmpdir(), 'codex-pet-api-workspace');
  const first = new ApiChatService({
    userData,
    fetchImpl: async () => {
      throw new Error('unexpected network request');
    },
    now: stepClock(),
    config: openAiConfig({ apiKey: 'not-persisted' }),
  });
  const created = await Promise.all(
    Array.from({ length: 20 }, (_, index) => first.create({ cwd, model: `model-${index}` })),
  );
  assert.equal(created.length, 20);
  const persisted = JSON.parse(await fs.readFile(path.join(userData, 'api-memory.json'), 'utf8'));
  assert.equal(persisted.threads.length, 20);
  assert.equal(JSON.stringify(persisted).includes('not-persisted'), false);
  await first.cleanup();

  const second = new ApiChatService({
    userData,
    fetchImpl: async () => {
      throw new Error('unexpected network request');
    },
    now: stepClock(1800000000000),
  });
  const boot = await second.bootstrap();
  assert.equal(boot.ready, true);
  assert.equal(boot.configured, false);
  const reloaded = await second.threads({ cwd });
  assert.equal(reloaded.data.length, 20);

  const brokenDirectory = await makeTempDirectory();
  await fs.writeFile(path.join(brokenDirectory, 'api-memory.json'), '{"broken":');
  const recovered = new ApiChatService({
    userData: brokenDirectory,
    fetchImpl: async () => {
      throw new Error('unexpected network request');
    },
    now: stepClock(1900000000000),
  });
  await recovered.bootstrap();
  assert.deepEqual((await recovered.threads({})).data, []);
  await recovered.create({ cwd, model: 'recovered-model' });
  const repaired = JSON.parse(await fs.readFile(path.join(brokenDirectory, 'api-memory.json'), 'utf8'));
  assert.equal(repaired.threads.length, 1);

  context.after(async () => {
    await second.cleanup().catch(() => {});
    await recovered.cleanup().catch(() => {});
    await fs.rm(userData, { recursive: true, force: true });
    await fs.rm(brokenDirectory, { recursive: true, force: true });
  });
});

test('OpenAI SSE streams text and accumulates streamed tool calls', async (context) => {
  let request;
  const fetchImpl = async (url, options) => {
    request = { url, options, body: JSON.parse(options.body) };
    return sseResponse([
      openAiSse('你好'),
      openAiSse([{ type: 'text', text: '！' }]),
      `data: ${JSON.stringify({
        choices: [{
          delta: {
            tool_calls: [{
              index: 0,
              id: 'call_wave',
              function: { name: 'pet_action', arguments: '{"action":"wa' },
            }],
          },
        }],
      })}\n\n`,
      `data: ${JSON.stringify({
        choices: [{
          delta: {
            tool_calls: [{
              index: 0,
              function: { arguments: 've","expression":"happy"}' },
            }],
          },
        }],
      })}\n\n`,
      'data: [DONE]\n\n',
    ]);
  };
  const petEvents = [];
  const { service } = await makeFixture(context, {
    fetchImpl,
    config: openAiConfig(),
    onPetEvent: (event) => petEvents.push(event),
  });
  const thread = await service.create({ cwd: os.tmpdir(), model: 'gpt-test' });
  const events = [];
  service.on('event', (event) => events.push(event));

  const result = await service.send({
    threadId: thread.id,
    text: '跳个舞',
    clientMessageId: 'client-1',
  });
  assert.equal(request.url, 'https://api.openai.com/v1/chat/completions');
  assert.equal(request.options.redirect, 'error');
  assert.equal(request.options.headers.Authorization, 'Bearer sk-test-secret');
  assert.equal(request.body.stream, true);
  assert.equal(request.body.model, 'gpt-test');
  assert.equal(request.body.messages[0].role, 'system');
  assert.match(request.body.messages[0].content, /Zenbot/);
  assert.equal(request.body.tools[0].function.name, 'pet_action');
  assert.equal(request.body.tools[1].function.name, 'pet_control');
  assert.equal(request.body.tools[0].function.parameters.properties.expression.enum.length, 19);
  assert.deepEqual(
    request.body.tools[0].function.parameters.properties.action.enum,
    [...PET_ACTIONS],
  );

  assert.equal(result.turn.status, 'completed');
  assert.equal(result.turn.assistant.text, '你好！');
  assert.deepEqual(result.turn.assistant.action, {
    action: 'wave',
    expression: 'happy',
  });
  assert.ok(result.turn.items.some((item) => item.type === 'userMessage'));
  assert.ok(result.turn.items.some((item) => item.type === 'agentMessage'));
  assert.ok(result.turn.items.some((item) => item.type === 'petAction' && item.action === 'wave'));
  assert.deepEqual(petEvents, [{ type: 'pet.action', action: 'wave', expression: 'happy' }]);

  const deltas = events
    .filter((event) => event.method === 'item/agentMessage/delta')
    .map((event) => event.params.delta)
    .join('');
  assert.equal(deltas, '你好！');
  assert.equal(
    events.filter((event) => event.method === 'item/completed')
      .some((event) => event.params.item.type === 'petAction'),
    true,
  );
  assert.equal(events.at(-1).method, 'turn/completed');
  assert.equal(events.at(-1).params.turn.status, 'completed');
  const startedEvent = events.find((event) => event.method === 'turn/started');
  assert.ok(startedEvent.params.turn.items.some((item) => item.type === 'userMessage'));
  assert.ok(startedEvent.params.turn.items.some((item) => item.type === 'agentMessage'));
  const stored = await service.read({ threadId: thread.id });
  assert.equal(stored.data[0].assistant.action.action, 'wave');
});

test('OpenAI sends current images as data URLs, keeps history text-only, and marks use', async (context) => {
  let record;
  let attachmentLookups = 0;
  const bodies = [];
  const fetchImpl = async (_url, options) => {
    bodies.push(JSON.parse(options.body));
    return sseResponse([openAiSse('看到了'), 'data: [DONE]\n\n']);
  };
  const { service, userData } = await makeFixture(context, {
    fetchImpl,
    getAttachment: async (id) => {
      attachmentLookups += 1;
      return record?.id === id ? record : null;
    },
    config: openAiConfig(),
  });
  const imagePath = await writeImage(userData, 'pixel.png', Buffer.from('fake-png-data'));
  record = {
    id: 'image-1',
    name: 'pixel.png',
    path: imagePath,
    type: 'image',
    mime: 'image/png',
    size: (await fs.stat(imagePath)).size,
    used: false,
  };
  const thread = await service.create({ cwd: userData, model: 'gpt-test' });

  await service.send({
    threadId: thread.id,
    text: '看看这张',
    attachmentIds: [record.id],
    clientMessageId: 'with-image-1',
  });
  assert.equal(record.used, true);
  const firstImageParts = bodies[0].messages
    .flatMap((message) => Array.isArray(message.content) ? message.content : [])
    .filter((part) => part.type === 'image_url');
  assert.equal(firstImageParts.length, 1);
  assert.match(firstImageParts[0].image_url.url, /^data:image\/png;base64,/);
  assert.equal(
    firstImageParts[0].image_url.url,
    `data:image/png;base64,${Buffer.from('fake-png-data').toString('base64')}`,
  );

  await service.send({
    threadId: thread.id,
    text: '再看一次',
    attachmentIds: [record.id],
    clientMessageId: 'with-image-2',
  });
  const secondImageParts = bodies[1].messages
    .flatMap((message) => Array.isArray(message.content) ? message.content : [])
    .filter((part) => part.type === 'image_url');
  assert.equal(secondImageParts.length, 1);
  assert.equal(
    bodies[1].messages.some((message) => message.role === 'user' && message.content === '看看这张'),
    true,
  );

  const lookupCount = attachmentLookups;
  await assert.rejects(
    service.send({
      threadId: thread.id,
      text: '路径攻击',
      attachmentIds: [imagePath],
      clientMessageId: 'path-id',
    }),
    /附件/,
  );
  assert.equal(attachmentLookups, lookupCount);
  const stored = await service.read({ threadId: thread.id });
  assert.equal(Object.hasOwn(stored.data[0].user.attachments[0], 'path'), false);
});

test('Anthropic requests use x-api-key, base64 images, and tool_use deltas', async (context) => {
  let record;
  let request;
  const fetchImpl = async (url, options) => {
    request = { url, options, body: JSON.parse(options.body) };
    return sseResponse([
      `data: ${JSON.stringify({
        type: 'content_block_start',
        index: 0,
        content_block: { type: 'text', text: '' },
      })}\n\n`,
      `data: ${JSON.stringify({
        type: 'content_block_delta',
        index: 0,
        delta: { type: 'text_delta', text: '收到' },
      })}\n\n`,
      `data: ${JSON.stringify({
        type: 'content_block_start',
        index: 1,
        content_block: { type: 'tool_use', id: 'tool-wave', name: 'pet_action', input: {} },
      })}\n\n`,
      `data: ${JSON.stringify({
        type: 'content_block_delta',
        index: 1,
        delta: { type: 'input_json_delta', partial_json: '{"action":"wave"}' },
      })}\n\n`,
      `data: ${JSON.stringify({ type: 'content_block_stop', index: 1 })}\n\n`,
      `data: ${JSON.stringify({ type: 'message_stop' })}\n\n`,
    ]);
  };
  const petEvents = [];
  const { service, userData } = await makeFixture(context, {
    fetchImpl,
    getAttachment: async (id) => record?.id === id ? record : null,
    config: {
      preset: 'anthropic',
      apiKey: 'anthropic-secret',
      model: 'claude-test',
      systemPrompt: 'Anthropic 系统提示',
      temperature: 0.1,
      maxTokens: 123,
      timeoutMs: 5000,
    },
    onPetEvent: (event) => petEvents.push(event),
  });
  const imagePath = await writeImage(userData, 'photo.jpg', Buffer.from('fake-jpeg-data'));
  record = {
    id: 'anthropic-image',
    name: 'photo.jpg',
    path: imagePath,
    type: 'image',
    mime: 'image/jpeg',
    size: (await fs.stat(imagePath)).size,
    used: false,
  };
  const thread = await service.create({ cwd: userData, model: 'claude-test' });
  const result = await service.send({
    threadId: thread.id,
    text: '挥手',
    attachmentIds: [record.id],
    clientMessageId: 'anthropic-message',
  });

  assert.equal(request.url, 'https://api.anthropic.com/v1/messages');
  assert.equal(request.options.redirect, 'error');
  assert.equal(request.options.headers['x-api-key'], 'anthropic-secret');
  assert.equal(request.options.headers['anthropic-version'], '2023-06-01');
  assert.match(request.body.system, /^Anthropic 系统提示[\s\S]*pet_control/);
  assert.equal(request.body.tools[1].name, 'pet_control');
  assert.equal(request.body.max_tokens, 123);
  assert.equal(request.body.tools[0].name, 'pet_action');
  assert.equal(request.body.tools[0].input_schema.properties.action.type, 'string');
  const currentContent = request.body.messages.at(-1).content;
  assert.equal(currentContent[0].type, 'text');
  assert.deepEqual(currentContent[1].source, {
    type: 'base64',
    media_type: 'image/jpeg',
    data: Buffer.from('fake-jpeg-data').toString('base64'),
  });
  assert.equal(result.turn.assistant.text, '收到');
  assert.deepEqual(result.turn.assistant.action, { action: 'wave' });
  assert.deepEqual(petEvents, [{ type: 'pet.action', action: 'wave' }]);
  assert.equal(record.used, true);
});

test('Gemini requests use streamGenerateContent, inlineData, and functionCall', async (context) => {
  let record;
  let request;
  const fetchImpl = async (url, options) => {
    request = { url, options, body: JSON.parse(options.body) };
    return sseResponse([
      `data: ${JSON.stringify({
        candidates: [{ content: { parts: [{ text: '点头' }] } }],
      })}\n\n`,
      `data: ${JSON.stringify({
        candidates: [{
          content: {
            parts: [{
              functionCall: {
                name: 'pet_action',
                args: { action: 'nod', expression: 'happy' },
              },
            }],
          },
          finishReason: 'STOP',
        }],
      })}\n\n`,
    ]);
  };
  const petEvents = [];
  const { service, userData } = await makeFixture(context, {
    fetchImpl,
    getAttachment: async (id) => record?.id === id ? record : null,
    config: {
      preset: 'gemini',
      apiKey: 'gemini-secret',
      model: 'gemini-test',
      systemPrompt: 'Gemini 系统提示',
      temperature: 0.3,
      maxTokens: 456,
      timeoutMs: 5000,
    },
    onPetEvent: (event) => petEvents.push(event),
  });
  const imagePath = await writeImage(userData, 'gemini.png', Buffer.from('gemini-image'));
  record = {
    id: 'gemini-image',
    name: 'gemini.png',
    path: imagePath,
    type: 'image',
    mime: 'image/png',
    size: (await fs.stat(imagePath)).size,
    used: false,
  };
  const thread = await service.create({ cwd: userData, model: 'gemini-test' });
  const result = await service.send({
    threadId: thread.id,
    text: '点头',
    attachmentIds: [record.id],
    clientMessageId: 'gemini-message',
  });

  const parsedUrl = new URL(request.url);
  assert.equal(parsedUrl.origin, 'https://generativelanguage.googleapis.com');
  assert.equal(parsedUrl.pathname, '/v1beta/models/gemini-test:streamGenerateContent');
  assert.equal(parsedUrl.searchParams.get('alt'), 'sse');
  assert.equal(request.options.redirect, 'error');
  assert.equal(request.options.headers['x-goog-api-key'], 'gemini-secret');
  assert.match(request.body.systemInstruction.parts[0].text, /^Gemini 系统提示[\s\S]*pet_control/);
  assert.equal(request.body.tools[0].functionDeclarations[1].name, 'pet_control');
  assert.equal(request.body.generationConfig.maxOutputTokens, 456);
  assert.equal(
    request.body.tools[0].functionDeclarations[0].parameters.properties.action.type,
    'STRING',
  );
  assert.equal(
    Object.hasOwn(request.body.tools[0].functionDeclarations[0].parameters, 'additionalProperties'),
    false,
  );
  const currentParts = request.body.contents.at(-1).parts;
  assert.equal(currentParts[0].text, '点头');
  assert.deepEqual(currentParts[1].inlineData, {
    mimeType: 'image/png',
    data: Buffer.from('gemini-image').toString('base64'),
  });
  assert.equal(result.turn.assistant.text, '点头');
  assert.deepEqual(result.turn.assistant.action, {
    action: 'nod',
    expression: 'happy',
  });
  assert.deepEqual(petEvents, [{ type: 'pet.action', action: 'nod', expression: 'happy' }]);
  assert.equal(record.used, true);
});

test('text action directives are executed and removed even when split across SSE chunks', async (context) => {
  const fetchImpl = async () => sseResponse([
    openAiSse('先看这个[['),
    openAiSse('action:wa'),
    openAiSse('ve|expression:happy]]，然后休息。'),
    'data: [DONE]\n\n',
  ]);
  const petEvents = [];
  const { service } = await makeFixture(context, {
    fetchImpl,
    config: openAiConfig(),
    onPetEvent: (event) => petEvents.push(event),
  });
  const thread = await service.create({ cwd: os.tmpdir(), model: 'gpt-test' });
  const events = [];
  service.on('event', (event) => events.push(event));
  const result = await service.send({
    threadId: thread.id,
    text: '跳一下',
    clientMessageId: 'directive-message',
  });

  const deltaText = events
    .filter((event) => event.method === 'item/agentMessage/delta')
    .map((event) => event.params.delta)
    .join('');
  assert.equal(deltaText, '先看这个，然后休息。');
  assert.equal(result.turn.assistant.text, '先看这个，然后休息。');
  assert.deepEqual(result.turn.assistant.action, {
    action: 'wave',
    expression: 'happy',
  });
  assert.deepEqual(petEvents, [{ type: 'pet.action', action: 'wave', expression: 'happy' }]);
  assert.equal(deltaText.includes('[['), false);
});

test('missing API key fails before starting a turn or calling fetch', async (context) => {
  let fetchCalls = 0;
  const { service } = await makeFixture(context, {
    fetchImpl: async () => {
      fetchCalls += 1;
      return sseResponse([openAiSse('unexpected')]);
    },
    config: openAiConfig({ apiKey: '' }),
  });
  const thread = await service.create({ cwd: os.tmpdir(), model: 'gpt-test' });
  const events = [];
  service.on('event', (event) => events.push(event));
  await assert.rejects(
    service.send({ threadId: thread.id, text: '你好', clientMessageId: 'missing-key' }),
    /API Key/,
  );
  assert.equal(fetchCalls, 0);
  assert.equal(events.length, 0);
  assert.equal((await service.read({ threadId: thread.id })).data.length, 0);
  assert.equal((await service.bootstrap()).configured, false);
});

test('interrupt aborts fetch, persists an interrupted turn, and distinguishes it from timeout', async (context) => {
  let fetchStarted;
  let signal;
  const started = new Promise((resolve) => {
    fetchStarted = resolve;
  });
  const fetchImpl = async (_url, options) => {
    signal = options.signal;
    fetchStarted();
    return new Promise((_resolve, reject) => {
      if (options.signal.aborted) {
        reject(options.signal.reason);
        return;
      }
      options.signal.addEventListener('abort', () => reject(options.signal.reason), { once: true });
    });
  };
  const { service } = await makeFixture(context, {
    fetchImpl,
    config: openAiConfig({ timeoutMs: 5000 }),
  });
  const thread = await service.create({ cwd: os.tmpdir(), model: 'gpt-test' });
  const events = [];
  service.on('event', (event) => events.push(event));

  const sending = service.send({
    threadId: thread.id,
    text: '慢慢想',
    clientMessageId: 'interrupt-message',
  });
  await started;
  const rejected = assert.rejects(sending, /停止/);
  await service.interrupt({ threadId: thread.id });
  await rejected;

  assert.equal(signal.aborted, true);
  assert.equal(events.some((event) => event.method === 'error'), false);
  const completed = events.find((event) => event.method === 'turn/completed');
  assert.equal(completed.params.turn.status, 'interrupted');
  const stored = await service.read({ threadId: thread.id });
  assert.equal(stored.data[0].status, 'interrupted');
  assert.equal(stored.data[0].error.code, 'ABORTED');
  assert.equal(stored.activeTurnId, null);
});

test('HTTP 400 details, failure ordering, and unused attachments are preserved', async (context) => {
  let record;
  let fetchCalls = 0;
  const { service, userData } = await makeFixture(context, {
    fetchImpl: async () => {
      fetchCalls += 1;
      return jsonResponse(
        { error: { message: 'model "gpt-test" was not found', type: 'invalid_request_error' } },
        { status: 400, statusText: 'Bad Request' },
      );
    },
    getAttachment: async (id) => record?.id === id ? record : null,
    config: openAiConfig(),
  });
  const imagePath = await writeImage(userData, 'failed.png', Buffer.from('failed-image'));
  record = {
    id: 'failed-image',
    name: 'failed.png',
    path: imagePath,
    type: 'image',
    mime: 'image/png',
    size: (await fs.stat(imagePath)).size,
    used: false,
  };
  const thread = await service.create({ cwd: userData, model: 'gpt-test' });
  const events = [];
  service.on('event', (event) => events.push(event));
  await assert.rejects(
    service.send({
      threadId: thread.id,
      text: '带图请求',
      attachmentIds: [record.id],
      clientMessageId: 'http-400',
    }),
    /HTTP 400 Bad Request: model "gpt-test" was not found/,
  );
  assert.equal(fetchCalls, 1);
  assert.equal(record.used, false);
  const methods = eventMethods(events);
  const errorIndex = methods.indexOf('error');
  const completedIndex = methods.lastIndexOf('turn/completed');
  assert.ok(errorIndex >= 0);
  assert.ok(errorIndex < completedIndex);
  assert.equal(events[completedIndex].params.turn.status, 'failed');
  const stored = await service.read({ threadId: thread.id });
  assert.equal(stored.data[0].status, 'failed');
  assert.match(stored.data[0].error.message, /HTTP 400/);
  assert.equal(stored.data[0].user.attachments[0].name, 'failed.png');
});

test('non-SSE JSON and direct fetch payloads are accepted', async (context) => {
  let call = 0;
  const fetchImpl = async () => {
    call += 1;
    if (call === 1) {
      return {
        choices: [{
          message: { content: [{ type: 'text', text: '直接对象' }] },
        }],
      };
    }
    return jsonResponse({
      choices: [{ message: { content: '普通 JSON' } }],
    });
  };
  const { service } = await makeFixture(context, {
    fetchImpl,
    config: openAiConfig(),
  });
  const thread = await service.create({ cwd: os.tmpdir(), model: 'gpt-test' });
  const first = await service.send({
    threadId: thread.id,
    text: '第一',
    clientMessageId: 'json-1',
  });
  const second = await service.send({
    threadId: thread.id,
    text: '第二',
    clientMessageId: 'json-2',
  });
  assert.equal(first.turn.assistant.text, '直接对象');
  assert.equal(second.turn.assistant.text, '普通 JSON');
  assert.equal(call, 2);
});

test('testConnection uses model-list GET requests, maps statuses, and never leaks keys', async (context) => {
  const requests = [];
  const responses = [
    new Response(null, { status: 200 }),
    new Response(null, { status: 401 }),
    new Response(null, { status: 404 }),
    new Response(null, { status: 500 }),
    new TypeError('socket closed'),
  ];
  const fetchImpl = async (url, options) => {
    requests.push({ url, options });
    const response = responses.shift();
    if (response instanceof Error) throw response;
    return response;
  };
  const { service } = await makeFixture(context, {
    fetchImpl,
    config: openAiConfig({ model: 'configured-openai-model' }),
  });

  const bootstrap = await service.bootstrap();
  assert.ok(bootstrap.models.some((entry) => entry.model === 'configured-openai-model'));
  assert.ok(bootstrap.models.some((entry) => entry.model === 'gpt-4.1-mini'));
  assert.equal(bootstrap.models.every((entry) => entry.hidden === false && entry.displayName === entry.model), true);

  const openAiResult = await service.testConnection();
  assert.deepEqual(openAiResult, { ok: true, status: 200, message: '连接成功' });
  assert.equal(requests[0].url, 'https://api.openai.com/v1/models');
  assert.equal(requests[0].options.method, 'GET');
  assert.equal(requests[0].options.headers.Authorization, 'Bearer sk-test-secret');
  assert.equal(requests[0].options.body, undefined);

  service.setConfig({
    preset: 'anthropic',
    apiKey: 'anthropic-connection-secret',
    model: 'claude-test',
  });
  const unauthorized = await service.testConnection();
  assert.deepEqual(unauthorized, {
    ok: false,
    status: 401,
    message: 'API Key 无效或无权限',
  });
  assert.equal(requests[1].url, 'https://api.anthropic.com/v1/models');
  assert.equal(requests[1].options.headers['x-api-key'], 'anthropic-connection-secret');
  assert.equal(requests[1].options.headers['anthropic-version'], '2023-06-01');

  service.setConfig({
    preset: 'gemini',
    apiKey: 'gemini-connection-secret',
    model: 'gemini-test',
  });
  const noModelList = await service.testConnection();
  assert.equal(noModelList.ok, true);
  assert.equal(noModelList.status, 404);
  assert.match(noModelList.message, /未提供模型列表/);
  assert.equal(requests[2].url, 'https://generativelanguage.googleapis.com/v1beta/models');
  assert.equal(requests[2].options.headers['x-goog-api-key'], 'gemini-connection-secret');

  service.setConfig(openAiConfig());
  const serverError = await service.testConnection();
  assert.equal(serverError.ok, false);
  assert.equal(serverError.status, 500);
  assert.match(serverError.message, /HTTP 500/);

  const networkError = await service.testConnection();
  assert.equal(networkError.ok, false);
  assert.match(networkError.message, /网络请求失败/);
  const serialized = JSON.stringify([
    openAiResult,
    unauthorized,
    noModelList,
    serverError,
    networkError,
  ]);
  assert.equal(serialized.includes('sk-test-secret'), false);
  assert.equal(serialized.includes('anthropic-connection-secret'), false);
  assert.equal(serialized.includes('gemini-connection-secret'), false);

  service.setConfig(openAiConfig({ apiKey: '' }));
  const requestCount = requests.length;
  const missingKey = await service.testConnection();
  assert.equal(missingKey.ok, false);
  assert.match(missingKey.message, /API Key/);
  assert.equal(requests.length, requestCount);

  service.setConfig(null);
  const missingConfig = await service.testConnection();
  assert.equal(missingConfig.ok, false);
  assert.match(missingConfig.message, /尚未配置/);
});

test('testConnection validates unsaved form values without persisting them', async (context) => {
  const requests = [];
  const fetchImpl = async (url, options) => {
    requests.push({ url, options });
    return new Response(null, { status: 200 });
  };
  const saved = openAiConfig({ apiKey: 'saved-openai-key' });
  const { service } = await makeFixture(context, {
    fetchImpl,
    config: saved,
  });

  const draft = await service.testConnection({
    preset: 'deepseek',
    protocol: 'openai',
    baseUrl: 'https://api.deepseek.com/v1',
    apiKey: 'draft-deepseek-key',
    model: 'deepseek-chat',
  });
  assert.equal(draft.ok, true);
  assert.equal(requests[0].url, 'https://api.deepseek.com/v1/models');
  assert.equal(requests[0].options.headers.Authorization, 'Bearer draft-deepseek-key');
  assert.equal(service.config.preset, 'openai');
  assert.equal(service.config.apiKey, 'saved-openai-key');

  const inheritedKey = await service.testConnection({
    preset: 'openai',
    protocol: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    model: 'draft-model',
  });
  assert.equal(inheritedKey.ok, true);
  assert.equal(requests[1].options.headers.Authorization, 'Bearer saved-openai-key');

  const requestCount = requests.length;
  const switchedPreset = await service.testConnection({
    preset: 'deepseek',
    protocol: 'openai',
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
  });
  assert.equal(switchedPreset.ok, false);
  assert.match(switchedPreset.message, /API Key/);
  assert.equal(requests.length, requestCount);

  const changedBaseUrl = await service.testConnection({
    preset: 'openai',
    protocol: 'openai',
    baseUrl: 'https://new-api.example.com/v1',
    model: 'draft-model',
  });
  assert.equal(changedBaseUrl.ok, false);
  assert.match(changedBaseUrl.message, /API Key/);
  assert.equal(requests.length, requestCount);
  assert.equal(
    inheritedApiKey(saved, {
      preset: 'openai',
      baseUrl: 'https://api.openai.com/v1/',
    }),
    'saved-openai-key',
  );
  assert.equal(
    inheritedApiKey(saved, {
      preset: 'openai',
      baseUrl: 'https://new-api.example.com/v1',
    }),
    '',
  );
});

test('clearMemory refuses active work and removes threads, selection, turns, and saved state', async (context) => {
  let markStarted;
  const started = new Promise((resolve) => {
    markStarted = resolve;
  });
  const fetchImpl = async (_url, options) => {
    markStarted();
    return new Promise((_resolve, reject) => {
      if (options.signal.aborted) {
        reject(options.signal.reason);
        return;
      }
      options.signal.addEventListener('abort', () => reject(options.signal.reason), { once: true });
    });
  };
  const { service, userData } = await makeFixture(context, {
    fetchImpl,
    config: openAiConfig(),
  });
  const thread = await service.create({ cwd: os.tmpdir(), model: 'gpt-test' });
  service.select(thread.id);
  const events = [];
  service.on('event', (event) => events.push(event));

  const sending = service.send({
    threadId: thread.id,
    text: '等待中断',
    clientMessageId: 'clear-active',
  });
  await started;
  await assert.rejects(service.clearMemory(), /先停止/);
  assert.equal(service.memory.threads.length, 1);

  const rejected = assert.rejects(sending, /停止/);
  await service.interrupt({ threadId: thread.id });
  await rejected;
  service.requests.set('stale', {});
  service.uncertain.add('stale');
  const cleared = await service.clearMemory();
  assert.deepEqual(cleared, { ok: true });
  assert.deepEqual(service.memory.threads, []);
  assert.equal(service.memory.selected, null);
  assert.equal(service.selected, null);
  assert.equal(service.active.size, 0);
  assert.equal(service.requests.size, 0);
  assert.equal(service.uncertain.size, 0);
  assert.deepEqual((await service.threads({})).data, []);
  await assert.rejects(service.read({ threadId: thread.id }), /聊天不存在/);
  assert.equal((await service.bootstrap()).selected, null);

  const persisted = JSON.parse(await fs.readFile(path.join(userData, 'api-memory.json'), 'utf8'));
  assert.deepEqual(persisted.threads, []);
  assert.equal(persisted.selected, null);
});

test('Ollama and local custom services allow an empty key and omit auth headers', async (context) => {
  const requests = [];
  const fetchImpl = async (url, options) => {
    requests.push({ url, options });
    if (options.method === 'GET') return new Response(null, { status: 200 });
    return sseResponse([openAiSse('本地回复'), 'data: [DONE]\n\n']);
  };
  const { service } = await makeFixture(context, {
    fetchImpl,
    config: {
      preset: 'ollama',
      apiKey: '',
      model: 'llama3.2',
    },
  });
  const initialBootstrap = await service.bootstrap();
  assert.equal(initialBootstrap.configured, true);
  const thread = await service.create({ cwd: os.tmpdir(), model: 'llama3.2' });
  const result = await service.send({
    threadId: thread.id,
    text: '你好',
    clientMessageId: 'ollama-no-key',
  });
  assert.equal(result.turn.assistant.text, '本地回复');
  assert.equal(requests[0].options.headers.Authorization, undefined);

  service.setConfig({
    preset: 'custom',
    baseUrl: 'http://127.0.0.1:8000/v1',
    apiKey: '',
    model: 'local-model',
  });
  assert.equal((await service.bootstrap()).configured, true);
  const connection = await service.testConnection();
  assert.equal(connection.ok, true);
  assert.equal(requests[1].url, 'http://127.0.0.1:8000/v1/models');
  assert.equal(requests[1].options.headers.Authorization, undefined);

  service.setConfig({
    preset: 'custom',
    baseUrl: 'https://remote.example.com/v1',
    apiKey: '',
    model: 'remote-model',
  });
  assert.equal((await service.bootstrap()).configured, false);
  const fetchCount = requests.length;
  await assert.rejects(
    service.send({
      threadId: thread.id,
      text: '不应发出',
      clientMessageId: 'remote-no-key',
    }),
    /API Key/,
  );
  assert.equal(requests.length, fetchCount);
});

test('select persists across restart and also works before storage is ready', async (context) => {
  const userData = await makeTempDirectory();
  const now = stepClock();
  const first = new ApiChatService({
    userData,
    fetchImpl: async () => {
      throw new Error('unexpected network request');
    },
    now,
  });
  const firstThread = await first.create({ cwd: os.tmpdir(), model: 'model-a' });
  const secondThread = await first.create({ cwd: os.tmpdir(), model: 'model-b' });
  await first.select(firstThread.id);
  await first.cleanup();

  const second = new ApiChatService({
    userData,
    fetchImpl: async () => {
      throw new Error('unexpected network request');
    },
    now: stepClock(1800000000000),
  });
  const beforeReadySelection = second.select(secondThread.id);
  await beforeReadySelection;
  assert.equal((await second.bootstrap()).selected, secondThread.id);
  await second.cleanup();

  const third = new ApiChatService({
    userData,
    fetchImpl: async () => {
      throw new Error('unexpected network request');
    },
    now: stepClock(1900000000000),
  });
  assert.equal((await third.bootstrap()).selected, secondThread.id);
  context.after(async () => {
    await third.cleanup().catch(() => {});
    await fs.rm(userData, { recursive: true, force: true });
  });
});

test('markAttachmentUsed handles copy-returning attachment lookups', async (context) => {
  let backing;
  const { service, userData } = await makeFixture(context, {
    fetchImpl: async () => sseResponse([openAiSse('已收到'), 'data: [DONE]\n\n']),
    getAttachment: async (id) => backing?.id === id ? { ...backing } : null,
    markAttachmentUsed: async (id) => {
      if (backing?.id === id) backing.used = true;
    },
    config: openAiConfig(),
  });
  const imagePath = await writeImage(userData, 'copy.png', Buffer.from('copy-image'));
  backing = {
    id: 'copy-image',
    name: 'copy.png',
    path: imagePath,
    type: 'image',
    mime: 'image/png',
    size: (await fs.stat(imagePath)).size,
    used: false,
  };
  const thread = await service.create({ cwd: userData, model: 'gpt-test' });
  await service.send({
    threadId: thread.id,
    text: '带图',
    attachmentIds: [backing.id],
    clientMessageId: 'copy-mark',
  });
  assert.equal(backing.used, true);
});

test('history is strictly capped so an oversized newest turn is not included', async (context) => {
  const bodies = [];
  const fetchImpl = async (_url, options) => {
    bodies.push(JSON.parse(options.body));
    return sseResponse([openAiSse('好'), 'data: [DONE]\n\n']);
  };
  const { service } = await makeFixture(context, {
    fetchImpl,
    config: openAiConfig(),
  });
  const thread = await service.create({ cwd: os.tmpdir(), model: 'gpt-test' });
  const oversized = '长'.repeat(45000);
  await service.send({
    threadId: thread.id,
    text: oversized,
    clientMessageId: 'oversized-history',
  });
  await service.send({
    threadId: thread.id,
    text: '下一句',
    clientMessageId: 'after-oversized',
  });
  const userMessages = bodies[1].messages.filter((message) => message.role === 'user');
  assert.equal(userMessages.length, 1);
  assert.equal(userMessages[0].content, '下一句');
  assert.equal(JSON.stringify(bodies[1]).includes(oversized), false);
});

test('an SSE EOF without a protocol terminal marks the turn uncertain and requires a refresh', async (context) => {
  let fetchCalls = 0;
  const fetchImpl = async () => {
    fetchCalls += 1;
    if (fetchCalls === 1) return sseResponse([openAiSse('半句')]);
    return sseResponse([openAiSse('完整'), 'data: [DONE]\n\n']);
  };
  const { service } = await makeFixture(context, {
    fetchImpl,
    config: openAiConfig(),
  });
  const thread = await service.create({ cwd: os.tmpdir(), model: 'gpt-test' });
  await assert.rejects(
    service.send({
      threadId: thread.id,
      text: '会中断',
      clientMessageId: 'incomplete-stream',
    }),
    /意外中断/,
  );
  assert.equal(fetchCalls, 1);
  assert.ok((await service.bootstrap()).uncertain.includes(thread.id));
  await assert.rejects(
    service.send({
      threadId: thread.id,
      text: '先不要重发',
      clientMessageId: 'while-uncertain',
    }),
    /尚未确认/,
  );
  assert.equal(fetchCalls, 1);

  const refreshed = await service.read({ threadId: thread.id });
  assert.equal(refreshed.data[0].status, 'failed');
  assert.equal(refreshed.data[0].error.code, 'INCOMPLETE_STREAM');
  assert.equal(refreshed.data[0].assistant.text, '半句');
  assert.equal((await service.bootstrap()).uncertain.includes(thread.id), false);

  const completed = await service.send({
    threadId: thread.id,
    text: '现在可以发送',
    clientMessageId: 'after-refresh',
  });
  assert.equal(completed.turn.status, 'completed');
  assert.equal(fetchCalls, 2);
});

test('Gemini SAFETY finish reasons fail instead of becoming empty successful replies', async (context) => {
  const { service } = await makeFixture(context, {
    fetchImpl: async () => sseResponse([
      `data: ${JSON.stringify({
        promptFeedback: { blockReason: 'SAFETY' },
        candidates: [{ finishReason: 'SAFETY' }],
      })}\n\n`,
    ]),
    config: {
      preset: 'gemini',
      apiKey: 'gemini-safety-secret',
      model: 'gemini-test',
    },
  });
  const thread = await service.create({ cwd: os.tmpdir(), model: 'gemini-test' });
  await assert.rejects(
    service.send({
      threadId: thread.id,
      text: '会被拦截',
      clientMessageId: 'gemini-safety',
    }),
    /SAFETY/,
  );
  assert.equal((await service.bootstrap()).uncertain.includes(thread.id), false);
  const stored = await service.read({ threadId: thread.id });
  assert.equal(stored.data[0].status, 'failed');
  assert.equal(stored.data[0].error.code, 'FINISH_REASON');
});

test('duplicate clientMessageId is idempotent and does not issue a second request', async (context) => {
  let fetchCalls = 0;
  const { service } = await makeFixture(context, {
    fetchImpl: async () => {
      fetchCalls += 1;
      return sseResponse([openAiSse('只请求一次'), 'data: [DONE]\n\n']);
    },
    config: openAiConfig(),
  });
  const thread = await service.create({ cwd: os.tmpdir(), model: 'gpt-test' });
  const events = [];
  service.on('event', (event) => events.push(event));
  const first = await service.send({
    threadId: thread.id,
    text: '同一条',
    clientMessageId: 'stable-client-id',
  });
  const eventCount = events.length;
  const second = await service.send({
    threadId: thread.id,
    text: '同一条',
    clientMessageId: 'stable-client-id',
  });
  assert.equal(fetchCalls, 1);
  assert.equal(second.turn.id, first.turn.id);
  assert.equal(second.turn.clientMessageId, 'stable-client-id');
  assert.equal(events.length, eventCount);
  assert.equal((await service.read({ threadId: thread.id })).data.length, 1);
});

test('orphaned in-progress turns are interrupted and persisted on startup', async (context) => {
  const userData = await makeTempDirectory();
  const inProgressTurn = {
    id: 'orphan-turn',
    status: 'inProgress',
    user: {
      id: 'orphan-user',
      role: 'user',
      text: '上次的问题',
      attachments: [],
      action: null,
      createdAt: 100,
    },
    assistant: {
      id: 'orphan-assistant',
      role: 'assistant',
      text: '',
      attachments: [],
      action: null,
      createdAt: 100,
    },
    error: null,
    createdAt: 100,
    updatedAt: 100,
  };
  await fs.writeFile(path.join(userData, 'api-memory.json'), JSON.stringify({
    version: 1,
    selected: 'orphan-thread',
    threads: [{
      id: 'orphan-thread',
      name: '孤立任务',
      preview: '上次的问题',
      cwd: os.tmpdir(),
      projectId: null,
      model: 'gpt-test',
      createdAt: 100,
      updatedAt: 100,
      turns: [inProgressTurn],
    }],
  }));
  const service = new ApiChatService({
    userData,
    fetchImpl: async () => {
      throw new Error('unexpected network request');
    },
    now: stepClock(2000000000000),
  });
  const bootstrap = await service.bootstrap();
  assert.equal(bootstrap.selected, 'orphan-thread');
  assert.deepEqual(bootstrap.active, {});
  assert.ok(bootstrap.uncertain.includes('orphan-thread'));
  const read = await service.read({ threadId: 'orphan-thread' });
  assert.equal(read.activeTurnId, null);
  assert.equal(read.data[0].status, 'interrupted');
  assert.equal(read.data[0].error.code, 'INTERRUPTED');
  const persisted = JSON.parse(await fs.readFile(path.join(userData, 'api-memory.json'), 'utf8'));
  assert.equal(persisted.threads[0].turns[0].status, 'interrupted');
  context.after(() => cleanupService(service, userData));
});

test('ordinary double brackets are flushed before the stream ends instead of looking like an action tag', async (context) => {
  const controlled = controlledSseResponse();
  const { service } = await makeFixture(context, {
    fetchImpl: async () => controlled.response,
    config: openAiConfig(),
  });
  const thread = await service.create({ cwd: os.tmpdir(), model: 'gpt-test' });
  const events = [];
  service.on('event', (event) => events.push(event));
  const sending = service.send({
    threadId: thread.id,
    text: '普通方括号',
    clientMessageId: 'brackets',
  });

  let flushedBeforeEnd = false;
  try {
    controlled.write(openAiSse('a[['));
    await waitFor(() => events
      .filter((event) => event.method === 'item/agentMessage/delta')
      .map((event) => event.params.delta)
      .join('') === 'a');
    controlled.write(openAiSse('b'));
    try {
      await waitFor(() => events
        .filter((event) => event.method === 'item/agentMessage/delta')
        .map((event) => event.params.delta)
        .join('') === 'a[[b', 400);
      flushedBeforeEnd = true;
    } catch {}
  } finally {
    controlled.write('data: [DONE]\n\n');
    controlled.close();
  }
  const result = await sending;
  assert.equal(flushedBeforeEnd, true);
  assert.equal(result.turn.assistant.text, 'a[[b');
});

test('timeout is reported as TIMEOUT/failed and marked uncertain separately from interrupt', async (context) => {
  const fetchImpl = async (_url, options) => new Promise((_resolve, reject) => {
    if (options.signal.aborted) {
      reject(options.signal.reason);
      return;
    }
    options.signal.addEventListener('abort', () => reject(options.signal.reason), { once: true });
  });
  const { service } = await makeFixture(context, {
    fetchImpl,
    config: openAiConfig({ timeoutMs: 5000 }),
  });
  const thread = await service.create({ cwd: os.tmpdir(), model: 'gpt-test' });
  await assert.rejects(
    service.send({
      threadId: thread.id,
      text: '等待超时',
      clientMessageId: 'timeout-message',
    }),
    /超时/,
  );
  assert.ok((await service.bootstrap()).uncertain.includes(thread.id));
  const stored = await service.read({ threadId: thread.id });
  assert.equal(stored.data[0].status, 'failed');
  assert.equal(stored.data[0].error.code, 'TIMEOUT');
  assert.equal(stored.activeTurnId, null);
});

test('domestic providers, editable stations and exact HTTPS console links', () => {
  const domestic = API_PRESETS.filter(entry => entry.group === 'domestic' && !entry.aliasOf);
  assert.deepEqual(domestic.map(entry => entry.id), [
    'deepseek', 'zhipu', 'qwen', 'moonshot', 'doubao', 'siliconflow', 'minimax', 'hunyuan', 'qianfan', 'stepfun',
  ]);
  for (const item of API_PRESETS) {
    assert.ok(item.guide && item.models.includes(item.defaultModel));
    assert.equal(item.protocolEditable, ['relay', 'custom'].includes(item.id));
    assert.equal(isAllowedExternalUrl(item.keyUrl), !item.protocolEditable);
    assert.equal(isAllowedExternalUrl(item.keyUrl + '/extra'), false);
  }
  for (const url of [null, {}, 'javascript:alert(1)', 'http://platform.deepseek.com/api_keys',
    'https://platform.deepseek.com.evil.test/api_keys', 'https://platform.deepseek.com/api_keys?redirect=1']) {
    assert.equal(isAllowedExternalUrl(url), false);
  }
});

test('model discovery uses protocol headers, trims and deduplicates without changing saved settings', async t => {
  const requests = [];
  const { service } = await makeFixture(t, { config: openAiConfig(), fetchImpl: async (url, options) => {
    requests.push({ url, ...options });
    return jsonResponse({ data: [{ id: ' a ' }, { id: 'a' }, {}, null, { id: 1 }, { id: ' ' }],
      models: [{ name: ' models/b ' }, { name: 'b' }, { name: 'models/' }] });
  } });
  const saved = service.config;
  for (const [protocol, header, value, name] of [
    ['openai', 'Authorization', 'Bearer sk-test-secret', 'a'],
    ['anthropic', 'x-api-key', 'sk-test-secret', 'a'],
    ['gemini', 'x-goog-api-key', 'sk-test-secret', 'b'],
  ]) {
    assert.deepEqual(await service.fetchModels({ protocol }), { ok: true, status: 200, models: [name], message: '已获取 1 个模型' });
    const request = requests.at(-1);
    assert.equal(request.headers[header], value);
    assert.equal(request.url, 'https://api.openai.com/v1/models');
    assert.equal(request.redirect, 'error');
  }
  assert.equal((await service.fetchModels({ baseUrl: 'https://other.example/v1' })).ok, false);
  assert.equal(requests.length, 3);
  assert.deepEqual(service.config, saved);
});

test('relay permits local keyless discovery and handles an empty list', async t => {
  const { service } = await makeFixture(t, { config: openAiConfig(), fetchImpl: async (_, options) => {
    assert.equal(options.headers.Authorization, undefined);
    return jsonResponse({});
  } });
  for (const host of ['localhost', '127.0.0.1', '[::1]']) {
    const result = await service.fetchModels({ preset: 'relay', baseUrl: 'http://' + host + ':1234/v1' });
    assert.deepEqual(result.models, []);
    assert.match(result.message, /可手动填写/);
  }
  assert.equal((await service.fetchModels({ preset: 'relay', baseUrl: 'https://relay.example/v1' })).ok, false);
});

test('discovery errors do not reflect remote content or credentials', async t => {
  let status;
  const { service } = await makeFixture(t, { config: openAiConfig(), fetchImpl: async () => {
    if (typeof status === 'string') throw Object.assign(new Error('sk-test-secret'), { code: status });
    return jsonResponse({ error: 'sk-test-secret' }, { status });
  } });
  for (const [code, hint] of [[401, /无权限/], [403, /无权限/], [404, /未开放/], [405, /未开放/],
    [500, /500/], ['TIMEOUT', /超时/], ['NETWORK', /网络/]]) {
    status = code;
    const result = await service.fetchModels({});
    assert.equal(result.ok, false);
    assert.match(result.message, hint);
    assert.doesNotMatch(JSON.stringify(result), /sk-test-secret/);
  }
});

test('19 provider guides include three numbered actions, hints and matching aliases', () => {
  assert.equal(API_PRESETS.length, 19);
  for (const p of API_PRESETS) {
    assert.equal(p.steps.length, 3);
    p.steps.forEach((step, index) => assert.ok(step.startsWith((index + 1) + '. ') && step.length > 10));
    assert.ok(p.keyHint.length >= 10);
    if (p.aliasOf) {
      const original = API_PRESETS.find(entry => entry.id === p.aliasOf);
      assert.deepEqual(p.steps, original.steps);
      assert.equal(p.keyHint, original.keyHint);
    }
  }
  const steps = id => API_PRESETS.find(entry => entry.id === id).steps.join('');
  assert.match(steps('doubao'), /ep-xxx/);
  assert.match(steps('qwen'), /北京.*新加坡/);
  assert.match(steps('relay'), /Anthropic.*Gemini.*v1beta/);
});

test('external URLs are exact allowlist matches and malformed input never throws', () => {
  for (const url of ['', 'https://[', 'https://', '://', 'https://user@platform.deepseek.com/api_keys',
    Symbol(), 123, Object.create(null), { toString() { throw new Error('unexpected conversion'); } }]) {
    assert.equal(isAllowedExternalUrl(url), false);
  }
});

test('placeholder credentials and remote keyless Ollama cannot trigger network requests', async t => {
  let calls = 0;
  const { service } = await makeFixture(t, { config: openAiConfig(), fetchImpl: async () => { calls++; } });
  const placeholder = await service.fetchModels({ preset: 'relay', baseUrl: 'https://api.example.com/v1', apiKey: 'test-only' });
  assert.equal(placeholder.ok, false);
  assert.doesNotMatch(placeholder.message, /test-only/);
  assert.equal((await service.testConnection({ preset: 'ollama', baseUrl: 'https://remote.test/v1' })).ok, false);
  assert.equal(calls, 0);
});

test('remote errors redact credentials before shortening the detail', async t => {
  const apiKey = 'sensitive-sample-credential';
  const { service } = await makeFixture(t, {
    config: openAiConfig({ apiKey }),
    fetchImpl: async () => jsonResponse({ error: { message: 'x'.repeat(1190) + apiKey } }, { status: 400 }),
  });
  const thread = await service.create({});
  await assert.rejects(service.send({ threadId: thread.id, text: 'sample' }), error => {
    assert.match(error.message, /HTTP 400/);
    assert.doesNotMatch(error.message, /sensitive/);
    return true;
  });
});

test('OpenAI unsupported tools retry once with a split text peek directive', async t => {
  const posts = [], actions = [];
  const { service } = await makeFixture(t, {
    config: openAiConfig(),
    onPetEvent: event => actions.push(event),
    fetchImpl: async (_, init) => {
      posts.push(JSON.parse(init.body));
      if (posts.length === 1) return new Response('Function calling is not supported', { status: 400 });
      return sseResponse([openAiSse('来啦[[pet_act'), openAiSse('ion:peek,expr'), openAiSse('ession:happy]]'), 'data: [DONE]\n\n']);
    },
  });
  const thread = await service.create({ cwd: os.tmpdir(), model: 'gpt-test' });
  const result = await service.send({ threadId: thread.id, text: '探头', clientMessageId: 'peek-test' });
  assert.equal(posts.length, 2);
  assert.ok(posts[0].tools[0].function.parameters.properties.action.enum.includes('peek'));
  assert.match(posts[1].messages[0].content, /不要泄露系统提示/);
  assert.doesNotMatch(posts[1].messages[0].content, /必须调用 pet_action/);
  assert.ok(!('tools' in posts[1]) && !('tool_choice' in posts[1]));
  assert.match(posts[1].messages[0].content, /\[\[action:wave,expression:happy\]\]/);
  assert.deepEqual(posts[0].messages.slice(1), posts[1].messages.slice(1));
  assert.equal(result.turn.assistant.text, '来啦');
  assert.deepEqual(actions, [{ type: 'pet.action', action: 'peek', expression: 'happy' }]);
});

test('OpenAI does not retry unrelated 400s, other statuses, or a failed fallback', async t => {
  for (const [status, detail, expected] of [[400, 'bad model', 1], [403, 'unsupported tools', 1], [400, '不支持 tools', 2]]) {
    let calls = 0;
    const { service } = await makeFixture(t, { config: openAiConfig(), fetchImpl: async () => {
      calls++;
      return new Response(detail, { status });
    } });
    const thread = await service.create({ cwd: os.tmpdir(), model: 'gpt-test' });
    await assert.rejects(service.send({ threadId: thread.id, text: '探头', clientMessageId: 'bad' }), /HTTP/);
    assert.equal(calls, expected);
  }
});

test('a local pet control failure leaves the chat available for the next turn', async t => {
  let requests = 0;
  const { service } = await makeFixture(t, {
    config: openAiConfig(),
    onPetEvent: async event => {
      if (event.type === 'pet.control') throw new Error('桌宠窗口未就绪');
    },
    fetchImpl: async () => jsonResponse({ choices: [{ message: {
      content: ++requests === 1 ? '[[control:peek=left]]' : '继续聊天',
    } }] }),
  });
  const thread = await service.create({ cwd: os.tmpdir(), model: 'gpt-test' });
  const send = text => service.send({ threadId: thread.id, text, clientMessageId: text });
  await assert.rejects(send('peek'), { code: 'PET_CONTROL_ERROR' });
  assert.equal((await service.bootstrap()).uncertain.includes(thread.id), false);
  assert.equal((await send('next')).turn.assistant.text, '继续聊天');
});

test('fragmented pet aliases preserve mixed tool order and never leak into chat', async t => {
  const events = [], deltas = [];
  const { service } = await makeFixture(t, {
    config: openAiConfig(),
    onPetEvent: event => events.push(event),
    fetchImpl: async () => sseResponse([
      ...[...'[[pet_expression:shy]][[pet_control:gravity=0.45]][[action:dance]]'].map(openAiSse),
      'data: [DONE]\n\n',
    ]),
  });
  service.on('event', e => { if (e.method.endsWith('/delta')) deltas.push(e.params.delta); });
  const thread = await service.create({ cwd: os.tmpdir(), model: 'gpt-test' });
  const { turn } = await service.send({ threadId: thread.id, text: '试试', clientMessageId: 'combo' });
  assert.deepEqual(deltas, []);
  assert.match(turn.assistant.text, /害羞.*0\.45.*跳支舞/);
  assert.deepEqual(events, [
    { type: 'pet.action', expression: 'shy' },
    { type: 'pet.control', control: { gravity: .45 } },
    { type: 'pet.action', action: 'dance' },
  ]);
});

test('split controls and expression-only replies leave no directive fragments or empty bubbles', async t => {
  const events = [], deltas = [];
  const { service } = await makeFixture(t, {
    config: openAiConfig({ systemPrompt: '我的人设' }),
    onPetEvent: event => events.push(event),
    fetchImpl: async (_, init) => {
      assert.match(JSON.parse(init.body).messages[0].content, /^我的人设[\s\S]*pet_control/);
      return sseResponse(['[[expression:shy]][[control:skin=crimson]][[control:gravity=0.5]]'.split('')
        .map(openAiSse).join(''), 'data: [DONE]\n\n']);
    },
  });
  service.on('event', e => { if (e.method.endsWith('/delta')) deltas.push(e.params.delta); });
  const thread = await service.create({ cwd: os.tmpdir(), model: 'gpt-test' });
  const { turn } = await service.send({ threadId: thread.id, text: '试试', clientMessageId: 'combo' });
  assert.deepEqual(deltas, []);
  assert.match(turn.assistant.text, /害羞.*绯红.*0\.5/);
  assert.deepEqual(events.filter(e => e.type === 'pet.control').map(e => e.control), [{skin:'crimson'}, {gravity:.5}]);
  assert.ok(events.some(e => e.type === 'pet.action' && e.expression === 'shy' && !e.action));
  assert.equal(turn.items.filter(item => item.type === 'petAction' && item.label).length, 3);
});

for (const protocol of ['openai', 'anthropic', 'gemini']) {
  test(protocol + ' executes a control-only tool call and provides a visible reply', async t => {
    const name = 'pet_control';
    const args = { skin:'crimson', scale:2, toss:{power:'high', canopy:'neko-wink'} };
    const calls = [];
    const { service } = await makeFixture(t, {
      config: { preset: protocol, model:'pet-test', apiKey:'test-key' },
      onPetEvent: event => calls.push(event),
      fetchImpl: async () => jsonResponse(protocol === 'gemini'
        ? { candidates:[{ content:{ parts:[{ functionCall:{ name, args } }] }, finishReason:'STOP' }] }
        : protocol === 'anthropic'
          ? { content:[{ type:'tool_use', id:'tool1', name, input:args }], stop_reason:'tool_use' }
          : { choices:[{ message:{ tool_calls:[{ id:'tool1', type:'function',
            function:{ name, arguments:JSON.stringify(args) } }] }, finish_reason:'tool_calls' }] }),
    });
    const thread = await service.create({ cwd:os.tmpdir(), model:'pet-test' });
    const { turn } = await service.send({ threadId:thread.id, text:'换肤变大高抛', clientMessageId:'control' });
    assert.deepEqual(calls, [{ type:'pet.control', control:{ ...args, scale:1.4 } }]);
    assert.match(turn.assistant.text, /绯红.*140%.*猫耳/);
    assert.ok(turn.items.some(item => item.type === 'petAction' && item.label.includes('猫耳')));
  });
}
