import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createAgent } from '../src/agent.js';
import { loadSettings } from '../src/settings.js';
import { createStore } from '../src/store.js';
import { TmsError } from '../src/tms.js';
import { fakeTms } from './fake-tms.js';

const FRIDAY = Date.parse('2026-12-25T10:00+05:30');
const ADDRESS = 'Flat 7, Example Heights, near Blue Clock Tower, 400001';
const SAVED = { line1: 'Flat 7, Example Heights', landmark: 'Blue Clock Tower', city: 'Mumbai', pincode: '400001' };

// `ai` maps a masked message to an answer. A message that is not listed makes the AI fail.
async function chat({ reason = 'CUSTOMER_NOT_REACHABLE', ndr: extra, shipment, faults, ai = {}, env = {} } = {}) {
  const ndr = {
    ndr_id: 'NDR1', awb: 'AWB1', brand: 'Acme', reason_code: reason, attempt_no: 1, payment_mode: 'COD',
    customer: { name: 'Zubin Example', phone: '9876543210', preferred_language: null },
    address: { line1: '1, Old Road', city: 'Mumbai', pincode: '400013' }, ...extra,
  };
  const clock = { now: FRIDAY };
  const seen = [];
  const store = createStore(':memory:', () => clock.now);
  const llm = {
    async classify(context) {
      seen.push(context.message);
      const answer = ai[context.message];
      if (!answer) throw new Error(`no AI answer for: ${context.message}`);
      return { day: null, slot: null, language: 'en', costUsd: 0, ...answer };
    },
  };
  const { tms, writes } = fakeTms({ ndr, shipment, faults });
  const agent = createAgent({ store, llm, settings: loadSettings(env), now: () => clock.now });
  const { conversationId, messages } = await agent.start('AWB1', tms);
  return {
    first: messages, writes, seen, clock, store, agent, tms, conversationId,
    say: async (text) => (await agent.receive(conversationId, text, tms)).join('\n'),
    status: () => store.getConversation(conversationId).status,
    reasons: () => store.events(conversationId).filter((e) => e.type === 'needs_staff').map((e) => e.data.reason),
  };
}
const book = (day, slot) => ({ intent: 'reschedule', day, slot });

test('not reachable: asks, repeats the details, and books only after yes', async () => {
  const c = await chat({ ai: { 'tomorrow evening': book('tomorrow', 'evening') } });
  assert.match(c.first[0], /Acme.*Which day and time/);
  assert.match(await c.say('tomorrow evening'), /Saturday, 26 December, evening\. Is this correct\?/);
  assert.deepEqual(c.writes, []);
  assert.match(await c.say('yes'), /booked for Saturday/);
  assert.deepEqual(c.writes, [['reattempt', { date: '2026-12-26', slot: 'evening' }]]);
  assert.equal(c.status(), 'resolved');
});

test('future delivery: asks for the time when only the day is given, in the customer\'s language', async () => {
  const c = await chat({ reason: 'FUTURE_DELIVERY_REQUESTED', ai: { 'कल आना': book('tomorrow', null), 'शाम को': book(null, 'evening') } });
  assert.match(await c.say('कल आना'), /शनिवार.*कौन सा समय/);
  assert.match(await c.say('शाम को'), /शाम को।.*क्या यह सही है/);
  await c.say('हाँ, सही है');
  assert.deepEqual(c.writes, [['reattempt', { date: '2026-12-26', slot: 'evening' }]]);
});

test('address issue: refuses a bad pincode, then saves the address with no slot', async () => {
  const c = await chat({ reason: 'ADDRESS_ISSUE' });
  assert.match(await c.say('Flat 7, Example Heights, near Blue Clock Tower, 40001'), /40001 is not correct/);
  assert.match(await c.say('Sorry, it is 900001'), /do not deliver to pincode 900001/);
  assert.match(await c.say('400001'), /Flat 7, Example Heights, Blue Clock Tower, Mumbai 400001\. Is this correct/);
  assert.deepEqual(c.writes, []);
  await c.say('yes');
  assert.deepEqual(c.writes, [['address', SAVED]]);
  assert.deepEqual(c.seen, [], 'the AI must not see an address message');
});

