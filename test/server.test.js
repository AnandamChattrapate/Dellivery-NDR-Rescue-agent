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

async function serve(t, evalHooks, store = createStore()) {
  const { tms, writes } = fakeTms({ ndr });
  const llm = { classify: async () => { throw new Error('not used'); } };
  const agent = createAgent({ store, llm, settings: loadSettings({}) });
  const server = createServer({ agent, createTms: () => tms, evalHooks }).listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = async (path, body) => {
    const res = await fetch(base + path, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) });
    return [res.status, await res.json()];
  };
  return { base, post, writes, agent, tms };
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

test('the chat page shows the chat to the customer and nothing internal', async (t) => {
  const { base, post, writes, agent, tms } = await serve(t, false);
  const { conversationId: id } = await agent.start('AWB1', tms);
  const page = await fetch(`${base}/chat/${id}`);
  assert.match(page.headers.get('content-type'), /text\/html/);
  assert.match(page.headers.get('content-security-policy'), /default-src 'none'/);
  assert.match(await page.text(), /id="messages"/);

  const path = `/api/chat/${id}/messages`;
  await post(path, { text: 'no' });
  const [status, replied] = await post(path, { text: 'yes' });
  assert.equal(status, 200);
  assert.match(replied.messages[0].text, /go back to the seller/);
  assert.deepEqual(writes.map(([action]) => action), ['rto']);

  const history = await (await fetch(base + path)).json();
  assert.deepEqual(Object.keys(history), ['brand', 'messages']);
  assert.deepEqual(history.messages.map((m) => m.from), ['agent', 'customer', 'agent', 'customer', 'agent']);
  assert.deepEqual(Object.keys(history.messages[0]), ['from', 'text', 'at']);
});

test('the chat API refuses unknown chats and bad messages', async (t) => {
  const { base, post, agent, tms } = await serve(t, false);
  const { conversationId: id } = await agent.start('AWB1', tms);
  const unknown = await fetch(`${base}/api/chat/unknown/messages`);
  assert.equal(unknown.status, 404);
  await unknown.text();
  assert.equal((await post('/api/chat/unknown/messages', { text: 'hi' }))[0], 404);
  assert.equal((await post(`/api/chat/${id}/messages`, { text: ' ' }))[0], 400);
  assert.equal((await post(`/api/chat/${id}/messages`, { text: 'x'.repeat(2001) }))[0], 400);
});

test('a chat page still works after a restart', async (t) => {
  const store = createStore();
  const before = await serve(t, true, store);
  const [, { conversation_id: id }] = await before.post('/api/eval/conversations', { awb: 'AWB1', tms_api_key: 'k' });
  const after = await serve(t, true, store);
  const [status, replied] = await after.post(`/api/chat/${id}/messages`, { text: 'STOP' });
  assert.equal(status, 200);
  assert.match(replied.messages[0].text, /not message you again/);
  assert.deepEqual(after.writes.map(([action]) => action), ['opt-out']);
});

test('a slow answer sends spaces first, and is still valid JSON', async (t) => {
  let finish;
  const agent = { start: () => new Promise((resolve, reject) => { finish = { resolve, reject }; }) };
  const server = createServer({ agent, createTms: () => ({}), evalHooks: true, keepAliveMs: 1 }).listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  const open = () => fetch(`http://127.0.0.1:${server.address().port}/api/eval/conversations`, {
    method: 'POST', body: JSON.stringify({ awb: 'AWB1', tms_api_key: 'k' }),
  });
  const slow = await open(); // resolves with the first byte, before the agent has finished
  finish.resolve({ conversationId: 'c1', messages: ['Hello'] });
  assert.deepEqual(await slow.json(), { conversation_id: 'c1', messages: [{ text: 'Hello' }] });

  const failed = await open();
  finish.reject(new Error('broken'));
  await assert.rejects(failed.text());
});
