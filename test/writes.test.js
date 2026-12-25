import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createStore } from '../src/store.js';
import { saveToTms } from '../src/writes.js';
import { fakeTms } from './fake-tms.js';

const ndr = { ndr_id: 'NDR1', awb: 'AWB1' };
const A = { date: '2026-12-26', slot: 'morning' };
const B = { date: '2026-12-26', slot: 'evening' };
const setup = (faults) => ({ ndr, action: 'reattempt', store: createStore(), ...fakeTms({ ndr, faults }) });

test('slot A to B to A reaches the TMS three times', async () => {
  const s = setup();
  for (const body of [A, B, A]) await saveToTms({ ...s, body });
  assert.deepEqual(s.writes.map(([, body]) => body), [A, B, A]);
});

test('details that are already saved are not sent again', async () => {
  const s = setup();
  assert.equal(await saveToTms({ ...s, body: A }), true);
  assert.equal(await saveToTms({ ...s, body: A }), false);
  assert.equal(s.writes.length, 1);
});

test('a write that failed with lost responses books once when it is repeated', async () => {
  const s = setup(Array(6).fill('lost'));
  await assert.rejects(saveToTms({ ...s, body: A }), { retryable: true });
  await saveToTms({ ...s, body: A });
  assert.equal(s.writes.length, 1);
});

test('going back to A after a B with an unknown result is sent', async () => {
  const s = setup([null, ...Array(6).fill('lost')]);
  await saveToTms({ ...s, body: A });
  await assert.rejects(saveToTms({ ...s, body: B }));
  await saveToTms({ ...s, body: A });
  assert.deepEqual(s.writes.map(([, body]) => body), [A, B, A]);
});

test('a restart in the middle of a write books once', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'ndr-'));
  t.after(() => rmSync(dir, { recursive: true }));
  const file = join(dir, 'test.db');
  const { tms, writes } = fakeTms({ ndr });

  const before = createStore(file);
  // The process stops after the TMS saved the booking and before we could mark it.
  const crash = { write: async (...args) => { await tms.write(...args); before.close(); throw new Error('process stopped'); } };
  await assert.rejects(saveToTms({ store: before, tms: crash, ndr, action: 'reattempt', body: A }));

  const after = createStore(file);
  assert.equal(after.writes('NDR1')[0].status, 'pending');
  await saveToTms({ store: after, tms, ndr, action: 'reattempt', body: A });
  after.close();
  assert.equal(writes.length, 1);
});
