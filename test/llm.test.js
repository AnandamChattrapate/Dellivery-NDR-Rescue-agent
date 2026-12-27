import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createLlm } from '../src/llm.js';

const GOOD = { intent: 'reschedule', day: 'tomorrow', slot: null, language: 'en' };
const answer = (content) => new Response(JSON.stringify({ choices: [{ message: { content } }], usage: { cost: 0.0002 } }));
const limited = (seconds) => new Response('{}', { status: 429, headers: { 'Retry-After': String(seconds) } });

// `replies` are used one per request, in order.
function setup(replies, options) {
  let clock = 0;
  const at = [];
  const models = [];
  const llm = createLlm({
    url: 'https://ai.test', apiKey: 'k', model: 'm',
    fetch: async (_url, { body }) => { at.push(clock); models.push(JSON.parse(body).model); return replies.shift()(); },
    now: () => clock,
    sleep: async (ms) => { clock += ms; },
    ...options,
  });
  return { llm, at, models };
}
const good = () => answer(JSON.stringify(GOOD));

test('a valid answer is returned with its cost', async () => {
  const { llm } = setup([good]);
  assert.deepEqual(await llm.classify({}), { ...GOOD, model: 'm', costUsd: 0.0002 });
});

test('empty, broken and not allowed answers are tried again, three times at most', async () => {
  const { llm } = setup([() => answer(''), () => answer(JSON.stringify({ ...GOOD, intent: 'give_refund' })), good]);
  assert.equal((await llm.classify({})).intent, 'reschedule');
  const bad = setup(Array(4).fill(() => answer('')));
  await assert.rejects(bad.llm.classify({}));
  assert.equal(bad.at.length, 3);
});

test('when the first model fails twice, the second model answers', async () => {
  const down = () => new Response('{}', { status: 503 });
  const { llm, models } = setup([down, () => answer(''), good], { fallbackModel: 'second' });
  const { intent, model } = await llm.classify({});
  assert.deepEqual([intent, model, models], ['reschedule', 'second', ['m', 'm', 'second']]);
});

test('at the request limit it waits as long as the AI service says', async () => {
  const { llm, at } = setup([() => limited(12), good]);
  await llm.classify({});
  assert.ok(at[1] >= 12_000);
});

test('it does not make the customer wait for a long limit, and does not call again before it ends', async () => {
  const { llm, at } = setup([() => limited(50), good]);
  await assert.rejects(llm.classify({}), /limit/);
  await assert.rejects(llm.classify({}), /limit/);
  assert.equal(at.length, 1);
});
