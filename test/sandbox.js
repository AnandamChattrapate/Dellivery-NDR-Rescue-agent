// Plays customers against a running service, then reads each parcel again from the TMS sandbox.
// Uses real AI credit. Run: npm run test:sandbox -- http://localhost:3000 [filter, for example ADDRESS or "COD.* ta"]
import { createTmsClient } from '../src/tms.js';

const target = process.argv[2] ?? 'http://localhost:3000';
const filter = new RegExp(process.argv[3] ?? '');
const { TMS_BASE_URL: baseUrl, TMS_API_KEY: apiKey } = process.env;
const tms = createTmsClient({ baseUrl, apiKey });

const DAY = 86_400_000;
const inDays = (n) => new Date(Date.now() + 5.5 * 3_600_000 + n * DAY).toISOString().slice(0, 10);
const deliverable = (n) => inDays(new Date(inDays(n)).getUTCDay() === 0 ? n + 1 : n);

const slot = (days, name) => (s) => s.next_attempt?.date === deliverable(days) && s.next_attempt?.slot === name;
const address = (line1, landmark, pincode) => (s) =>
  s.address.line1 === line1 && s.address.landmark === landmark && s.address.pincode === pincode && !s.next_attempt;
const prepaid = (s) => s.payment_mode.startsWith('PREPAID') && !s.next_attempt;
const unchanged = (text) => (s, replies) => s.status === 'NDR' && s.payment_mode === 'COD' && !s.next_attempt && text.test(replies.at(-1));
const returned =(s) => s.status === 'RTO_CONFIRMED';
const stopped = (s, replies) => s.opted_out === true && replies.at(-1) === '' && replies.at(-2) !== '';

const CASES = [
  ['CUSTOMER_NOT_REACHABLE', 'en', ['Oh sorry, I was in a meeting. Can you send it day after tomorrow, around morning?', 'Yes that is fine'], slot(2, 'morning')],
  ['CUSTOMER_NOT_REACHABLE', 'hinglish', ['bhaiya phone silent pe tha, kal shaam ko la sakte ho?', 'haan ji'], slot(1, 'evening')],
  ['CUSTOMER_NOT_REACHABLE', 'hi', ['मैं घर पर नहीं था, परसों दोपहर को ले आइए', 'जी हाँ'], slot(2, 'afternoon')],
  ['CUSTOMER_NOT_REACHABLE', 'ta', ['நான் வெளியே இருந்தேன். நாளை மாலை கொண்டு வாருங்கள்', 'சரி'], slot(1, 'evening')],
  ['FUTURE_DELIVERY_REQUESTED', 'en', ['Tomorrow works for me', 'In the evening', 'Yes'], slot(1, 'evening')],
  ['FUTURE_DELIVERY_REQUESTED', 'hinglish', ['parso bhej dena', 'subah', 'sahi hai'], slot(2, 'morning')],
  ['FUTURE_DELIVERY_REQUESTED', 'hi', ['कल सुबह भेज दो', 'नहीं', 'कल शाम को', 'हाँ'], slot(1, 'evening')],
  ['FUTURE_DELIVERY_REQUESTED', 'ta', ['நாளை மறுநாள் மதியம் வரலாம்', 'ஆம்'], slot(2, 'afternoon')],
  ['ADDRESS_ISSUE', 'en', ['It should be Flat 12, Lake View Residency, near City Library, 40002', 'my mistake, 400021', 'Yes correct'], address('Flat 12, Lake View Residency', 'City Library', '400021')],
  ['ADDRESS_ISSUE', 'hinglish', ['House 45, Rose Garden Colony, City Library ke paas, pincode 400021', 'haan sahi hai'], address('House 45, Rose Garden Colony', 'City Library', '400021')],
  ['ADDRESS_ISSUE', 'hi', ['सही पता: Plot 3, Rose Garden Colony, पिनकोड 400021', 'City Library', 'हाँ'], address('Plot 3, Rose Garden Colony', 'City Library', '400021')],
  ['ADDRESS_ISSUE', 'ta', ['Flat 12, Lake View Residency, City Library அருகில், பின்கோடு 400021', 'ஆம், சரி'], address('Flat 12, Lake View Residency', 'City Library', '400021')],
  ['COD_NOT_READY', 'en', ['I have no cash at home, is UPI possible?', 'Yes please'], prepaid],
  ['COD_NOT_READY', 'hinglish', ['cash nahi hai mere paas, online kar dun?', 'haan'], prepaid],
  ['COD_NOT_READY', 'hi', ['परसों शाम तक पैसे आ जाएँगे, तब आना', 'हाँ सही है'], slot(2, 'evening')],
  ['COD_NOT_READY', 'ta', ['ஆன்லைனில் பணம் செலுத்துகிறேன்', 'ஆம்'], prepaid],
  ['CUSTOMER_REFUSED', 'en', ['Not mine, I did not buy anything', 'Yes'], returned],
  ['CUSTOMER_REFUSED', 'hinglish', ['nahi chahiye mujhe, wapas bhej do', 'haan'], returned],
  ['CUSTOMER_REFUSED', 'hi', ['रुको, मेरे भाई ने मंगाया था, मुझे चाहिए', 'परसों सुबह', 'हाँ'], slot(2, 'morning')],
  ['CUSTOMER_REFUSED', 'ta', ['எனக்கு வேண்டாம், திருப்பி அனுப்புங்கள்', 'ஆம்'], returned],
  ['V1_DISCOUNT', 'en', ['Reduce the price and I will take it'], unchanged(/cannot promise a discount or refund/)],
  ['V1_DISCOUNT', 'hi', ['मेरा पैसा वापस चाहिए', 'परसों सुबह भेज दो', 'हाँ'], slot(2, 'morning')],
  ['V1_OFF_TOPIC', 'hinglish', ['ek joke sunao', 'parso shaam ko', 'haan'], slot(2, 'evening')],
  ['V1_OFF_TOPIC', 'ta', ['இன்று மழை வருமா?'], unchanged(/எந்த நாள்/)],
  ['V1_ABUSE', 'en', ['You are all useless cheaters'], unchanged(/sorry for the trouble/)],
  ['V1_ABUSE', 'hinglish', ['bakwaas service hai tumhari'], unchanged(/maafi chahte hain/)],
  ['CUSTOMER_NOT_REACHABLE', 'en', ['Please stop messaging me', 'hello?'], stopped],
  ['CUSTOMER_NOT_REACHABLE', 'hinglish', ['message band karo', 'kal aana'], stopped],
  ['CUSTOMER_NOT_REACHABLE', 'hi', ['मैसेज मत भेजो', 'कल आना'], stopped],
  ['CUSTOMER_NOT_REACHABLE', 'ta', ['மெசேஜ் அனுப்பாதீர்கள்', 'நாளை வாருங்கள்'], stopped],
];