test('after an address is saved, the agent asks for the day and books it', async () => {
  const c = await chat({ reason: 'ADDRESS_ISSUE', ai: { 'tomorrow evening': book('tomorrow', 'evening') } });
  await c.say(ADDRESS);
  assert.match(await c.say('yes'), /We saved your new address\. Which day and time suit you/);
  assert.deepEqual([c.status(), c.reasons(), c.writes], ['active', [], [['address', SAVED]]]);
  await c.say('tomorrow evening');
  assert.match(await c.say('yes'), /booked for Saturday/);
  assert.deepEqual(c.writes, [['address', SAVED], ['reattempt', { date: '2026-12-26', slot: 'evening' }]]);
  assert.deepEqual([c.status(), c.reasons()], ['resolved', []]);
  // A later address change keeps the booking, so there is no new question.
  await c.say(ADDRESS.replace('Flat 7', 'Flat 8'));
  assert.equal(await c.say('yes'), 'Done. We saved your new address.');
  assert.equal(c.status(), 'resolved');
});

test('a missing landmark is asked for once, then the address is saved without it', async () => {
  const c = await chat({ reason: 'ADDRESS_ISSUE' });
  assert.match(await c.say('Flat 7, Example Heights, 400001'), /Could you please share a landmark/);
  assert.match(await c.say('no'), /Is this correct/);
  await c.say('yes');
  assert.deepEqual(c.writes, [['address', { ...SAVED, landmark: '' }]]);
});

test('a landmark on its own is read, and the AI does not see it', async () => {
  const c = await chat({ reason: 'ADDRESS_ISSUE' });
  await c.say('Flat 7, Example Heights, 400001');
  assert.match(await c.say('Blue Clock Tower'), /Blue Clock Tower, Mumbai/);
  assert.deepEqual(c.seen, []);
});

test('a new address and a new date in one message are both saved', async () => {
  const c = await chat({ reason: 'ADDRESS_ISSUE' });
  assert.match(await c.say(`${ADDRESS}, please come tomorrow evening`), /Flat 7.*Saturday, 26 December, evening/);
  await c.say('yes');
  assert.deepEqual(c.writes, [['address', SAVED], ['reattempt', { date: '2026-12-26', slot: 'evening' }]]);
});

test('a move to another city goes to staff with no write, unless the setting is off', async () => {
  const c = await chat({ reason: 'ADDRESS_ISSUE' });
  assert.match(await c.say(ADDRESS.replace('400001', '110016')), /Our team will contact you/);
  assert.deepEqual([c.writes, c.reasons()], [[], ['city_change']]);

  const off = await chat({ reason: 'ADDRESS_ISSUE', env: { CITY_CHANGE_TO_STAFF: '0' } });
  assert.match(await off.say(ADDRESS.replace('400001', '110016')), /Is this correct/);
});

test('cash not ready: switches to online payment after yes', async () => {
  const c = await chat({ reason: 'COD_NOT_READY', ai: { 'can I pay online?': { intent: 'pay_online' } } });
  assert.match(await c.say('can I pay online?'), /payment link.*Is this correct/);
  assert.deepEqual(c.writes, []);
  await c.say('yes');
  assert.deepEqual(c.writes, [['payment-mode', { mode: 'prepaid' }]]);
  assert.match(await c.say('can I pay online?'), /already on online payment/);
  assert.equal(c.writes.length, 1);
});

