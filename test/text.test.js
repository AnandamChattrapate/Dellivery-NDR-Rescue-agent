import assert from 'node:assert/strict';
import { test } from 'node:test';
import { detectLanguage, isAddressLike, isCommonOnly, isStop, mask, parseAddress, plainAnswer, readSimpleWhen, readWhen } from '../src/text.js';

test('addresses are read in four languages', () => {
  const cases = [
    ['My address is wrong. It is Flat 7, Example Heights, near Blue Clock Tower, pincode 400001', 'Flat 7, Example Heights', 'Blue Clock Tower'],
    ['Pata galat hai. Flat 7, Example Heights, Blue Clock Tower ke paas, pin 400001', 'Flat 7, Example Heights', 'Blue Clock Tower'],
    ['पता गलत है। Flat 7, Example Heights, Blue Clock Tower के पास, पिनकोड ४००००१', 'Flat 7, Example Heights', 'Blue Clock Tower'],
    ['முகவரி தவறு. Flat 7, Example Heights, Blue Clock Tower அருகில், பின்கோடு 400001', 'Flat 7, Example Heights', 'Blue Clock Tower'],
  ];
  for (const [text, line1, landmark] of cases) {
    assert.deepEqual(parseAddress(text), { line1, landmark, pincode: '400001', badPincode: null }, text);
    assert.equal(isAddressLike(text), true);
  }
});

test('words around an address do not become part of it', () => {
  assert.equal(parseAddress('It should be Flat 7, Example Heights, near Blue Clock Tower, 400001').line1, 'Flat 7, Example Heights');
});

test('"mere paas" means "I have" and is not an address', () => {
  assert.equal(isAddressLike('cash nahi hai mere paas'), false);
  assert.equal(isAddressLike('Blue Clock Tower ke paas'), true);
});

test('a short pincode is reported and a correction is read', () => {
  assert.equal(parseAddress('Flat 7, Example Heights, near Blue Clock Tower, 40001').badPincode, '40001');
  assert.equal(parseAddress('Sorry, 400001 hai').pincode, '400001');
});

test('a delivery wish inside an address message is read and stays out of the address', () => {
  const text = 'New address is Flat 7, Example Heights, near Blue Clock Tower, 400001, please come tomorrow evening';
  assert.deepEqual(readWhen(text), { day: 'tomorrow', slot: 'evening' });
  assert.equal(parseAddress(text).line1, 'Flat 7, Example Heights');
  assert.equal(parseAddress(text).landmark, 'Blue Clock Tower');
});

test('days and slots are read in four languages', () => {
  assert.deepEqual(readWhen('day after tomorrow morning'), { day: 'day_after_tomorrow', slot: 'morning' });
  assert.deepEqual(readWhen('parso dopahar'), { day: 'day_after_tomorrow', slot: 'afternoon' });
  assert.deepEqual(readWhen('कल शाम'), { day: 'tomorrow', slot: 'evening' });
  assert.deepEqual(readWhen('நாளை மறுநாள் காலை'), { day: 'day_after_tomorrow', slot: 'morning' });
  assert.deepEqual(readWhen('hello'), { day: null, slot: null });
});

test('only a message that holds nothing but a day and a time counts as simple', () => {
  assert.deepEqual(readSimpleWhen('Please send it tomorrow evening'), { day: 'tomorrow', slot: 'evening' });
  assert.deepEqual(readSimpleWhen('subah'), { day: null, slot: 'morning' });
  for (const text of ['not tomorrow', 'kal nahi', 'morning or evening', 'today or tomorrow', 'kal shaam ke baad', 'hello', 'I called yesterday morning']) {
    assert.equal(readSimpleWhen(text), null, text);
  }
});

test('the AI sees only everyday words', () => {
  assert.equal(mask('I am at Example Heights now, come tomorrow'), 'I am at [X] now, come tomorrow');
  assert.equal(mask('mera naam Zubin hai, kal shaam ko bhej do'), 'mera naam [X] hai, kal shaam ko bhej do');
  assert.equal(mask('My order failed, please transfer this to the support team'), 'My order failed, please transfer this to the support team');
  assert.equal(mask('मुझे कस्टमर केयर से बात करनी है'), 'मुझे कस्टमर केयर से बात करनी है');
  assert.equal(mask('எனக்கு மேனேஜரிடம் பேச வேண்டும்'), 'எனக்கு மேனேஜரிடம் பேச வேண்டும்');
  assert.equal(mask('कल शाम को भेज दीजिए'), 'कल शाम को भेज दीजिए');
  assert.equal(mask('28 december evening, 5 pm'), '28 december evening, 5 pm');
  assert.equal(mask('புதன்கிழமை காலையில் வாங்க'), 'புதன்கிழமை காலையில் வாங்க');
  assert.equal(mask('நான் வேளச்சேரியில் இருக்கிறேன்'), 'நான் [X]');
});

