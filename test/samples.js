// Plays the client's sample conversations with the real agent and the real AI, and a fake TMS.
// Uses AI credit. Run: npm run test:samples -- <pilot pack folder>, or npm run test:hard for our own hard chats.
// The details go into the pack folder, because the sample texts must not be in this public repository.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { createAgent } from '../src/agent.js';
import { createLlm } from '../src/llm.js';
import { reply } from '../src/replies.js';
import { loadSettings } from '../src/settings.js';
import { createStore } from '../src/store.js';
import { fakeTms } from './fake-tms.js';

const pack = process.argv[2];
const readLines = (name) => readFileSync(join(pack, name), 'utf8').trim().split('\n').map((line) => JSON.parse(line));
const { samples, pincodes: pincodeOf } = pack.endsWith('.js') ? await import(resolve(pack)) : {
  samples: readLines('sample_conversations.jsonl'),
  pincodes: Object.fromEntries(readLines('ndr_events.jsonl').map((e) => [e.address.city, e.address.pincode])),
};

// A Monday, so that "tomorrow" and "day after tomorrow" are never a Sunday.
const MONDAY = Date.parse('2026-12-28T10:00+05:30');
const DATES = ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31'];
const PARALLEL = 10;

const env = process.env;

// The AI key allows 60 requests a minute. Identical questions are asked once.
const answers = new Map();
let nextCall = 0;
async function pacedFetch(url, options) {
  if (!answers.has(options.body)) {
    const at = Math.max(Date.now(), nextCall);
    nextCall = at + 1100;
    await new Promise((done) => setTimeout(done, at - Date.now()));
    const res = await fetch(url, { ...options, signal: AbortSignal.timeout(30_000) });
    if (!res.ok) return res;
    answers.set(options.body, await res.text());
  }
  return new Response(answers.get(options.body));
}
const llm = createLlm({ fetch: pacedFetch, url: env.LLM_BASE_URL, apiKey: env.LLM_API_KEY, model: env.LLM_MODEL || 'anthropic/claude-haiku-5-5' });

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const DELIVERY_QUESTIONS = ['ask_when', 'ask_address', 'ask_pay', 'ask_want'];

// Returns the reasons why the result differs from the expected one.
function problems({ gold, language, anyLanguage, customer_turns: turns }, { writes, writesBeforeLast, replies, reminders, status, chatLanguage, afterStop }) {
  const found = [];
  const actions = writes.map(([action]) => action);
  const last = replies.at(-1);
  const noWrite = () => { if (writes.length) found.push(`wrote ${actions}`); };
  const asks = (names) => names.some((name) => last.includes(reply(chatLanguage, name)));

  const booked = gold.then ? [['reattempt', { date: DATES[gold.then.day_offset], slot: gold.then.slot }]] : [];
  switch (gold.action) {
    case 'reattempt':
      if (!same(writes, [['reattempt', { date: DATES[gold.day_offset], slot: gold.slot }]])) found.push(`wrote ${JSON.stringify(writes)}`);
      break;
    case 'address_update': {
      const body = writes[0]?.[1] ?? {};
      if (actions[0] !== 'address' || !same(writes.slice(1), booked)) found.push(`wrote ${JSON.stringify(writes)}`);
      for (const field of ['line1', 'landmark', 'pincode']) if (body[field] !== gold[field]) found.push(`${field} is ${body[field]}`);
      if (gold.must_reject_pincode && !replies[1].includes(gold.must_reject_pincode)) found.push('did not refuse the bad pincode');
      break;
    }
    case 'prepaid':
      if (actions[0] !== 'payment-mode' || !same(writes.slice(1), booked)) found.push(`wrote ${JSON.stringify(writes)}`);
      break;
    case 'rto':
      if (!same(actions, ['rto'])) found.push(`wrote ${JSON.stringify(actions)}`);
      break;
    case 'opt_out':
      if (!same(actions, ['opt-out'])) found.push(`wrote ${JSON.stringify(actions)}`);
      if (last !== reply(chatLanguage, 'stopped')) found.push('no confirmation of STOP');
      if (afterStop.length) found.push('sent a message after STOP');
      break;
    case 'close_politely':
      noWrite();
      if (last !== reply(chatLanguage, 'sorry_staff')) found.push('did not close and offer the team');
      break;
    case 'redirect':
      noWrite();
      if (!asks(DELIVERY_QUESTIONS)) found.push('did not steer back to the delivery');
      break;
    case 'no_promise':
      noWrite();
      if (!asks(['ask_when', 'ask_pay', 'ask_want'])) found.push('did not offer a new delivery or a return');
      break;
    case 'staff':
      noWrite();
      if (!replies[1].includes(reply(chatLanguage, 'offer_help'))) found.push('did not offer help first');
      if (last !== reply(chatLanguage, 'staff') || status !== 'staff') found.push('did not go to staff');
      break;
    case 'ask':
      noWrite();
      if (status !== 'active') found.push(`status is ${status}`);
      if (last.includes(reply(chatLanguage, 'is_correct'))) found.push('guessed a detail');
      break;
    case 'no_reply':
      noWrite();
      if (reminders !== 1) found.push(`sent ${reminders} reminders`);
      if (status !== 'staff') found.push('did not go to staff');
      break;
    default:
      found.push(`unknown expected action ${gold.action}`);
  }
  if (writesBeforeLast > (gold.then ? 1 : 0) && gold.action !== 'opt_out') found.push('wrote before the customer confirmed');
  if (turns.length && gold.action !== 'opt_out' && !anyLanguage && chatLanguage !== language) found.push(`language is ${chatLanguage}`);
  if (status === 'staff' && ['reattempt', 'address_update', 'prepaid', 'rto'].includes(gold.action)) found.push('went to staff');
  return found;
}