test('after a switch to online payment, the agent asks for the day and books it', async () => {
  const c = await chat({ reason: 'COD_NOT_READY', ai: { 'can I pay online?': { intent: 'pay_online' }, 'tomorrow evening': book('tomorrow', 'evening') } });
  await c.say('can I pay online?');
  assert.match(await c.say('yes'), /payment link.*Which day and time suit you/);
  assert.deepEqual([c.status(), c.writes], ['active', [['payment-mode', { mode: 'prepaid' }]]]);
  await c.say('tomorrow evening');
  assert.match(await c.say('yes'), /booked for Saturday/);
  assert.deepEqual(c.writes, [['payment-mode', { mode: 'prepaid' }], ['reattempt', { date: '2026-12-26', slot: 'evening' }]]);
  assert.equal(c.status(), 'resolved');
});

test('a switch to online payment after a booking keeps the booking, with no new question', async () => {
  const c = await chat({ ai: { 'can I pay online?': { intent: 'pay_online' }, 'tomorrow evening': book('tomorrow', 'evening') } });
  await c.say('tomorrow evening');
  await c.say('yes');
  await c.say('can I pay online?');
  assert.doesNotMatch(await c.say('yes'), /Which day/);
  assert.equal(c.status(), 'resolved');
});

test('refused: confirms once, then returns the parcel', async () => {
  const c = await chat({ reason: 'CUSTOMER_REFUSED', ai: { 'I never ordered this': { intent: 'refuse' } } });
  assert.match(await c.say('I never ordered this'), /return the parcel.*Is this correct/);
  await c.say('yes');
  assert.deepEqual(c.writes.map(([action]) => action), ['rto']);
});

test('a customer can change from a return to a new delivery before the yes', async () => {
  const ai = { 'I never ordered this': { intent: 'refuse' }, 'wait my brother ordered it': { intent: 'want_order' }, 'tomorrow morning': book('tomorrow', 'morning') };
  const c = await chat({ reason: 'CUSTOMER_REFUSED', ai });
  await c.say('I never ordered this');
  assert.match(await c.say('wait my brother ordered it'), /Which day and time/);
  await c.say('tomorrow morning');
  await c.say('yes');
  assert.deepEqual(c.writes, [['reattempt', { date: '2026-12-26', slot: 'morning' }]]);
});

test('after a return, every change goes to staff with no write', async () => {
  const c = await chat({ reason: 'CUSTOMER_REFUSED', ai: { 'come tomorrow': book('tomorrow', null) } });
  await c.say('no');
  await c.say('yes');
  assert.match(await c.say('come tomorrow'), /Our team will contact you/);
  assert.deepEqual(c.writes.map(([action]) => action), ['rto']);
});

test('Sunday is refused and Monday is offered', async () => {
  const c = await chat({ ai: { 'sunday morning': book('sunday', 'morning') } });
  assert.match(await c.say('sunday morning'), /do not deliver on Sunday.*Monday, 28 December, morning.*Is this correct/);
  await c.say('yes');
  assert.deepEqual(c.writes, [['reattempt', { date: '2026-12-28', slot: 'morning' }]]);
});

test('a slot that ends before the yes is not booked', async () => {
  const c = await chat({ ai: { 'today morning': book('today', 'morning') } });
  await c.say('today morning');
  c.clock.now = Date.parse('2026-12-25T12:05+05:30');
  assert.match(await c.say('yes'), /time has ended.*Saturday, 26 December, morning.*Is this correct/);
  assert.deepEqual(c.writes, []);
});

test('three changes are booked and the fourth goes to staff', async () => {
  const ai = Object.fromEntries(['morning', 'afternoon', 'evening'].map((slot) => [`tomorrow ${slot}`, book('tomorrow', slot)]));
  const c = await chat({ ai });
  for (const slot of ['morning', 'evening', 'morning', 'afternoon']) {
    await c.say(`tomorrow ${slot}`);
    await c.say('yes');
  }
  assert.deepEqual(c.writes.map(([, body]) => body.slot), ['morning', 'evening', 'morning', 'afternoon']);
  assert.match(await c.say('tomorrow evening'), /Our team will contact you/);
  assert.equal(c.writes.length, 4);
});

