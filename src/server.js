import { readFileSync } from 'node:fs';
import http from 'node:http';
import { staffName } from './console.js';

const MAX_BODY_BYTES = 64 * 1024;
const MAX_TEXT = 2000;
const readPage = (name) => readFileSync(new URL(name, import.meta.url));
const CHAT_PAGE = readPage('./chat.html');
const CONSOLE_PAGE = readPage('./console.html');
const KEEP_ALIVE_MS = 25_000;
const SAFE_HEADERS = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff' };
const PAGE_HEADERS = {
  'Content-Type': 'text/html; charset=utf-8',
  'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
};

class HttpError extends Error {
  constructor(status, message, headers = {}) {
    super(message);
    this.status = status;
    this.headers = headers;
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

// `createTms` returns the TMS client for an API key. Without `evalHooks` the eval endpoints return 404.
// `tmsApiKey` is our own key, for chats that no test started. The console returns 404 without its password.
// `consoleOpen` lets everyone use the console without a sign-in, for a demo with test data only.
export function createServer({
  agent, createTms, tmsApiKey, evalHooks = false, staffConsole, consolePassword, consoleOpen = false, keepAliveMs = KEEP_ALIVE_MS,
} = {}) {
  // Test keys stay in memory only. After a restart, a test chat uses our own key: the TMS refuses it and staff take over.
  // shortcut: this map only grows; remove old chats if eval hooks stay on for long.
  const chats = new Map();

  async function route(req) {
    const { pathname: path, searchParams } = new URL(req.url, 'http://localhost');
    if (req.method === 'GET' && path === '/health') return { status: 'ok' };
    // The chat id is random, so the link is the customer's key to this one chat.
    if (req.method === 'GET' && /^\/chat\/[\w-]+$/.test(path)) return CHAT_PAGE;
    const chatId = /^\/api\/chat\/([\w-]+)\/messages$/.exec(path)?.[1];
    if (chatId && req.method === 'GET') return agent.history(chatId) ?? notFound();
    if (chatId && req.method === 'POST') {
      const text = field(await readJson(req), 'text', MAX_TEXT);
      if (!agent.history(chatId)) notFound();
      return reply(chatId, text, chats.get(chatId) ?? createTms(tmsApiKey));
    }
    if (staffConsole && (consoleOpen || consolePassword) && /^(\/api)?\/console(\/|$)/.test(path)) return consoleRoute(req, path, searchParams);
    if (evalHooks && req.method === 'POST') {
      if (path === '/api/eval/conversations') return startChat(await readJson(req));
      const id = /^\/api\/eval\/conversations\/([\w-]+)\/messages$/.exec(path)?.[1];
      if (id) return sendMessage(id, await readJson(req));
    }
    throw new HttpError(404, 'not found');
  }

  async function consoleRoute(req, path, query) {
    const by = consoleOpen ? 'Staff' : staffName(req.headers.authorization, consolePassword);
    if (!by) throw new HttpError(401, 'sign in', { 'WWW-Authenticate': 'Basic realm="NDR console", charset="UTF-8"' });
    if (req.method === 'GET' && path === '/console') return CONSOLE_PAGE;
    if (req.method === 'GET' && path === '/api/console/chats') return staffConsole.list(Object.fromEntries(query));
    const id = /^\/api\/console\/chats\/([\w-]+)$/.exec(path)?.[1];
    const chat = id && staffConsole.show(id);
    if (!chat) notFound();
    if (req.method === 'GET') return chat;
    if (req.method !== 'POST') throw new HttpError(405, 'method not allowed');
    // Another website cannot send this content type with the staff sign-in.
    if (!/^application\/json\b/.test(req.headers['content-type'] ?? '')) throw new HttpError(415, 'send JSON');
    const body = await readJson(req);
    const action = field(body, 'action');
    if (!staffConsole.isAction(action)) throw new HttpError(400, 'unknown action');
    const text = action === 'message' ? field(body, 'text', MAX_TEXT) : undefined;
    if (!(await staffConsole.act(id, { action, by, text }))) throw new HttpError(409, 'not possible in this chat now');
    return staffConsole.show(id);
  }

  function notFound() {
    throw new HttpError(404, 'unknown conversation');
  }

  async function startChat(body) {
    const awb = field(body, 'awb');
    const key = field(body, 'tms_api_key');
    const started = await agent.start(awb, createTms(key));
    if (!started) throw new HttpError(404, 'no NDR for this awb');
    chats.set(started.conversationId, createTms(key));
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
    let headers = {};
    // Many chats at once wait for the TMS request limit, and Cloudflare cuts a request after 100 seconds without a byte.
    // JSON allows spaces at the start, so spaces keep the connection open.
    const keepAlive = setInterval(() => {
      if (!res.headersSent) res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', ...SAFE_HEADERS });
      res.write(' ');
    }, keepAliveMs);
    try {
      body = await route(req);
    } catch (error) {
      status = error.status ?? 500;
      headers = error.headers ?? {};
      if (error.name === 'TmsError') status = error.status === 401 ? 401 : 502;
      else if (!(error instanceof HttpError)) status = 500;
      // Error messages can hold a parcel number, but never customer text.
      if (status >= 500) console.error(`${req.method} failed: ${error.name} ${error.code ?? ''}`);
      body = { error: error instanceof HttpError ? error.message : status === 500 ? 'internal error' : 'TMS request failed' };
    }
    clearInterval(keepAlive);
    if (res.headersSent) {
      // The status 200 has gone out already, so cut the connection to show a failure.
      return status === 200 ? res.end(JSON.stringify(body)) : res.destroy();
    }
    const page = Buffer.isBuffer(body);
    res.writeHead(status, { ...(page ? PAGE_HEADERS : { 'Content-Type': 'application/json; charset=utf-8' }), ...SAFE_HEADERS, ...headers });
    res.end(page ? body : JSON.stringify(body));
  });
}
