import test from 'node:test';
import assert from 'node:assert/strict';
import { IDLE_MOTIONS, PetStateMachine } from '../src/core/pet-state.js';
import { MOTIONS } from '../src/core/actions.js';

function machine() {
  let now = 0;
  const sm = new PetStateMachine({ now: () => now, random: () => 0.5 });
  return {
    sm,
    advance(ms) { now += ms; },
    now() { return now; },
  };
}

test('thinking, working, speaking and done flow', () => {
  const { sm, advance } = machine();
  let update = sm.handle({ type: 'session.attached' });
  assert.equal(update.state, 'idle');
  assert.equal(update.motion, 'wave');

  advance(10);
  update = sm.handle({ type: 'turn.started' });
  assert.equal(update.state, 'thinking');
  assert.equal(update.expression, 'thinking');

  update = sm.handle({ type: 'tool.started', id: 't1', name: 'exec_command', args: { cmd: 'npm test' } });
  assert.equal(update.state, 'working');
  assert.equal(update.expression, 'determined');
  assert.equal(update.status, 'shell');
  assert.match(update.bubble.text, /npm test/);
  assert.equal(update.motion, 'nod');

  update = sm.handle({ type: 'tool.finished', id: 't1', ok: true });
  assert.equal(update.state, 'thinking');

  update = sm.handle({ type: 'agent.message', text: '测试通过了。' });
  assert.equal(update.state, 'speaking');
  assert.equal(update.bubble.text, '测试通过了。');

  update = sm.handle({ type: 'turn.completed', summary: '测试通过' });
  assert.equal(update.state, 'happy');
  assert.ok(['jump', 'dance', 'spin'].includes(update.motion));
  assert.match(update.bubble.text, /完成/);

  advance(5000);
  update = sm.tick();
  assert.equal(update.state, 'idle');
});

test('waiting has priority and clears cleanly', () => {
  const { sm } = machine();
  sm.handle({ type: 'turn.started' });
  let update = sm.handle({
    type: 'approval.requested',
    id: 'a1',
    summary: '允许运行吗？',
    options: ['允许', '拒绝'],
  });
  assert.equal(update.state, 'waiting');
  assert.equal(update.status, 'ask');
  assert.equal(update.bubble.text, '允许运行吗？');

  update = sm.handle({ type: 'approval.resolved', id: 'a1' });
  assert.equal(update.state, 'thinking');
  assert.equal(update.motion, 'nod');
});

test('request_user_input becomes waiting until its call finishes', () => {
  const { sm } = machine();
  sm.handle({ type: 'turn.started' });
  let update = sm.handle({ type: 'tool.started', id: 'ask1', name: 'request_user_input' });
  assert.equal(update.state, 'waiting');
  assert.equal(update.status, 'ask');
  assert.equal(update.bubble.text, '等待你回答');

  update = sm.handle({ type: 'tool.finished', id: 'ask1', ok: true });
  assert.equal(update.state, 'thinking');
});

test('failures hold error for the configured window', () => {
  const { sm, advance } = machine();
  sm.handle({ type: 'turn.started' });
  let update = sm.handle({ type: 'turn.failed', message: '命令失败' });
  assert.equal(update.state, 'error');
  assert.equal(update.expression, 'sad');
  assert.equal(update.motion, 'shake');

  advance(3000);
  update = sm.tick();
  assert.equal(update.state, 'error');

  advance(4000);
  update = sm.tick();
  assert.equal(update.state, 'idle');
});

test('voice wake and command drive listening and thinking', () => {
  const { sm } = machine();
  let update = sm.handle({ type: 'voice.wake', keyword: '小扣小扣' });
  assert.equal(update.state, 'listening');
  assert.equal(update.expression, 'surprised');
  assert.equal(update.motion, 'turn');

  update = sm.handle({ type: 'voice.command', text: '看看测试' });
  assert.equal(update.state, 'thinking');
  assert.equal(update.bubble.text, '你说：看看测试');
});

test('touch wakes a sleeping pet and reacts', () => {
  const { sm, advance } = machine();
  sm.handle({ type: 'session.attached' });
  advance(16 * 60 * 1000);
  let update = sm.tick();
  assert.equal(update.state, 'sleeping');

  update = sm.handle({ type: 'pet.touch', kind: 'poke' });
  assert.notEqual(update.state, 'sleeping');
  assert.equal(update.expression, 'surprised');
  assert.equal(update.motion, 'hop');
});

test('idle motions include the bow and run keyframes', () => {
  assert.ok(IDLE_MOTIONS.includes('bow'));
  assert.ok(IDLE_MOTIONS.includes('run'));
  assert.equal(new Set(IDLE_MOTIONS).size, IDLE_MOTIONS.length);

  let now = 0;
  const sm = new PetStateMachine({ now: () => now, random: () => 0.95 });
  now = 44_000;
  const update = sm.tick();
  assert.equal(update.state, 'idle');
  assert.equal(update.motion, 'run');
});