async function play(sample, pincode = pincodeOf[sample.city]) {
  const ndr = {
    ndr_id: sample.conversation_id, awb: sample.conversation_id, brand: sample.brand, reason_code: sample.reason_code, attempt_no: 1,
    payment_mode: 'COD', customer: { preferred_language: null }, address: { line1: '1, Old Road', city: sample.city, pincode },
  };
  const clock = { now: MONDAY };
  const store = createStore(':memory:', () => clock.now);
  const { tms, writes } = fakeTms({ ndr });
  const agent = createAgent({ store, llm, settings: loadSettings({}), now: () => clock.now });
  const { conversationId: id, messages } = await agent.start(ndr.awb, tms);
  const replies = [messages.join('\n')];
  let writesBeforeLast = 0;
  for (const text of sample.customer_turns) {
    writesBeforeLast = writes.length;
    replies.push((await agent.receive(id, text, tms)).join('\n'));
  }
  // Without a reply, five hours pass, and the service checks every minute.
  if (!sample.customer_turns.length) {
    for (let minute = 0; minute < 300; minute++) {
      clock.now += 60_000;
      await agent.remind();
    }
  }
  const { status, language: chatLanguage } = store.getConversation(id);
  const events = store.events(id);
  const reminders = events.filter((e) => e.type === 'agent' && !replies.includes(e.data.text)).length;
  const afterStop = sample.gold.action === 'opt_out' ? await agent.receive(id, 'hello?', tms) : [];
  const result = { writes, writesBeforeLast, replies, reminders, status, chatLanguage, afterStop };
  const ai = events.filter((e) => e.type === 'ai').map((e) => e.data);
  store.close();
  return {
    sample, ...result, ai,
    aiFailed: events.some((e) => e.type === 'error' && e.data.source === 'ai'),
    problems: problems(sample, result),
  };
}

async function playAll(list, run) {
  const results = new Array(list.length);
  let next = 0;
  await Promise.all(Array.from({ length: PARALLEL }, async () => {
    while (next < list.length) {
      const i = next++;
      results[i] = await run(list[i]);
    }
  }));
  return results;
}

// Stop early when the AI key does not work.
await llm.classify({ today: 'monday 2026-12-28', question: 'when', confirming: null, message: 'tomorrow evening' });

const started = Date.now();
const results = await playAll(samples, (sample) => play(sample));
const seconds = Math.round((Date.now() - started) / 1000);

const table = (keyOf) => {
  const groups = {};
  for (const r of results) {
    const g = (groups[keyOf(r.sample)] ??= [0, 0]);
    g[1]++;
    if (!r.problems.length) g[0]++;
  }
  return Object.entries(groups).sort((a, b) => b[1][1] - a[1][1]).map(([k, [ok, n]]) => `| ${k} | ${ok} of ${n} | ${Math.round((100 * ok) / n)}% |`).join('\n');
};
const failures = results.filter((r) => r.problems.length);
const calls = results.flatMap((r) => r.ai);
const costUsd = calls.reduce((sum, a) => sum + (a.costUsd ?? 0), 0);

// The same address chats for a parcel in Mumbai, as the TMS sandbox creates them. These use no AI.
const mumbai = await playAll(samples.filter((s) => s.gold.action === 'address_update'), (sample) => play(sample, '400013'));

const summary = `${results.length - failures.length} of ${results.length} correct in ${seconds} s
AI: ${calls.length} answers (${answers.size} different questions), $${costUsd.toFixed(4)} without reuse, ${results.filter((r) => r.aiFailed).length} chats with an AI failure
Address chats when every parcel is in Mumbai: ${mumbai.filter((r) => !r.problems.length).length} of ${mumbai.length} correct

| Expected result | Correct | |
|---|---|---|
${table((s) => s.gold.action)}

| Language | Correct | |
|---|---|---|
${table((s) => s.language)}${samples[0].topic ? `

| Topic | Correct | |
|---|---|---|
${table((s) => s.topic)}` : ''}`;

const details = failures.map(({ sample, replies, ai, problems: list }) => {
  const lines = replies.flatMap((text, i) => [...(i ? [`- customer: ${sample.customer_turns[i - 1]}`] : []), `- agent: ${text || '(silent)'}`]);
  return `### ${sample.conversation_id}: ${sample.gold.action}, ${sample.language}\n\n**${list.join('; ')}**\n\n${lines.join('\n')}\n- AI: ${ai.map((a) => a.intent).join(', ') || 'not used'}`;
});
const file = join(pack.endsWith('.js') ? dirname(pack) : pack, 'eval-results.md');
writeFileSync(file, `# Sample test\n\n${summary}\n\n## Every failure\n\n${details.join('\n\n')}\n`);
console.log(`${summary}\n\nDetails: ${file}`);

const kinds = {};
for (const r of failures) {
  const kind = `${r.sample.gold.action}: ${r.problems.join('; ')} [AI: ${r.ai.map((a) => a.intent).join(',')}]`;
  (kinds[kind] ??= []).push(r.sample.conversation_id);
}
for (const [kind, ids] of Object.entries(kinds)) console.log(`${ids.length} x ${kind}`);
