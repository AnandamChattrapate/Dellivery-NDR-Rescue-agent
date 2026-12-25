import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createTmsClient, idempotencyKey } from '../src/tms.js';

const ndr = { ndr_id: 'NDR1', awb: 'AWB1' };
const morning = { date: '2026-12-26', slot: 'morning' };
const json = (status, body, headers) => new Response(JSON.stringify(body), { status, headers });

// A fake TMS with the behaviour seen in the sandbox. `faults` are used one per request, in order.
function setup({ faults = [], pages = 1 } = {}) {
  let clock = 0;
  const calls = [];
  const bookings = [];
  const replies = new Map();

  async function fetch(url, { method, headers, body }) {
    const { pathname, searchParams } = new URL(url);
    const fault = faults.shift();
    calls.push({ at: clock, method, pathname, key: headers['Idempotency-Key'], auth: headers.Authorization });
    if (fault === 500) return json(500, { error: { code: 'INTERNAL', message: 'Upstream timeout' } });
    if (fault === 429) return json(429, { error: { code: 'RATE_LIMITED' } }, { 'Retry-After': '7' });
    if (fault === 422) return json(422, { error: { code: 'BAD_SLOT', message: 'bad slot' } });

    if (method === 'GET') {
      const page = Number(searchParams.get('page'));
      return json(200, { data: [{ ndr_id: `NDR${page}` }], next_page: page < pages ? page + 1 : null });
    }
    const key = headers['Idempotency-Key'];
    if (!replies.has(key)) {
      bookings.push(JSON.parse(body));
      replies.set(key, { status: 'REATTEMPT_SCHEDULED', next_attempt: JSON.parse(body) });
    }
    if (fault === 'lost') throw new TypeError('fetch failed');
    if (fault === 'cut') return new Response('{"status":"REATT', { status: 200 });
    return json(200, replies.get(key));
  }

  const client = createTmsClient({
    baseUrl: 'https://tms.test',
    apiKey: 'test-key',
    fetch,
    now: () => clock,
    sleep: async (ms) => { clock += ms; },
    random: () => 1,
  });
  return { client, calls, bookings };
}

for (const fault of ['lost', 'cut']) {
  test(`a write whose response is ${fault} books exactly once`, async () => {
    const { client, calls, bookings } = setup({ faults: [fault, 500] });
    const result = await client.write(ndr, 'reattempt', morning);
    assert.deepEqual(result.next_attempt, morning);
    assert.deepEqual(bookings, [morning]);
    assert.equal(calls.length, 3);
    assert.equal(new Set(calls.map((c) => c.key)).size, 1);
  });
}

test('repeating a failed write later still books once', async () => {
  const { client, bookings } = setup({ faults: Array(6).fill('lost') });
  await assert.rejects(client.write(ndr, 'reattempt', morning), { name: 'TmsError', retryable: true });
  await client.write(ndr, 'reattempt', morning);
  assert.equal(bookings.length, 1);
});

test('a changed slot is sent as a new write', async () => {
  const { client, bookings } = setup();
  await client.write(ndr, 'reattempt', morning);
  await client.write(ndr, 'reattempt', { ...morning, slot: 'evening' });
  assert.deepEqual(bookings.map((b) => b.slot), ['morning', 'evening']);
});

test('the idempotency key ignores field order but not NDR, action or values', () => {
  const key = idempotencyKey('NDR1', 'reattempt', morning);
  assert.equal(idempotencyKey('NDR1', 'reattempt', { slot: 'morning', date: '2026-12-26' }), key);
  assert.notEqual(idempotencyKey('NDR2', 'reattempt', morning), key);
  assert.notEqual(idempotencyKey('NDR1', 'rto', morning), key);
  assert.notEqual(idempotencyKey('NDR1', 'reattempt', { ...morning, slot: 'evening' }), key);
});

test('backoff doubles after each 5xx and stops after six attempts', async () => {
  const { client, calls } = setup({ faults: Array(6).fill(500) });
  await assert.rejects(client.getShipment('AWB1'), { status: 500, code: 'INTERNAL', retryable: true });
  assert.deepEqual(calls.map((c) => c.at), [0, 250, 750, 1750, 3750, 7750]);
});

test('429 waits for Retry-After and holds back other requests', async () => {
  const { client, calls } = setup({ faults: [429] });
  await Promise.all([client.getPincode('400001'), client.getPincode('400002')]);
  assert.equal(calls.length, 3);
  assert.ok(calls.at(-1).at >= 7000);
});

test('a 4xx error is not retried', async () => {
  const { client, calls } = setup({ faults: [422] });
  await assert.rejects(client.write(ndr, 'reattempt', morning), { status: 422, code: 'BAD_SLOT', retryable: false });
  assert.equal(calls.length, 1);
});

test('pagination reads every page and never exceeds 30 requests in 60 seconds', async () => {
  const { client, calls } = setup({ pages: 65 });
  const ids = [];
  for await (const item of client.listNdrs()) ids.push(item.ndr_id);
  assert.deepEqual(ids, Array.from({ length: 65 }, (_, i) => `NDR${i + 1}`));
  for (let i = 30; i < calls.length; i++) assert.ok(calls[i].at - calls[i - 30].at >= 60_000);
});
