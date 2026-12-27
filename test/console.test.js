import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { createAgent } from '../src/agent.js';
import { createConsole } from '../src/console.js';
import { createServer } from '../src/server.js';
import { loadSettings } from '../src/settings.js';
import { createStore } from '../src/store.js';
import { fakeTms } from './fake-tms.js';

const PASSWORD = 'test-only';
const START = Date.parse('2026-12-25T10:00+05:30');

async function serve(t, { password = PASSWORD, consoleOpen, reason = 'CUSTOMER_REFUSED' } = {}) {
  const ndr = {
    ndr_id: 'NDR1', awb: 'AWB1', brand: 'Acme', reason_code: reason, attempt_no: 1, payment_mode: 'COD',
    customer: { name: 'Test Person' }, address: { city: 'Mumbai', pincode: '400013' },
  };
  const clock = { now: START };
  const store = createStore(':memory:', () => clock.now);
  const { tms, writes } = fakeTms({ ndr });
  const llm = { classify: async () => ({ intent: 'human', day: null, slot: null, language: 'en', costUsd: 0.001 }) };
  const agent = createAgent({ store, llm, settings: loadSettings({}), now: () => clock.now });
  const server = createServer({ agent, createTms: () => tms, staffConsole: createConsole({ store, agent, usdToInr: 90 }), consolePassword: password, consoleOpen });
  server.listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;
  const auth = (given) => ({ Authorization: `Basic ${Buffer.from(`Fatima:${given}`).toString('base64')}` });
  const call = async (path, body, headers = { ...auth(PASSWORD), 'Content-Type': 'application/json' }) => {
    const res = await fetch(base + path, body ? { method: 'POST', headers, body: JSON.stringify(body) } : { headers });
    const text = await res.text();
    return [res.status, res.headers.get('content-type').includes('json') ? JSON.parse(text) : text];
  };
  const { conversationId: id } = await agent.start('AWB1', tms);
  return {
    call, auth, clock, id, writes, agent, store, tms,
    act: (action, text) => call(`/api/console/chats/${id}`, { action, text }),
    say: (text) => agent.receive(id, text, tms),
    list: async (query = '') => (await call(`/api/console/chats${query}`))[1],
  };
}

test('the console needs the password, and does not exist without one', async (t) => {
  const c = await serve(t);
  for (const path of ['/console', '/api/console/chats', `/api/console/chats/${c.id}`]) {
    assert.equal((await c.call(path, null, {}))[0], 401);
    assert.equal((await c.call(path, null, c.auth('wrong')))[0], 401);
    assert.equal((await c.call(path))[0], 200);
  }
  const off = await serve(t, { password: '' });
  assert.equal((await off.call('/console'))[0], 404);
  assert.equal((await off.call('/api/console/chats', null, off.auth('')))[0], 404);
});

test('an open console needs no sign-in, also when a password is set', async (t) => {
  const c = await serve(t, { consoleOpen: true });
  const json = { 'Content-Type': 'application/json' };
  assert.equal((await c.call('/console', null, {}))[0], 200);
  assert.equal((await c.call('/api/console/chats', null, {}))[0], 200);
  const [status, chat] = await c.call(`/api/console/chats/${c.id}`, { action: 'take_over' }, json);
  assert.equal(status, 200);
  assert.equal(chat.timeline.at(-1).data.by, 'Staff');
});

test('an action needs JSON, so another website cannot send it', async (t) => {
  const c = await serve(t);
  const headers = { ...c.auth(PASSWORD), 'Content-Type': 'text/plain' };
  assert.equal((await c.call(`/api/console/chats/${c.id}`, { action: 'take_over' }, headers))[0], 415);
  assert.equal((await c.act('delete'))[0], 400);
});

test('after a takeover the agent is silent and the customer sees the staff message', async (t) => {
  const c = await serve(t);
  assert.equal((await c.act('message', 'Hello'))[0], 409);
  const [, taken] = await c.act('take_over');
  assert.equal(taken.status, 'staff');
  assert.deepEqual(taken.timeline.at(-1).data, { by: 'Fatima' });
  assert.deepEqual(await c.say('yes'), []);
  await c.act('message', 'Hello, this is Fatima.');
  const seen = c.agent.history(c.id).messages;
  assert.deepEqual(seen.at(-1), { from: 'staff', by: 'Fatima', text: 'Hello, this is Fatima.', at: START });
  assert.ok(seen.some((m) => m.from === 'notice' && m.text === 'Fatima from the delivery team joined the chat.'));
  assert.deepEqual(c.writes, []);
});

test('hand back starts the first question again, and the agent then finishes the case', async (t) => {
  const c = await serve(t);
  await c.say('no');
  await c.act('take_over');
  const [, back] = await c.act('hand_back');
  assert.equal(back.status, 'active');
  assert.equal(back.timeline.at(-1).type, 'agent');
  await c.say('no');
  await c.say('yes');
  assert.deepEqual(c.writes.map(([action]) => action), ['rto']);
});

