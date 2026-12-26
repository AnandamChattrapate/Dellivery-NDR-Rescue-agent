import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPoller } from '../src/poller.js';
import { createStore } from '../src/store.js';

const NOW = Date.parse('2026-12-25T10:00Z');
const MINUTE = 60_000;

// A case list with 50 cases on each page, as in the TMS.
function setup(count) {
  const clock = { now: NOW };
  const make = (n, minutesAgo) => ({ ndr_id: `N${n}`, awb: `A${n}`, attempted_at: new Date(clock.now - minutesAgo * MINUTE).toISOString() });
  const cases = Array.from({ length: count }, (_, i) => make(i, 600));
  const store = createStore(':memory:', () => clock.now);
  const started = [];
  const pages = [];
  const failing = new Set();
  const tms = {
    async getNdrPage(page) {
      pages.push(page);
      const data = cases.slice((page - 1) * 50, page * 50);
      return { data, total: cases.length, next_page: page * 50 < cases.length ? page + 1 : null };
    },
  };
  const agent = {
    async start(awb) {
      if (failing.has(awb)) throw new Error('TMS is down');
      started.push(awb);
    },
  };
  const create = () => createPoller({ tms, store, agent, now: () => clock.now, sleep: async () => {}, log: () => {} });
  return { clock, cases, store, started, pages, failing, make, create, poll: create() };
}

test('the first read messages nobody with an old failure, but starts a recent one', async () => {
  const p = setup(120);
  p.cases.push(p.make('new', 10));
  await p.poll();
  assert.deepEqual(p.started, ['Anew']);
  assert.deepEqual(p.pages, [1, 2, 3]);
});

test('a new case gets one chat, and only the end of the list is read', async () => {
  const p = setup(120);
  await p.poll();
  p.pages.length = 0;
  p.cases.push(p.make('new', 1));
  await p.poll();
  await p.poll();
  assert.deepEqual(p.started, ['Anew']);
  assert.deepEqual(p.pages, [3, 3]);
});

test('finds new cases when the list became shorter', async () => {
  const p = setup(120);
  await p.poll();
  p.cases.splice(0, 40);
  p.cases.push(p.make('new', 1));
  await p.poll();
  assert.deepEqual(p.started, ['Anew']);
});

test('a failed start is tried again', async () => {
  const p = setup(10);
  await p.poll();
  p.cases.push(p.make('new', 1));
  p.failing.add('Anew');
  await p.poll();
  assert.deepEqual(p.started, []);
  p.failing.clear();
  await p.poll();
  assert.deepEqual(p.started, ['Anew']);
});

test('after a restart it starts what it missed, and nothing twice', async () => {
  const p = setup(120);
  await p.poll();
  p.cases.unshift(p.make('missed', 90));
  p.store.addConversation({ ndr: { ndr_id: 'Nhas', awb: 'Ahas' }, status: 'active', language: 'en', state: {} });
  p.cases.push(p.make('has', 1));
  await p.create()();
  assert.deepEqual(p.started, ['Amissed']);
});

test('reads the whole list again after an hour', async () => {
  const p = setup(120);
  await p.poll();
  p.cases.unshift(p.make('early', 1));
  p.clock.now += 59 * MINUTE;
  await p.poll();
  assert.deepEqual(p.started, []);
  p.clock.now += MINUTE;
  await p.poll();
  assert.deepEqual(p.started, ['Aearly']);
});
