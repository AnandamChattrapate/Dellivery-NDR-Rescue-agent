import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { createAgent } from '../src/agent.js';
import { createServer } from '../src/server.js';
import { loadSettings } from '../src/settings.js';
import { createStore } from '../src/store.js';
import { fakeTms } from './fake-tms.js';

const ndr = {
  ndr_id: 'NDR1', awb: 'AWB1', brand: 'Acme', reason_code: 'CUSTOMER_REFUSED', attempt_no: 1, payment_mode: 'COD',
  customer: { preferred_language: null }, address: { city: 'Mumbai', pincode: '400013' },
};

async function serve(t, evalHooks) {
  const { tms, writes } = fakeTms({ ndr });
  const llm = { classify: async () => { throw new Error('not used'); } };
  const agent = createAgent({ store: createStore(), llm, settings: loadSettings({}) });
  const server = createServer({ agent, createTms: () => tms, evalHooks }).listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = async (path, body) => {
    const res = await fetch(base + path, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) });
    return [res.status, await res.json()];
  };
  return { base, post, writes };
}

test('GET /health returns 200 and unknown paths return 404', async (t) => {
  const { base } = await serve(t, false);
  const health = await fetch(`${base}/health`);
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { status: 'ok' });
  const missing = await fetch(`${base}/missing`);
  assert.equal(missing.status, 404);
  await missing.text();
});

test('the eval endpoints return 404 when they are off', async (t) => {
  const { post } = await serve(t, false);
  assert.equal((await post('/api/eval/conversations', { awb: 'AWB1', tms_api_key: 'k' }))[0], 404);
  assert.equal((await post('/api/eval/conversations/x/messages', { text: 'hi' }))[0], 404);
});

test('the eval endpoints have the exact shapes and answer after the write', async (t) => {
  const { post, writes } = await serve(t, true);
  const [status, started] = await post('/api/eval/conversations', { awb: 'AWB1', tms_api_key: 'k' });
  assert.equal(status, 200);
  assert.deepEqual(Object.keys(started), ['conversation_id', 'messages']);
  assert.deepEqual(Object.keys(started.messages[0]), ['text']);

  const path = `/api/eval/conversations/${started.conversation_id}/messages`;
  await post(path, { text: 'no' });
  assert.deepEqual(writes, []);
  const [, replied] = await post(path, { text: 'yes' });
  assert.deepEqual(writes.map(([action]) => action), ['rto']);
  assert.deepEqual(Object.keys(replied), ['messages']);
  assert.match(replied.messages[0].text, /go back to the seller/);
});

test('bad eval requests get a clear error', async (t) => {
  const { post } = await serve(t, true);
  assert.equal((await post('/api/eval/conversations', 'not json'))[0], 400);
  assert.equal((await post('/api/eval/conversations', { awb: 'AWB1' }))[0], 400);
  assert.equal((await post('/api/eval/conversations', { awb: 'OTHER', tms_api_key: 'k' }))[0], 404);
  assert.equal((await post('/api/eval/conversations/unknown/messages', { text: 'hi' }))[0], 404);
  assert.equal((await post('/api/eval/conversations', 'x'.repeat(70_000)))[0], 413);
});