test('nobody can message a customer after STOP, but staff can mark the message as read', async (t) => {
  const c = await serve(t);
  await c.say('STOP');
  await c.say('hello?');
  assert.equal((await c.list('?status=waiting')).chats[0].waiting, 'message_after_stop');
  for (const action of ['take_over', 'message', 'hand_back']) assert.equal((await c.act(action, 'Hi'))[0], 409);
  assert.equal((await c.act('close'))[1].status, 'stopped');
  assert.deepEqual((await c.list('?status=waiting')).chats, []);
});

test('STOP still works after a takeover', async (t) => {
  const c = await serve(t);
  await c.act('take_over');
  assert.equal((await c.say('STOP')).length, 1);
  assert.equal((await c.act('message', 'Hi'))[0], 409);
});

test('the list filters chats, and a takeover removes the chat from the waiting list', async (t) => {
  const c = await serve(t);
  await c.say('can I talk to a person');
  await c.say('can I talk to a person');
  const waiting = await c.list('?status=waiting&reason=CUSTOMER_REFUSED&language=en&search=awb1');
  assert.deepEqual(waiting.chats.map((x) => [x.id, x.waiting]), [[c.id, 'human']]);
  assert.equal(waiting.metrics.waiting, 1);
  for (const query of ['?status=resolved', '?reason=ADDRESS_ISSUE', '?language=ta', '?search=other']) assert.deepEqual((await c.list(query)).chats, []);
  await c.act('take_over');
  assert.deepEqual((await c.list('?status=waiting')).chats, []);
});

test('the staff queue starts with the longest wait, and new activity does not move a case', async (t) => {
  const { store, clock, list } = await serve(t);
  const add = (awb) => store.addConversation({ ndr: { ndr_id: awb, awb, brand: 'Acme', reason_code: 'ADDRESS_ISSUE' }, status: 'active', language: 'en', state: {} });
  const at = (minute, id, type, data) => { clock.now = START + minute * 60_000; store.addEvent(id, type, data); };
  const [first, second, third] = ['OLD1', 'OLD2', 'OLD3'].map(add);
  at(1, third, 'needs_staff', { reason: 'human' });
  at(2, first, 'needs_staff', { reason: 'human' });
  at(3, second, 'needs_staff', { reason: 'abuse' });
  at(4, first, 'customer', { text: 'hello?' });
  at(5, first, 'needs_staff', { reason: 'unclear' });
  at(6, third, 'take_over', { by: 'Fatima' });
  at(7, third, 'needs_staff', { reason: 'human' });
  const { chats } = await list('?status=waiting');
  assert.deepEqual(chats.map((c) => [c.awb, c.waiting, (c.waitingSince - START) / 60_000]), [['OLD1', 'unclear', 2], ['OLD2', 'abuse', 3], ['OLD3', 'human', 7]]);
  assert.deepEqual((await list()).chats.map((c) => c.awb).slice(0, 3), ['OLD3', 'OLD1', 'OLD2']);
});

test('customers who did not reply have their own list', async (t) => {
  const c = await serve(t);
  c.clock.now += 24 * 3_600_000;
  await c.agent.remind(c.tms);
  c.clock.now += 24 * 3_600_000;
  await c.agent.remind(c.tms);
  assert.deepEqual((await c.list('?status=waiting')).chats, []);
  const { chats, metrics } = await c.list('?status=no_reply');
  assert.deepEqual(chats.map((x) => x.id), [c.id]);
  assert.deepEqual([metrics.waiting, metrics.noReply], [0, 1]);
});

test('the customer sees when the team takes the case, but no notice after STOP', async (t) => {
  const notices = (c) => c.agent.history(c.id).messages.filter((m) => m.from === 'notice').map((m) => m.text);
  const c = await serve(t);
  await c.say('can I talk to a person');
  await c.say('can I talk to a person');
  assert.deepEqual(notices(c), ['Connecting you to our delivery team.']);
  await c.act('take_over');
  await c.act('hand_back');
  assert.equal(notices(c).at(-1), 'The automatic assistant is answering again.');
  const stopped = await serve(t);
  await stopped.say('STOP');
  await stopped.say('hello?');
  assert.deepEqual(notices(stopped), []);
});

test('the metrics count parcels, time and cost', async (t) => {
  const c = await serve(t, { reason: 'CUSTOMER_NOT_REACHABLE' });
  assert.equal((await c.list()).metrics.medianMinutes, null);
  await c.say('tomorrow evening');
  c.clock.now += 30 * 60_000;
  await c.say('yes');
  const { metrics } = await c.list();
  assert.deepEqual(metrics, {
    contacted: 1, replied: 1, resolved: 1, rescued: 1, returned: 0, stopped: 0, waiting: 0, noReply: 0, rescuedPercent: 100, medianMinutes: 30, costPerRescueInr: 0,
  });
});

test('the timeline has the events of every chat about the parcel', async (t) => {
  const c = await serve(t);
  await c.say('no');
  const second = await c.agent.start('AWB1', c.tms);
  const [, shown] = await c.call(`/api/console/chats/${second.conversationId}`);
  assert.deepEqual(shown.timeline.map((e) => [e.chat === c.id, e.type]), [[true, 'agent'], [true, 'customer'], [true, 'agent'], [false, 'agent']]);
});