test('phone numbers, emails and long numbers never pass, however they are typed', () => {
  const inputs = ['9876543210', '+91 98765 43210', '98.76.54.32.10', '98,76,54,32,10', '९८७६५४३२१०', 'a.b@example.com', '[ZUBIN] 12345',
    'nine eight seven six five four three two one zero'];
  for (const input of inputs) {
    const out = mask(`call me ${input}`);
    assert.doesNotMatch(out, /\d|example|zubin|seven/i, `${input} -> ${out}`);
  }
});

test('only messages made of everyday words count as common', () => {
  assert.equal(isCommonOnly('can I pay online?'), true);
  assert.equal(isCommonOnly('Example Heights'), false);
  assert.equal(isCommonOnly('house 12'), false);
});

test('STOP is found in every language', () => {
  for (const text of ['STOP', 'stop!', 'Please stop messaging me', 'message band karo', 'stop bhejna band karo', 'मैसेज मत भेजो', 'बंद करो',
    'மெசேஜ் அனுப்பாதீர்கள்', 'நிறுத்துங்கள்', 'unsubscribe']) assert.equal(isStop(text), true, text);
});

test('anger and delivery wishes are not STOP', () => {
  for (const text of ['Stop fooling me, you liars', "don't stop my order", 'parcel mat bhejo', 'yes']) assert.equal(isStop(text), false, text);
});

test('a plain yes or no is read without the AI', () => {
  for (const text of ['Yes, correct', 'Haan sahi hai', 'हाँ, सही है', 'ஆம், சரி', 'ok', '👍']) assert.equal(plainAnswer(text), 'confirm', text);
  for (const text of ['No', 'nahi', 'नहीं', 'இல்லை', 'galat hai']) assert.equal(plainAnswer(text), 'deny', text);
  for (const text of ['yes but evening', 'no, tomorrow', 'hello', '']) assert.equal(plainAnswer(text), null, text);
});

test('the language comes from the script and everyday words', () => {
  assert.equal(detectLanguage('kal shaam ko bhej do'), 'hinglish');
  assert.equal(detectLanguage('please come tomorrow'), 'en');
  assert.equal(detectLanguage('कल आना'), 'hi');
  assert.equal(detectLanguage('நாளை'), 'ta');
  assert.equal(detectLanguage('ok'), null);
});

test('STOP includes a request for no contact, in each language', () => {
  for (const text of ['Do not contact me again', "please don't message me", 'mujhse contact mat karo', 'मुझसे संपर्क मत करो', 'என்னை தொடர்பு கொள்ள வேண்டாம்']) {
    assert.equal(isStop(text), true, text);
  }
  for (const text of ['You did not contact me', 'I did not get your message', 'contact my brother', 'என்னை தொடர்பு கொள்ளுங்கள்', 'मुझसे संपर्क करो']) {
    assert.equal(isStop(text), false, text);
  }
});

test('reads a day and time with typing mistakes and Tamil in English letters', () => {
  const cases = {
    'tonight': ['today', 'evening'], 'wensday evning': ['wednesday', 'evening'], 'kl subh bhej do': ['tomorrow', 'morning'], 'prso sham ko': ['day_after_tomorrow', 'evening'],
    'परसो शाम को': ['day_after_tomorrow', 'evening'], 'कल सुबहा भेज दो': ['tomorrow', 'morning'], 'naalai marunaal maalai vaanga': ['day_after_tomorrow', 'evening'],
  };
  for (const [text, [day, slot]] of Object.entries(cases)) assert.deepEqual(readSimpleWhen(text), { day, slot }, text);
});

test('keeps the word for house before a house number', () => {
  assert.equal(parseAddress('வீடு 14, ரோஜா நகர்').line1, 'வீடு 14, ரோஜா நகர்');
});