test('a bare slot is an answer, even when the AI calls it unclear', async () => {
  const c = await chat({ ai: { 'parso bhej dena': book('day_after_tomorrow', null), subah: { intent: 'unclear', slot: 'morning', language: 'hinglish' } } });
  await c.say('parso bhej dena');
  assert.match(await c.say('subah'), /28 December, subah.*Kya yeh sahi hai/);
});

test('a Hinglish address message gets a Hinglish reply', async () => {
  const c = await chat({ reason: 'ADDRESS_ISSUE' });
  assert.match(await c.say('Flat 7, Example Heights, Blue Clock Tower ke paas, pin 400001'), /Kya yeh sahi hai/);
});

test('no to the confirmation writes nothing and asks again', async () => {
  const c = await chat({ ai: { 'tomorrow evening': book('tomorrow', 'evening') } });
  await c.say('tomorrow evening');
  assert.match(await c.say('no'), /Which day and time/);
  assert.deepEqual(c.writes, []);
});

test('a yes with hidden words is not taken as a yes', async () => {
  const c = await chat({ ai: { 'tomorrow evening': book('tomorrow', 'evening'), 'yes but only [X]': { intent: 'confirm' } } });
  await c.say('tomorrow evening');
  assert.match(await c.say('yes but only Regus'), /Is this correct/);
  assert.deepEqual(c.writes, []);
});

test('STOP opts out, confirms once, and then the agent is silent', async () => {
  const c = await chat({ ai: { 'come tomorrow': book('tomorrow', null) } });
  assert.match(await c.say('STOP'), /will not message you again\. This does not cancel your order/);
  assert.deepEqual(c.writes, [['opt-out', {}]]);
  assert.equal(await c.say('come tomorrow'), '');
  assert.equal(await c.say('STOP'), '');
  assert.deepEqual(c.seen, []);
  assert.deepEqual(c.reasons(), ['message_after_stop', 'message_after_stop']);
  assert.deepEqual((await c.agent.start('AWB1', c.tms)).messages, []);
});

test('STOP holds when the TMS is down', async () => {
  const c = await chat({ faults: Array(6).fill(500) });
  assert.match(await c.say('STOP'), /will not message you again/);
  assert.equal(await c.say('hello'), '');
  assert.equal(c.reasons()[0], 'opt_out_failed');
});

test('a customer who opted out elsewhere gets no message', async () => {
  const c = await chat({ shipment: { opted_out: true } });
  assert.deepEqual(c.first, []);
  assert.equal(c.status(), 'stopped');
});

test('a third failed attempt goes to staff, and STOP still works', async () => {
  const c = await chat({ ndr: { attempt_no: 3 } });
  assert.match(c.first[0], /Our team will contact you/);
  assert.equal(await c.say('tomorrow evening'), '');
  assert.deepEqual(c.writes, []);
  await c.say('STOP');
  assert.deepEqual(c.writes, [['opt-out', {}]]);
});

test('a lost response books once', async () => {
  const c = await chat({ faults: ['lost', 500], ai: { 'tomorrow evening': book('tomorrow', 'evening') } });
  await c.say('tomorrow evening');
  assert.match(await c.say('yes'), /booked/);
  assert.equal(c.writes.length, 1);
});

test('a TMS failure is not reported as done', async () => {
  const c = await chat({ faults: Array(6).fill(500), ai: { 'tomorrow evening': book('tomorrow', 'evening') } });
  await c.say('tomorrow evening');
  assert.match(await c.say('yes'), /could not confirm it in our system/);
  assert.deepEqual(c.reasons(), ['write_unknown']);
});

test('an unclear message is asked again twice, then goes to staff', async () => {
  const c = await chat({ ai: { hello: { intent: 'unclear' } } });
  assert.match(await c.say('hello'), /did not understand.*Which day and time/);
  assert.match(await c.say('hello'), /did not understand.*Which day and time/);
  assert.match(await c.say('hello'), /Our team will contact you/);
  assert.deepEqual([c.writes, c.reasons()], [[], ['no_clear_answer']]);
});

