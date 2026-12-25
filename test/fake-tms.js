import { createTmsClient } from '../src/tms.js';

const json = (status, body) => new Response(JSON.stringify(body), { status });

// A fake TMS server behind the real client. It behaves as the sandbox did in docs/tms-test-plan.md.
// `faults` are used one per write: 'lost' saves and drops the response, 500 fails before saving.
export function fakeTms({ ndr, shipment = {}, faults = [] }) {
  const writes = [];
  const seen = new Set();
  let optedOut = false;

  async function fetch(url, { method, headers, body }) {
    const { pathname } = new URL(url);
    if (method === 'GET') {
      const pin = /pincodes\/(.+)$/.exec(pathname)?.[1];
      if (pin) return json(200, { pincode: pin, valid: /^\d{6}$/.test(pin), serviceable: /^[1-8]\d{5}$/.test(pin) });
      if (pathname.startsWith('/v1/shipments/')) return json(200, { awb: ndr.awb, opted_out: false, status: 'NDR', ...shipment });
      const awb = new URL(url).searchParams.get('awb');
      return json(200, { data: awb === ndr.awb ? [ndr] : [], next_page: null });
    }
    const action = pathname.split('/').at(-1);
    const fault = faults.shift();
    if (fault === 500) return json(500, { error: { code: 'INTERNAL' } });
    if (optedOut) return json(409, { error: { code: 'OPTED_OUT' } });
    if (!seen.has(headers['Idempotency-Key'])) {
      seen.add(headers['Idempotency-Key']);
      writes.push([action, JSON.parse(body)]);
      if (action === 'opt-out') optedOut = true;
    }
    if (fault === 'lost') throw new TypeError('fetch failed');
    return json(200, {});
  }

  const tms = createTmsClient({ baseUrl: 'https://tms.test', apiKey: 'k', fetch, sleep: async () => {} });
  return { tms, writes };
}
