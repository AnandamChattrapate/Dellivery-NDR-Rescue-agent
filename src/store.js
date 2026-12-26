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
  CREATE INDEX IF NOT EXISTS conversations_by_ndr ON conversations (ndr_id);
  CREATE TABLE IF NOT EXISTS seen_cases (ndr_id TEXT PRIMARY KEY, at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS poller (id INTEGER PRIMARY KEY CHECK (id = 1), last_page INTEGER);
`;

// The reason why staff must look at a chat. Null after a person takes it over or closes it, or after a late reply.
const OPEN_NEEDS = `FROM events e WHERE e.conversation_id = c.id AND e.type = 'needs_staff'
  AND e.seq > COALESCE((SELECT MAX(seq) FROM events WHERE conversation_id = c.id AND type IN ('take_over', 'close', 'customer_back')), 0)`;
const WAITING = `(SELECT json_extract(e.data, '$.reason') ${OPEN_NEEDS} ORDER BY e.seq DESC LIMIT 1)`;
const SAVED = "SELECT ndr_id FROM writes WHERE status = 'done' AND action";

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
    listChats: db.prepare(`SELECT * FROM (
      SELECT c.id, c.awb, c.status, c.language, c.created_at AS createdAt, json_extract(c.ndr, '$.brand') AS brand,
        json_extract(c.ndr, '$.reason_code') AS reason, ${WAITING} AS waiting, (SELECT MIN(e.at) ${OPEN_NEEDS}) AS waitingSince,
        COALESCE((SELECT MAX(at) FROM events WHERE conversation_id = c.id), c.created_at) AS lastAt
      FROM conversations c)
      WHERE (:status = '' OR status = :status OR (:status = 'waiting' AND waiting <> 'no_reply') OR (:status = 'no_reply' AND waiting = 'no_reply'))
        AND (:reason = '' OR reason = :reason) AND (:language = '' OR language = :language)
        AND (:search = '' OR instr(lower(awb || ' ' || brand), lower(:search)) > 0)
      ORDER BY CASE WHEN :status IN ('waiting', 'no_reply') THEN waitingSince END, lastAt DESC LIMIT 200`),
    parcelEvents: db.prepare(`SELECT e.conversation_id AS chat, e.at, e.type, e.data FROM events e
      JOIN conversations c ON c.id = e.conversation_id WHERE c.ndr_id = ? ORDER BY e.seq`),
    metrics: db.prepare(`SELECT
      (SELECT COUNT(DISTINCT c.ndr_id) FROM conversations c JOIN events e ON e.conversation_id = c.id AND e.type = 'agent') AS contacted,
      (SELECT COUNT(DISTINCT c.ndr_id) FROM conversations c JOIN events e ON e.conversation_id = c.id AND e.type = 'customer') AS replied,
      (SELECT COUNT(DISTINCT ndr_id) FROM conversations WHERE status = 'resolved') AS resolved,
      (SELECT COUNT(DISTINCT ndr_id) FROM conversations WHERE status = 'stopped') AS stopped,
      (SELECT COUNT(DISTINCT ndr_id) FROM (${SAVED} IN ('reattempt', 'address', 'payment-mode') EXCEPT ${SAVED} = 'rto')) AS rescued,
      (SELECT COUNT(DISTINCT ndr_id) FROM (${SAVED} = 'rto')) AS returned,
      (SELECT COUNT(*) FROM conversations c WHERE ${WAITING} <> 'no_reply') AS waiting,
      (SELECT COUNT(*) FROM conversations c WHERE ${WAITING} = 'no_reply') AS noReply,
      (SELECT COALESCE(SUM(json_extract(data, '$.costUsd')), 0) FROM events WHERE type = 'ai') AS costUsd`),
    resolvedMs: db.prepare(`SELECT MAX(e.at) - MIN(c.created_at) AS ms FROM conversations c
      JOIN events e ON e.conversation_id = c.id AND e.type IN ('write', 'close') WHERE c.status = 'resolved' GROUP BY c.ndr_id`),
    hasChat: db.prepare('SELECT 1 FROM conversations WHERE ndr_id = ? LIMIT 1'),
    isSeen: db.prepare('SELECT 1 FROM seen_cases WHERE ndr_id = ?'),
    markSeen: db.prepare('INSERT OR IGNORE INTO seen_cases VALUES (?, ?)'),
    lastPage: db.prepare('SELECT last_page FROM poller'),
    saveLastPage: db.prepare('INSERT OR REPLACE INTO poller VALUES (1, ?)'),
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
    listChats: ({ status = '', reason = '', language = '', search = '' } = {}) =>
      sql.listChats.all({ status, reason, language, search }).map((row) => ({ ...row })),
    parcelEvents: (ndrId) => sql.parcelEvents.all(ndrId).map((e) => ({ ...e, data: JSON.parse(e.data) })),
    metrics: () => ({ ...sql.metrics.get(), resolvedMs: sql.resolvedMs.all().map((row) => row.ms) }),
    hasChat: (ndrId) => Boolean(sql.hasChat.get(ndrId)),
    isSeen: (ndrId) => Boolean(sql.isSeen.get(ndrId)),
    markSeen: (ndrId) => sql.markSeen.run(ndrId, now()),
    // Null until the first full read of the case list has finished.
    lastPage: () => sql.lastPage.get()?.last_page ?? null,
    saveLastPage: (page) => sql.saveLastPage.run(page),
    close: () => db.close(),
  };
}
