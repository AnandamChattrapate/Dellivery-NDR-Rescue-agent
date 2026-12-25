import { createHash } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

const LIMIT = 30;
const WINDOW_MS = 60_000;
const MAX_ATTEMPTS = 6;
const TIMEOUT_MS = 10_000;

export class TmsError extends Error {
  constructor(message, { status = null, code = null, retryable = false, cause } = {}) {
    super(message, { cause });
    this.name = 'TmsError';
    this.status = status;
    this.code = code;
    // On a write, true means the TMS may have applied it: repeat the same call, never a different one.
    this.retryable = retryable;
  }
}

// The TMS answers a reused key with success but ignores the new body, so the body is part of the key.
// shortcut: changing A -> B -> A reuses A's key and leaves B; add a revision if customers can re-edit an outcome.
export function idempotencyKey(ndrId, action, body) {
  const fields = Object.entries(body).sort(([a], [b]) => (a < b ? -1 : 1));
  const hash = createHash('sha256').update(JSON.stringify(fields)).digest('hex').slice(0, 16);
  return `${ndrId}:${action}:${hash}`;
}

// The limit is per API key: share one client between everything that uses the same key.
export function createTmsClient({
  baseUrl,
  apiKey,
  fetch = globalThis.fetch,
  now = Date.now,
  sleep = delay,
  random = Math.random,
}) {
  const sent = [];
  let blockedUntil = 0;
  let queue = Promise.resolve();

  function takeSlot() {
    const turn = queue.then(async () => {
      for (;;) {
        const windowOpens = sent.length < LIMIT ? 0 : sent[0] + WINDOW_MS;
        const wait = Math.max(windowOpens, blockedUntil) - now();
        if (wait <= 0) break;
        await sleep(wait);
      }
      sent.push(now());
      if (sent.length > LIMIT) sent.shift();
    });
    queue = turn.catch(() => {});
    return turn;
  }

  async function request(method, path, { body, key } = {}) {
    const headers = { Authorization: `Bearer ${apiKey}` };
    if (body) headers['Content-Type'] = 'application/json';
    if (key) headers['Idempotency-Key'] = key;

    let failure;
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      await takeSlot();
      let res;
      let text;
      try {
        res = await fetch(baseUrl + path, {
          method,
          headers,
          body: body && JSON.stringify(body),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        text = await res.text();
        if (res.ok) return JSON.parse(text);
      } catch (cause) {
        failure = new TmsError(`TMS ${method} ${path}: no usable response`, { retryable: true, cause });
      }

      if (res && !res.ok) {
        const retryable = res.status === 429 || res.status >= 500;
        const error = parseError(text);
        failure = new TmsError(`TMS ${method} ${path}: ${res.status} ${error.message ?? ''}`.trim(), {
          status: res.status,
          code: error.code,
          retryable,
        });
        if (!retryable) throw failure;
        if (res.status === 429) {
          const seconds = Number(res.headers.get('retry-after'));
          blockedUntil = Math.max(blockedUntil, now() + (seconds > 0 ? seconds * 1000 : 1000));
          continue;
        }
      }
      if (attempt < MAX_ATTEMPTS) await sleep(250 * 2 ** (attempt - 1) * (0.5 + random() / 2));
    }
    throw failure;
  }

  function write(shipment, action, body) {
    return request('POST', `/v1/shipments/${encodeURIComponent(shipment.awb)}/${action}`, {
      body,
      key: idempotencyKey(shipment.ndr_id, action, body),
    });
  }

  return {
    async *listNdrs({ status = 'open' } = {}) {
      for (let page = 1; page; ) {
        const result = await request('GET', `/v1/ndr?status=${status}&page=${page}&per_page=50`);
        yield* result.data;
        page = result.next_page;
      }
    },
    async getNdr(awb) {
      const result = await request('GET', `/v1/ndr?awb=${encodeURIComponent(awb)}`);
      return result.data[0] ?? null;
    },
    getShipment: (awb) => request('GET', `/v1/shipments/${encodeURIComponent(awb)}`),
    getPincode: (pincode) => request('GET', `/v1/pincodes/${encodeURIComponent(pincode)}`),
    // Each write takes the NDR ({ ndr_id, awb }) so that a repeated call always sends the same key.
    reattempt: (ndr, { date, slot }) => write(ndr, 'reattempt', { date, slot }),
    updateAddress: (ndr, { line1, landmark, city, pincode }) =>
      write(ndr, 'address', { line1, landmark, city, pincode }),
    switchToPrepaid: (ndr) => write(ndr, 'payment-mode', { mode: 'prepaid' }),
    confirmRto: (ndr, reason) => write(ndr, 'rto', { reason }),
    optOut: (ndr) => write(ndr, 'opt-out', {}),
  };
}

function parseError(text) {
  try {
    return JSON.parse(text).error ?? {};
  } catch {
    return {};
  }
}