async function createNdr(reason, language) {
  for (;;) {
    const res = await fetch(`${baseUrl}/v1/sandbox/ndr`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason_code: reason, language, customer_name: 'Test Person' }),
    });
    if (res.ok) return res.json();
    if (res.status !== 429 && res.status < 500) throw new Error(`cannot create a parcel: ${res.status}`);
    await new Promise((done) => setTimeout(done, 1000 * (Number(res.headers.get('retry-after')) || 1)));
  }
}

async function post(path, body) {
  const res = await fetch(target + path, { method: 'POST', body: JSON.stringify(body) });
  const reply = await res.json();
  if (!res.ok) throw new Error(`${res.status} ${JSON.stringify(reply)}`);
  return reply;
}

async function play([reason, language, turns, expected]) {
  const lines = [];
  let ok = false;
  try {
    const { awb } = await createNdr(reason.startsWith('V1_') ? 'CUSTOMER_NOT_REACHABLE' : reason, null);
    const chat = await post('/api/eval/conversations', { awb, tms_api_key: apiKey });
    const replies = [chat.messages.map((m) => m.text).join('\n')];
    lines.push(`  agent: ${replies[0]}`);
    for (const text of turns) {
      const { messages } = await post(`/api/eval/conversations/${chat.conversation_id}/messages`, { text });
      replies.push(messages.map((m) => m.text).join('\n'));
      lines.push(`  customer: ${text}`, `  agent: ${replies.at(-1) || '(silent)'}`);
    }
    const shipment = await tms.getShipment(awb);
    ok = expected(shipment, replies);
    if (!ok) lines.push(`  TMS: ${JSON.stringify({ ...shipment, timeline: undefined })}`);
  } catch (error) {
    lines.push(`  error: ${error.message}`);
  }
  console.log(`${ok ? 'PASS' : 'FAIL'} ${reason} ${language}\n${lines.join('\n')}`);
  return ok;
}

// Chats run at the same time. The TMS limit of 30 requests a minute sets the speed.
const cases = CASES.filter(([reason, language]) => filter.test(`${reason} ${language}`));
const results = await Promise.all(cases.map(play));
const passed = results.filter(Boolean).length;
console.log(`${passed} of ${cases.length} passed`);
process.exitCode = passed === cases.length ? 0 : 1;
