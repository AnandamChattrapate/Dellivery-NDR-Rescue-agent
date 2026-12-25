import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS conversations (
    id TEXT PRIMARY KEY, awb TEXT NOT NULL, ndr_id TEXT NOT NULL, status TEXT NOT NULL,
    language TEXT NOT NULL, state TEXT NOT NULL, ndr TEXT NOT NULL, created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS events (
    seq INTEGER PRIMARY KEY, conversation_id TEXT NOT NULL, at INTEGER NOT NULL, type TEXT NOT NULL, data TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS events_by_conversation ON events (conversation_id, seq);
  CREATE TABLE IF NOT EXISTS writes (
    seq INTEGER PRIMARY KEY, key TEXT NOT NULL UNIQUE, ndr_id TEXT NOT NULL, action TEXT NOT NULL,
    body TEXT NOT NULL, status TEXT NOT NULL, at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS writes_by_ndr ON writes (ndr_id, action, seq);
`;

export function createStore(path = ':memory:', now = Date.now) {
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL');
  db.exec(SCHEMA);
  const sql = {
    addConversation: db.prepare('INSERT INTO conversations VALUES (?, ?, ?, ?, ?, ?, ?, ?)'),
    getConversation: db.prepare('SELECT * FROM conversations WHERE id = ?'),
    saveConversation: db.prepare('UPDATE conversations SET status = ?, language = ?, state = ? WHERE id = ?'),
    addEvent: db.prepare('INSERT INTO events (conversation_id, at, type, data) VALUES (?, ?, ?, ?)'),
    events: db.prepare('SELECT at, type, data FROM events WHERE conversation_id = ? ORDER BY seq'),
    silentChats: db.prepare(`SELECT id FROM conversations WHERE status = 'active' AND
      (SELECT MAX(at) FROM events WHERE conversation_id = conversations.id AND type IN ('customer', 'agent')) <= ?`),
    beginWrite: db.prepare("INSERT OR REPLACE INTO writes (key, ndr_id, action, body, status, at) VALUES (?, ?, ?, ?, 'pending', ?)"),
    finishWrite: db.prepare('UPDATE writes SET status = ? WHERE key = ?'),
    writes: db.prepare('SELECT key, action, body, status FROM writes WHERE ndr_id = ? ORDER BY seq'),
  };

  return {
    addConversation({ ndr, status, language, state }) {
      const id = randomUUID();
      sql.addConversation.run(id, ndr.awb, ndr.ndr_id, status, language, JSON.stringify(state), JSON.stringify(ndr), now());
      return id;
    },
    getConversation(id) {
      const row = sql.getConversation.get(id);
      return row ? { ...row, state: JSON.parse(row.state), ndr: JSON.parse(row.ndr) } : null;
    },
    saveConversation: ({ id, status, language, state }) =>
      sql.saveConversation.run(status, language, JSON.stringify(state), id),
    addEvent: (conversationId, type, data = {}) =>
      sql.addEvent.run(conversationId, now(), type, JSON.stringify(data)),
    events: (conversationId) => sql.events.all(conversationId).map((e) => ({ ...e, data: JSON.parse(e.data) })),
    // Active chats with no message from either side since `time`.
    silentChats: (time) => sql.silentChats.all(time).map((row) => row.id),
    // A repeated key moves to the end, so the last row is always the latest thing we asked the TMS to do.
    beginWrite: ({ key, ndrId, action, body }) => sql.beginWrite.run(key, ndrId, action, JSON.stringify(body), now()),
    finishWrite: (key, status) => sql.finishWrite.run(status, key),
    writes: (ndrId) => sql.writes.all(ndrId).map((w) => ({ ...w, body: JSON.parse(w.body) })),
    close: () => db.close(),
  };
}