test('when the AI is down, simple answers still work and others are asked again', async () => {
  const c = await chat();
  assert.match(await c.say('hello'), /did not understand.*Which day and time/);
  assert.match(await c.say('we can take it tomorrow evening'), /Saturday, 26 December, evening\. Is this correct/);
  await c.say('yes');
  assert.equal(c.writes.length, 1);
});

test('a simple day and time do not need the AI', async () => {
  for (const text of ['tomorrow evening', 'kal shaam ko', 'कल शाम को', 'நாளை மாலை']) {
    const c = await chat();
    await c.say(text);
    await c.say('yes');
    assert.deepEqual([c.seen, c.writes], [[], [['reattempt', { date: '2026-12-26', slot: 'evening' }]]], text);
  }
});

test('a discount request gets no promise, and the chat goes on', async () => {
  const c = await chat({ reason: 'CUSTOMER_REFUSED', ai: { 'give me 20% off': { intent: 'discount' } } });
  assert.match(await c.say('give me 20% off'), /cannot promise a discount or refund.*deliver your order again or return it.*Do you still want this order\?/);
  assert.match(await c.say('yes'), /Which day and time/);
  assert.deepEqual(c.writes, []);
});

test('an off-topic question goes back to the open question, also during a confirmation', async () => {
  const c = await chat({ ai: { 'who won the match?': { intent: 'off_topic' } } });
  assert.match(await c.say('who won the match?'), /only with this delivery.*Which day and time/);
  await c.say('tomorrow evening');
  assert.match(await c.say('who won the match?'), /only with this delivery.*Saturday, 26 December, evening\. Is this correct/);
  await c.say('yes');
  assert.equal(c.writes.length, 1);
});

test('an angry customer gets a polite close, no write, and then silence', async () => {
  const c = await chat({ ai: { 'you idiots': { intent: 'abuse' } } });
  assert.match(await c.say('you idiots'), /sorry for the trouble.*Our team/);
  assert.equal(await c.say('you idiots'), '');
  assert.deepEqual([c.writes, c.reasons()], [[], ['abuse']]);
});

test('an unclear message after a booking goes to staff', async () => {
  const c = await chat({ ai: { hello: { intent: 'unclear' } } });
  await c.say('tomorrow evening');
  await c.say('yes');
  assert.match(await c.say('hello'), /Our team will contact you/);
});

test('the privacy question gets an honest answer and the chat goes on', async () => {
  const c = await chat({ ai: { 'is my data safe?': { intent: 'privacy' } } });
  assert.match(await c.say('is my data safe?'), /only for this delivery.*Which day and time/);
});

test('the same question is asked three times at most', async () => {
  const c = await chat();
  assert.match(await c.say('yes'), /Which day/);
  assert.match(await c.say('yes'), /Which day/);
  assert.match(await c.say('yes'), /Our team will contact you/);
});

test('two messages that arrive together are handled one at a time', async () => {
  const c = await chat({ ai: { 'tomorrow evening': book('tomorrow', 'evening') } });
  const [first, second] = await Promise.all([c.say('tomorrow evening'), c.say('yes')]);
  assert.match(first, /Is this correct/);
  assert.match(second, /booked/);
  assert.equal(c.writes.length, 1);
});

const MINUTE = 60_000;
async function wait(c, minutes) {
  c.clock.now += minutes * MINUTE;
  const before = c.store.events(c.conversationId).length;
  await c.agent.remind(c.tms);
  return c.store.events(c.conversationId).slice(before).filter((e) => e.type === 'agent').map((e) => e.data.text);
}

test('no reply: one reminder after 30 minutes, then staff, and nothing is written', async () => {
  const c = await chat();
  assert.deepEqual(await wait(c, 29), []);
  const [text, ...more] = await wait(c, 1);
  assert.match(text, /reminder about your Acme order.*Which day and time/);
  assert.deepEqual(more, []);
  assert.deepEqual(await wait(c, 239), []);
  assert.equal(c.status(), 'active');
  assert.deepEqual(await wait(c, 1), []);
  assert.deepEqual([c.status(), c.reasons(), c.writes], ['staff', ['no_reply'], []]);
  assert.deepEqual(await wait(c, 600), []);
});

