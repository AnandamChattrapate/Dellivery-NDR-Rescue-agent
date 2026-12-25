import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createStore } from '../src/store.js';

test('the chat report shows chats that need correction, or all chats', () => {
  const DB_PATH = join(mkdtempSync(join(tmpdir(), 'ndr-')), 'test.db');
  const store = createStore(DB_PATH);
  const add = (awb) => store.addConversation({ ndr: { awb, ndr_id: awb }, status: 'active', language: 'en', state: {} });
  store.addEvent(add('GOOD1'), 'customer', { text: 'hello' });
  const bad = add('BAD1');
  store.addEvent(bad, 'ai', { intent: 'unclear', costUsd: 0.0002 });
  store.addEvent(bad, 'needs_staff', { reason: 'unclear' });
  store.close();

  const report = (...args) => execFileSync(process.execPath, ['--no-warnings', 'tools/chats.js', ...args], {
    env: { ...process.env, DB_PATH }, encoding: 'utf8',
  });
  assert.match(report(), /BAD1[\s\S]*NEEDS STAFF: unclear[\s\S]*1 of 2 chats shown.*\$0\.0002/);
  assert.doesNotMatch(report(), /GOOD1/);
  assert.match(report('--all'), /GOOD1[\s\S]*2 of 2 chats shown/);
});