test('a conversation pet.action drives a motion and transient expression', () => {
  const { sm, advance } = machine();
  let update = sm.handle({ type: 'pet.action', action: 'wave', expression: 'happy' });
  assert.equal(update.motion, 'wave');
  assert.equal(update.expression, 'happy');

  advance(2700);
  update = sm.tick();
  assert.equal(update.expression, 'neutral');
  assert.equal(sm.handle({ type: 'pet.action', action: 'not-a-motion' }).motion, null);
  assert.equal(sm.handle({ type: 'pet.action', action: 'dizzy' }).motion, null);
  assert.equal(sm.handle({ type: 'pet.action', action: 'sleep' }).motion, null);
  assert.equal(sm.handle({ type: 'pet.action', action: 'dance' }).motion, 'dance');
});

test('a fresh action cannot overtake a queued action between cooldown and tick', () => {
  let now = 10000;
  const sm = new PetStateMachine({ now: () => now, motionDispatchGapMs: 500 });
  sm.handle({ type: 'pet.action', action: 'wave' });
  sm.handle({ type: 'pet.action', action: 'jump' });
  now += 501;
  assert.equal(sm.handle({ type: 'pet.action', action: 'dance' }).motion, null);
  assert.equal(sm.tick().motion, 'jump');
  now += 500;
  assert.equal(sm.tick().motion, 'dance');
});

test('rapid pet.action events queue in order, emit receipts, and drop oldest on overflow', () => {
  let now = 10_000;
  const sm = new PetStateMachine({
    now: () => now,
    random: () => 0.1,
    maxMotionQueue: 2,
    motionDispatchGapMs: 500,
  });
  const receipts = [];
  sm.on('action.receipt', (receipt) => receipts.push(receipt));

  const first = sm.handle({ type: 'pet.action', id: 'a1', action: 'wave', expression: 'happy' });
  assert.equal(first.motion, 'wave');
  assert.deepEqual(receipts.at(-1), { id: 'a1', action: 'wave', status: 'played', at: 10_000 });

  sm.handle({ type: 'pet.action', id: 'a2', action: 'jump' });
  sm.handle({ type: 'pet.action', id: 'a3', action: 'spin', expression: 'excited' });
  sm.handle({ type: 'pet.action', id: 'a4', action: 'sit' });

  assert.ok(receipts.some((r) => r.id === 'a2' && r.status === 'dropped' && r.reason === 'queue-overflow'));
  assert.ok(receipts.some((r) => r.id === 'a3' && r.status === 'queued'));
  assert.ok(receipts.some((r) => r.id === 'a4' && r.status === 'queued'));

  now += 500;
  const second = sm.tick();
  assert.equal(second.motion, 'spin');
  assert.equal(second.expression, 'excited');
  assert.ok(receipts.some((r) => r.id === 'a3' && r.status === 'played'));

  now += 500;
  const third = sm.tick();
  assert.equal(third.motion, 'sit');
  assert.ok(receipts.some((r) => r.id === 'a4' && r.status === 'played'));

  sm.handle({ type: 'pet.action', id: 'bad', action: 'invalid-move' });
  assert.ok(receipts.some((r) => r.id === 'bad' && r.status === 'dropped' && r.reason === 'invalid-action'));
});

test('all supported actions survive immediate completion of the turn', () => {
  for (const action of MOTIONS) {
    const { sm, advance } = machine();
    assert.equal(sm.handle({ type: 'pet.action', action }).motion, action);
    advance(1);
    assert.equal(sm.handle({ type: 'turn.completed' }).motion, null);
  }
});

test('explicit peek survives turn completion and protects queued motions', () => {
  const { sm, advance } = machine();
  sm.handle({ type: 'turn.started' });
  advance(700); // Let the opening nod finish its 650ms dispatch interval.
  assert.equal(sm.handle({ type: 'pet.action', action: 'peek' }).motion, 'peek');
  advance(1);
  const done = sm.handle({ type: 'turn.completed' });
  assert.equal(done.motion, null);
  assert.equal(done.state, 'happy');
  assert.equal(done.bubble.tone, 'done');
  advance(3999);
  assert.equal(sm.handle({ type: 'turn.done' }).motion, null);
  advance(1);
  assert.equal(sm.handle({ type: 'turn.done' }).motion, 'spin');
  sm.handle({ type: 'pet.action', action: 'wave' });
  advance(4100);
  assert.equal(sm.handle({ type: 'turn.done' }).motion, null);
});

test('explicit expression survives completion, and a queued jump carries its requested face', () => {
  const { sm, advance } = machine();
  const face = sm.handle({ type: 'pet.action', expression:'shy' });
  assert.equal(face.explicitExpression, 'shy');
  assert.equal(face.motion, null);
  advance(1);
  const done = sm.handle({ type:'turn.done' });
  assert.equal(done.motion, null);
  assert.equal(done.expression, 'shy');
  assert.equal(done.explicitExpression, null);
  sm.handle({ type:'turn.started' });
  sm.handle({ type:'pet.action', action:'jump', expression:'happy', holdMs:1500 });
  advance(700);
  const jump = sm.tick();
  assert.equal(jump.explicitMotion, true);
  assert.equal(jump.explicitExpression, 'happy');
  assert.equal(jump.expressionHoldMs, 1500);
  assert.equal(jump.motion, 'jump');
});

