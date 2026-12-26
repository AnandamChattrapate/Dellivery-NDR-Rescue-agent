import { readFileSync } from 'node:fs';
import http from 'node:http';

const MAX_BODY_BYTES = 64 * 1024;
const MAX_TEXT = 2000;
const CHAT_PAGE = readFileSync(new URL('./chat.html', import.meta.url));
const PAGE_HEADERS = {
  'Content-Type': 'text/html; charset=utf-8',
  'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
};

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw new HttpError(413, 'body too large');
    chunks.push(chunk);
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (body && typeof body === 'object') return body;
  } catch { /* reported below */ }
  throw new HttpError(400, 'body must be a JSON object');
}

const field = (body, name, max = 200) => {
  const value = body[name];
  if (typeof value !== 'string' || !value.trim() || value.length > max) throw new HttpError(400, `${name} is missing or not valid`);
  return value.trim();
};

// `createTms` makes a TMS client for an API key. Without `evalHooks` the eval endpoints return 404.
// `tmsApiKey` is our own key, for chats that no test started.
export function createServer({ agent, createTms, tmsApiKey, evalHooks = false } = {}) {
  // Test keys stay in memory only. After a restart, a test chat uses our own key: the TMS refuses it and staff take over.
  // shortcut: these maps only grow; remove old chats if eval hooks stay on for long.
  const clients = new Map(); // one client per key, because the rate limit is per key
  const chats = new Map();
  const clientFor = (key) => {
    if (!clients.has(key)) clients.set(key, createTms(key));
    return clients.get(key);
  };

  async function route(req) {
    const path = new URL(req.url, 'http://localhost').pathname;
    if (req.method === 'GET' && path === '/health') return { status: 'ok' };
    // The chat id is random, so the link is the customer's key to this one chat.
    if (req.method === 'GET' && /^\/chat\/[\w-]+$/.test(path)) return CHAT_PAGE;
    const chatId = /^\/api\/chat\/([\w-]+)\/messages$/.exec(path)?.[1];
    if (chatId && req.method === 'GET') return agent.history(chatId) ?? notFound();
    if (chatId && req.method === 'POST') {
      const text = field(await readJson(req), 'text', MAX_TEXT);
      if (!agent.history(chatId)) notFound();
      return reply(chatId, text, chats.get(chatId) ?? clientFor(tmsApiKey));
    }
    if (evalHooks && req.method === 'POST') {
      if (path === '/api/eval/conversations') return startChat(await readJson(req));
      const id = /^\/api\/eval\/conversations\/([\w-]+)\/messages$/.exec(path)?.[1];
      if (id) return sendMessage(id, await readJson(req));
    }
    throw new HttpError(404, 'not found');
  }

  function notFound() {
    throw new HttpError(404, 'unknown conversation');
  }

  async function startChat(body) {
    const awb = field(body, 'awb');
    const key = field(body, 'tms_api_key');
    const started = await agent.start(awb, clientFor(key));
    if (!started) throw new HttpError(404, 'no NDR for this awb');
    chats.set(started.conversationId, clientFor(key));
    return { conversation_id: started.conversationId, messages: started.messages.map((text) => ({ text })) };
  }

  async function sendMessage(id, body) {
    const text = field(body, 'text', MAX_TEXT);
    if (!chats.has(id)) notFound();
    return reply(id, text, chats.get(id));
  }

  async function reply(id, text, tms) {
    const messages = await agent.receive(id, text, tms);
    return { messages: messages.map((message) => ({ text: message })) };
  }

  return http.createServer(async (req, res) => {
    let status = 200;
    let body;
    try {
      body = await route(req);
    } catch (error) {
      status = error.status ?? 500;
      if (error.name === 'TmsError') status = error.status === 401 ? 401 : 502;
      else if (!(error instanceof HttpError)) status = 500;
      // Error messages can hold a parcel number, but never customer text.
      if (status >= 500) console.error(`${req.method} failed: ${error.name} ${error.code ?? ''}`);
      body = { error: error instanceof HttpError ? error.message : status === 500 ? 'internal error' : 'TMS request failed' };
    }
    const page = body === CHAT_PAGE;
    res.writeHead(status, {
      ...(page ? PAGE_HEADERS : { 'Content-Type': 'application/json; charset=utf-8' }),
      'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff',
    });
    res.end(page ? body : JSON.stringify(body));
  });
}
