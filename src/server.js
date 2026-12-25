import http from 'node:http';

const MAX_BODY_BYTES = 64 * 1024;
const MAX_TEXT = 2000;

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
export function createServer({ agent, createTms, evalHooks = false } = {}) {
  // Keys stay in memory only, so an open eval chat cannot continue after a restart.
  // shortcut: these maps only grow; remove old chats if eval hooks stay on for long.
  const clients = new Map(); // one client per key, because the rate limit is per key
  const chats = new Map();

  async function route(req) {
    const path = new URL(req.url, 'http://localhost').pathname;
    if (req.method === 'GET' && path === '/health') return { status: 'ok' };
    if (evalHooks && req.method === 'POST') {
      if (path === '/api/eval/conversations') return startChat(await readJson(req));
      const id = /^\/api\/eval\/conversations\/([\w-]+)\/messages$/.exec(path)?.[1];
      if (id) return sendMessage(id, await readJson(req));
    }
    throw new HttpError(404, 'not found');
  }

  async function startChat(body) {
    const awb = field(body, 'awb');
    const key = field(body, 'tms_api_key');
    if (!clients.has(key)) clients.set(key, createTms(key));
    const started = await agent.start(awb, clients.get(key));
    if (!started) throw new HttpError(404, 'no NDR for this awb');
    chats.set(started.conversationId, clients.get(key));
    return { conversation_id: started.conversationId, messages: started.messages.map((text) => ({ text })) };
  }

  async function sendMessage(id, body) {
    const text = field(body, 'text', MAX_TEXT);
    if (!chats.has(id)) throw new HttpError(404, 'unknown conversation');
    const messages = await agent.receive(id, text, chats.get(id));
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
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(body));
  });
}