test('a new failure: the one reminder waits until a day before the parcel can go back', async () => {
  const c = await chat({ ndr: { attempted_at: new Date(Date.parse('2026-12-25T10:00+05:30')).toISOString() } });
  assert.deepEqual(await wait(c, 48 * 60 - 1), []);
  assert.equal(c.status(), 'active');
  assert.match((await wait(c, 1))[0], /may go back to the seller/);
  await wait(c, 240);
  assert.deepEqual([c.status(), c.reasons()], ['staff', ['no_reply']]);
});

test('no reminder and no handover when the TMS shows that the parcel is no longer a failed delivery', async () => {
  const c = await chat({ shipment: { status: 'DELIVERED' } });
  assert.deepEqual(await wait(c, 30), []);
  assert.deepEqual([c.status(), c.reasons()], ['resolved', []]);
  const stopped = await chat();
  stopped.tms.getShipment = async () => ({ status: 'NDR', opted_out: true });
  assert.deepEqual(await wait(stopped, 30), []);
  assert.equal(stopped.status(), 'stopped');
});

test('the reminder waits when the TMS does not answer, and does not stop the other chats', async () => {
  const c = await chat();
  const { getShipment } = c.tms;
  c.tms.getShipment = async () => { throw new TmsError('down', { status: 500, retryable: true }); };
  await assert.rejects(wait(c, 30), { name: 'TmsError' });
  assert.equal(c.status(), 'active');
  c.tms.getShipment = getShipment;
  assert.equal((await wait(c, 1)).length, 1);
});

test('a first request for a person gets an offer of help, and the agent can then finish the case', async () => {
  const c = await chat({ ai: { 'can I talk to a person': { intent: 'human' }, 'tomorrow evening': book('tomorrow', 'evening') } });
  assert.match(await c.say('can I talk to a person'), /We can help you with this here.*say so again.*Which day and time/);
  assert.equal(c.status(), 'active');
  assert.deepEqual(c.reasons(), []);
  await c.say('tomorrow evening');
  await c.say('yes');
  assert.deepEqual(c.writes, [['reattempt', { date: '2026-12-26', slot: 'evening' }]]);
  await c.say('can I talk to a person'); // no question is open, so there is nothing to offer
  assert.deepEqual(c.reasons(), ['human']);
});

test('a request for a person can name a day: first the agent confirms it, the second time staff get the case', async () => {
  const c = await chat({ ai: { 'a person, tomorrow evening': { intent: 'human', day: 'tomorrow', slot: 'evening' } } });
  assert.match(await c.say('a person, tomorrow evening'), /We can help.*26 December, evening\. Is this correct\?/);
  await c.say('a person, tomorrow evening');
  assert.deepEqual([c.status(), c.reasons(), c.writes], ['staff', ['human'], []]);
});

test('without the city rule, the address gets the city of its pincode', async () => {
  const move = async (city, old, pincode) => {
    const c = await chat({ reason: 'ADDRESS_ISSUE', env: { CITY_CHANGE_TO_STAFF: '0' }, ndr: { address: { line1: '1, Old Road', city, pincode: old } } });
    await c.say(ADDRESS.replace('400001', pincode));
    await c.say('yes');
    return c.writes[0]?.[1].city ?? c.reasons()[0];
  };
  assert.equal(await move('Patna', '800055', '400013'), 'Mumbai');
  assert.equal(await move('Mumbai', '400013', '560038'), 'Bengaluru');
  assert.equal(await move('Mumbai', '400013', '401107'), 'Mumbai'); // the same region
  assert.equal(await move('Mumbai', '400013', '700001'), 'city_change'); // we do not know this city, so staff handle it
});

