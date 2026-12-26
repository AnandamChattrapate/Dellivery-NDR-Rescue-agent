// Prints saved chats, so that we can find and correct mistakes.
// The output holds customer addresses: read it on the server and do not share it.
import { DatabaseSync } from 'node:sqlite';

const all = process.argv.includes('--all');
const db = new DatabaseSync(process.env.DB_PATH || 'ndr-rescue.db', { readOnly: true });
const istTime = (ms) => new Date(ms + 5.5 * 3_600_000).toISOString().slice(0, 19).replace('T', ' ');

const shown = {
  customer: (d) => `customer: ${d.text}`,
  agent: (d) => `agent: ${d.text}`,
  staff: (d) => `staff (${d.by}): ${d.text}`,
  ai: (d) => `  [AI: ${[d.intent, d.day, d.slot, d.language].filter(Boolean).join(', ')}]`,
  write: (d) => `  [saved to TMS: ${d.action} ${JSON.stringify(d.body ?? {})}]`,
  needs_staff: (d) => `  [NEEDS STAFF: ${d.reason}]`,
  error: (d) => `  [ERROR: ${JSON.stringify(d)}]`,
};

const reasons = {};
let count = 0;
let printed = 0;
let costUsd = 0;
for (const chat of db.prepare('SELECT id, awb, status, created_at FROM conversations ORDER BY created_at').all()) {
  const events = db.prepare('SELECT type, data FROM events WHERE conversation_id = ? ORDER BY seq').all(chat.id)
    .map((e) => ({ type: e.type, data: JSON.parse(e.data) }));
  count++;
  for (const { type, data } of events) {
    if (type === 'ai') costUsd += data.costUsd ?? 0;
    if (type === 'needs_staff') reasons[data.reason] = (reasons[data.reason] ?? 0) + 1;
  }
  if (!all && !events.some((e) => e.type === 'needs_staff' || e.type === 'error')) continue;
  printed++;
  console.log(`\n=== ${istTime(chat.created_at)} IST | ${chat.awb} | ${chat.status} | ${chat.id}`);
  for (const { type, data } of events) console.log(shown[type]?.(data) ?? `  [${type}]`);
}
console.log(`\n${printed} of ${count} chats shown. AI cost: $${costUsd.toFixed(4)}. Reasons for staff: ${JSON.stringify(reasons)}`);