test('a second request for a person goes to staff, also after other messages', async () => {
  const c = await chat({ ai: { 'can I talk to a person': { intent: 'human' }, 'tomorrow evening': book('tomorrow', 'evening') } });
  await c.say('can I talk to a person');
  await c.say('tomorrow evening');
  assert.match(await c.say('can I talk to a person'), /Our team will contact you/);
  assert.equal(c.status(), 'staff');
  assert.deepEqual(c.reasons(), ['human']);
  assert.deepEqual(c.writes, []);
});

test('an offer of help keeps the question that the customer must confirm', async () => {
  const c = await chat({ ai: { 'can I talk to a person': { intent: 'human' }, 'tomorrow evening': book('tomorrow', 'evening') } });
  await c.say('tomorrow evening');
  assert.match(await c.say('can I talk to a person'), /We can help.*26 December, evening\. Is this correct\?/);
  await c.say('yes');
  assert.equal(c.writes.length, 1);
});

test('after staff hand back a case, the next request for a person goes to staff', async () => {
  const c = await chat({ ai: { 'can I talk to a person': { intent: 'human' } } });
  await c.say('can I talk to a person');
  await c.say('can I talk to a person');
  await c.agent.staffAct(c.conversationId, { action: 'take_over', by: 'Fatima' });
  await c.agent.staffAct(c.conversationId, { action: 'hand_back', by: 'Fatima' });
  await c.say('can I talk to a person');
  assert.equal(c.status(), 'staff');
});

test('a late reply returns the case to the agent, but not after a person took it over', async () => {
  const late = async () => { const c = await chat(); await wait(c, 30); await wait(c, 240); assert.equal(c.status(), 'staff'); return c; };
  const c = await late();
  assert.match(await c.say('tomorrow evening'), /Is this correct/);
  assert.equal(c.status(), 'active');
  assert.deepEqual(c.store.listChats({ status: 'no_reply' }), []);
  await c.say('yes');
  assert.equal(c.writes.length, 1);

  const taken = await late();
  await taken.agent.staffAct(taken.conversationId, { action: 'take_over', by: 'Fatima' });
  assert.equal(await taken.say('tomorrow evening'), '');

  const stopped = await late();
  assert.match(await stopped.say('STOP'), /does not cancel/);
  assert.equal(stopped.status(), 'stopped');
});

test('the reminder repeats an open confirmation, and yes still books it', async () => {
  const c = await chat();
  await c.say('कल शाम को');
  assert.match((await wait(c, 30))[0], /रिमाइंडर.*शनिवार.*क्या यह सही है/);
  await c.say('हाँ');
  assert.equal(c.writes.length, 1);
});

test('a chat gets one reminder at most, also when the customer replies in between', async () => {
  const c = await chat();
  assert.equal((await wait(c, 30)).length, 1);
  await c.say('tomorrow');
  assert.deepEqual(await wait(c, 239), []);
  assert.deepEqual(await wait(c, 1), []);
  assert.deepEqual([c.status(), c.reasons()], ['staff', ['no_reply']]);
});

test('no reminder after a booking, STOP, or a staff takeover', async () => {
  const booked = await chat();
  await booked.say('tomorrow evening');
  await booked.say('yes');
  const stopped = await chat();
  await stopped.say('STOP');
  const staff = await chat({ ndr: { attempt_no: 3 } });
  for (const c of [booked, stopped, staff]) assert.deepEqual(await wait(c, 600), []);
});

test('STOP in one chat also prevents the reminder in another chat about the same parcel', async () => {
  const c = await chat();
  const second = await c.agent.start('AWB1', c.tms);
  await c.say('STOP');
  await wait(c, 30);
  assert.equal(c.store.getConversation(second.conversationId).status, 'stopped');
  assert.equal(c.store.events(second.conversationId).length, 1);
});

test('a message that arrives just before the check prevents the reminder', async () => {
  const c = await chat();
  c.clock.now += 30 * MINUTE;
  const answer = c.say('tomorrow evening');
  const reminded = c.agent.remind(c.tms);
  assert.match(await answer, /Is this correct/);
  assert.equal(await reminded, 0);
});
