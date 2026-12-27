// Everything here runs on our server. Raw customer text must pass through mask() before it leaves.

const words = (s) => new Set(s.trim().split(/\s+/).map(key));

export function normalize(text) {
  return text
    .normalize('NFC')
    .replace(/[\u200b-\u200d\ufeff]/g, '')
    .replace(/[०-९]/g, (d) => d.charCodeAt(0) - 0x966)
    .replace(/[௦-௯]/g, (d) => d.charCodeAt(0) - 0xbe6)
    .replace(/[’‘]/g, "'");
}

// Comparison form: no case, no nukta, so that फ़ोन and फोन are equal.
function key(word) {
  return word.normalize('NFC').toLowerCase().replaceAll('\u093c', '');
}

const TOKEN = /[\p{L}\p{M}\p{N}]+/gu;
const tokens = (text) => (normalize(text).match(TOKEN) ?? []).map(key);

const HINGLISH = words(`hai hain nahi nahin nai haan han haanji hanji ji kal parso aaj abhi kya kyun kyu kaun kab kahan kaise mera meri mere
  mujhe hum humko aap aapka tum tumhara karo kar karna karta karti kiya kardo kijiye bhejo bhej bhejna bhijwa dijiye dena dedo dunga chahiye aur
  ke ka ki ko se mein pe tha thi thay ho hoon hun gaya gayi ghar subah dopahar shaam sham raat galat sahi theek thik paas wapas paisa paise nakad toh
  lunga lungi lena accha acha batao baar baad pehle bhai bhaiya baje wala wali koi kuch sab band aana aao aa jao aaunga milega raha rahi
  bekaar bekar pagal yaar matlab ruko mat bilkul zaroor jaldi din tak bhi unka uska isko usko mangwaya kisi maine humne`);
const ENGLISH = words(`the is it i my we want please tomorrow today yes no wrong correct have was were not can you when what this that and
  will would could never ordered deliver come send after before need are am don't dont give me at home house of in on with for from your
  day evening morning afternoon don return cancel accept should how who why which people useless worst anymore`);

// Extra everyday words. With the two lists above, these are the only words the LLM may see.
const EVERYDAY = words(`a an to do s t m re ll ve so but or if then by as be been being did does done had has he she they them his her its our us
  sorry thanks thank ok okay okey yeah yep sure right confirm confirmed fine good great perfect hello hi hey sir madam
  full complete missing change changed update updated new old address location place pin pincode code number no landmark line
  monday tuesday wednesday thursday friday saturday sunday jan january feb february dec december week weekend next now later soon anytime any time
  day days hour hours am pm noon night late early around between till until by
  order orders parcel package product item delivery delivered delivering courier boy agent rider attempt slot reschedule date
  call called calling phone message messages msg sms text whatsapp mobile off switched missed reach reached reachable available
  pay paid payment online upi link gpay phonepe paytm card cash cod money amount prepaid qr
  refund discount offer free coupon cashback compensation percent price less off charge charges
  refuse refused reject rejected back take it's don't didn't cannot can't won't i'll i'm that's stop unsubscribe start opt out
  brother sister wife husband father mother son daughter friend family neighbour neighbor someone nobody mistake fake fraud
  office work job travelling traveling outside town busy sleeping hospital idiot idiots stupid hell
  failed transfer forward escalate team human person manager customer care support help talk speak complaint also only just already again still
  same other another different first second third last one two three four five six seven eight nine ten
  mai main hu ek do teen char paanch das par pay wo woh ye yeh is us log logo jo jab tab ab hi na ne lo le liya diya de di karke karenge
  denge aayega aaye aaiye bolo bol bata samajh pata naam mandir somvar mangalvar budhvar guruvar shukravar shanivar ravivar itwar
  ghanta ghante mahina hafte agle agla tareekh tarikh samay kripya dhanyavad shukriya maaf kijiyega namaste gali maa
  frauds shameless shame service pathetic terrible horrible bad poor rude cheat cheater cheaters cheating liar liars lie lies lying thief thieves scam scammers
  nonsense rubbish garbage disgusting annoying irritating angry fed sick fool fools fooling foolish hate waste wasting bloody damn hopeless ridiculous
  careless unprofessional real representative executive staff member supervisor contact connect purchase purchased placed anything nothing everything
  cheaper reduce lower half deal offers bonus voucher rain election win winner song actor accept took
  bakwaas bakwas sharam besharam chor thag dhokha dhokebaaz jhooth jhoothe jhoota ghatiya gussa dimaag dimag khao khaao tang pareshan faltu bewakoof nalayak
  gadhe ullu kamine saale kutte insaan insan aadmi bulao bulaiye baat karao karwao karni kharida khareeda lagao sasta daam rate mausam barish gaana picture chunav jeeta
  jeetega jeet achhi achha acchi
  चोर धोखा धोखेबाज झूठ झूठे घटिया बकवास शर्म बेशर्म दिमाग गुस्सा तंग पागल बेवकूफ मूर्ख सेवा कंपनी सर्विस कम पैसों सस्ता दाम कीमत रेट ऑफर डिस्काउंट कूपन
  इंसान आदमी व्यक्ति बात कराओ कराइए करनी अधिकारी नियम नियमों भूल अपने मैनेजर कस्टमर केयर सुपरवाइजर एजेंट सपोर्ट बुलाओ बुलाइए टीम खरीदा खरीदी मंगाया मँगाया मंगवाया जरूरत इसकी मौसम बारिश फिल्म गाना चुनाव मैच क्रिकेट स्कोर
  जीता जीतेगा जीत बताओ बताइए बता सुनाओ अच्छा अच्छी मुझसे आपसे किसी बहुत खराब
  சேவை மோசம் மிக மிகவும் வெட்கம் வெட்கமாக திருடர்கள் திருடன் ஏமாற்று ஏமாற்றுகிறீர்கள் பொய் முட்டாள் முட்டாள்கள் பயனற்றவர்கள் பயனற்ற கோபம் தொந்தரவு
  செய்யாதீர்கள் செய்யாதே நிறுவனம் கம்பெனி விலை குறை குறைத்தால் குறைக்க குறைவாக வாங்குவேன் வாங்கவில்லை வாங்கினேன் எதுவும் எதையும் ஏதாவது சலுகை இலவசமாக
  mind minds changed experience moron morons idiots nikamme பணத்தை அறிவே அறிவு மோசமான எடுத்துக்கோங்க
  harassment harassing crooks criminals pathetic disappointed iski iska zaroorat zarurat jarurat chalega chalegi milegi bechna lootere badtameez
  நீங்க எல்லாம் எல்லாரும் திருடங்க திருட்டு ஆஃபர் இருக்கா இருக்கு இருக்கிறது பண்ணுங்க பண்ணு பண்ண குடுங்க அனுப்புங்க வேணாங்க சாயங்காலம் சாயந்திரம்
  மேனேஜர் மேனேஜரிடம் கஸ்டமர் கேர் அதிகாரியிடம் உடன் தான் ஒருவர் ஒருவரிடம் யாரிடமாவது மனிதர் மனிதரிடம் ஆள் ஆளிடம் அதிகாரி பேச பேசணும் வானிலை மழை படம் பாடல் சினிமா நல்ல சொல்லுங்கள் சொல்லு தேர்தல் மேட்ச் கிரிக்கெட் ஜெயித்தார் வென்றார்
  யாரு வந்தா வந்தால் போதும் கொண்டு மூலம் அனுப்பலாமா வரலாமா கூகுள் பே தேவையில்லை தேவை எனக்கு உங்களுக்கு
  possible buy bought dun dunga doon karun mangaya manga silent
  wait works working company data safe secure privacy private details personal info information match cricket score won weather joke movie news recommend suggest time instead didnt cant wont wasnt isnt isn wasn didn couldn wouldn there any none
  tonight wensday wednsday evning mrning kl prso subh sbh sampark marunaal सुबहा परसो संपर्क सम्पर्क தொடர்பு கொள்ள கொள்ளாதீர்கள்
  tmrw tmr tommorow tomorow tommorrow morn eve evng mrng aftn pls plz u r ur thnx thx ty hv nd wanna gonna got get give given take took put keep
  could would may might must let lets make about into onto over under up down out same very much many more most few little
  kr krdo krna krenge karwa karwana bhejdo bhejde aajao aajana dedijiye dijiyega krke rakho rakhna raho rahega rahenge jayega jaaye sakta sakte sakti
  hua hui hue tha phir fir kyuki kyunki isliye lekin magar agar shayad pakka khud apna apne apni sham sandhya parson subha dophar dopehar
  naalai naalaikku kaalai maalai madhiyam venum vendum vendam illa illai aama aamaam sari panam anuppunga vaanga inniku
  hota hoga hogi tabhi warna bina sirf thoda zyada kam bahut bohot kitna kitne khana chhoot chhut muft
  उत्तर पता गलत सही है हैं हूँ हूं था थी थे नहीं नही हाँ हां हा जी ठीक मेरा मेरी मेरे मुझे हम हमें आप आपका तुम लोग यह ये वह वो इस उस का की के को से में पर ने और या तो भी ही
  कल परसों आज अभी बाद पहले सुबह दोपहर शाम रात दिन बजे समय तारीख सोमवार मंगलवार बुधवार गुरुवार शुक्रवार शनिवार रविवार दिसंबर जनवरी
  चाहिए भेज भेजो भेजिए भेजना दीजिए दो दे देना दूँगा दूंगा आ आइए आना जाइए जाओ कर करो करें कीजिए करना करूँ सकता सकती सकते हो होगा गया गई रहा रही
  ऑर्डर पार्सल डिलीवरी सामान कूरियर वापस ले लो लूँगा लूंगा लेना रद्द मैंने मैं किया अब माफ फोन बंद मैसेज संदेश मत कॉल नंबर घर बाहर ऑफिस
  नकद पैसे पैसा ऑनलाइन भुगतान पेमेंट लिंक यूपीआई छूट रिफंड मुफ्त क्या क्यों कब कहाँ कौन कैसे कोई कुछ सब बेकार परेशान पूरा नया पुराना लिखा छूट धन्यवाद शुक्रिया
  पिनकोड पिन कोड लैंडमार्क भाई बहन पत्नी पति रुको भैया सॉरी ओके बदल बदलना बदलो नाम
  முகவரி தவறு சரி சரியான சரிதான் ஆம் ஆமாம் ஆமா இல்லை இல்ல வேண்டும் வேண்டாம் வேணும் வேணாம் நான் நாங்கள் நீங்கள் என் எனது எங்கள் உங்கள் இது இதை அது அதை இந்த அந்த
  நாளை மறுநாள் இன்று இன்னைக்கு நாளைக்கு காலை மதியம் மாலை இரவு மணி மணிக்கு தேதி திங்கள் செவ்வாய் புதன் வியாழன் வெள்ளி சனி ஞாயிறு டிசம்பர் ஜனவரி
  அனுப்புங்கள் அனுப்பு அனுப்பவும் வாருங்கள் வாங்க வரவும் வரலாம் கொடுங்கள் கொடுத்தால் ஆர்டர் பார்சல் டெலிவரி செய்யவில்லை செய்யுங்கள் ரத்து திருப்பி திரும்ப இனி
  பணம் ஆன்லைனில் ஆன்லைன் செலுத்தலாமா செலுத்துகிறேன் லிங்க் தள்ளுபடி இலவசம் வாங்குகிறேன் மன்னிக்கவும் போன் எடுக்கவில்லை வீட்டில் வீடு வெளியே என்ன எப்போது யார் எங்கே ஏன்
  பின்கோடு பின் கோடு லேண்ட்மார்க் எண் புதிய முழு மாற்ற மாற்றவும் நன்றி தொல்லை ஒரு மற்றும் ஆனால் பிறகு`);
const isListed = (t) => HINGLISH.has(t) || ENGLISH.has(t) || EVERYDAY.has(t);
// Tamil adds endings to a word: புதன் (Wednesday) becomes புதன்கிழமை, and காலை (morning) becomes காலையில்.
const TAMIL_ENDING = /(கிழமை)?(க்கு|யில்|யில|யிலேயே|யா|ங்க)?$/;
const isPlain = (t) => isListed(t) || (/[\u0b80-\u0bff]/.test(t) && isListed(t.replace(TAMIL_ENDING, '')));

const PLACE = words(`flat house plot lane street st road rd nagar colony sector apartment apartments apts apt cross block floor building bldg tower society
  phase layout enclave extension extn vihar puram marg chowk makaan makan gali mohalla galli near opposite opp behind beside landmark address pincode pin
  temple mandir masjid church school college hospital market bazaar station atm bank stand
  फ्लैट मकान प्लॉट गली मोहल्ला रोड सड़क नगर कॉलोनी सेक्टर अपार्टमेंट बिल्डिंग मंजिल ब्लॉक पता पिनकोड पास सामने पीछे मंदिर स्कूल अस्पताल बैंक चौक लैंडमार्क
  தெரு சாலை நகர் காலனி முகவரி பின்கோடு அருகில் எதிரில் பின்னால் பக்கத்தில் கோவில் பள்ளி வங்கி மாடி பிளாட் அடுக்குமாடி லேண்ட்மார்க்`);
// "ke paas" means near. "mere paas" means I have.
const hasPlace = (toks) => toks.some((t, i) => PLACE.has(t) ? !(t === 'पास' && toks[i - 1] !== 'के') : t === 'paas' && toks[i - 1] === 'ke');
// True when a message can hold an address. The LLM must not get it unless isCommonOnly() is also true.
export const isAddressLike = (text) => hasPlace(tokens(text)) || /(?<!\d)\d{3}\s?\d{3}(?!\d)/.test(normalize(text));
export const isCommonOnly = (text) => tokens(text).every(isPlain);
export const hasPlaceWord = (text) => hasPlace(tokens(text));

const PHONE = /(?<!\d)(?:\+?91[\s-]*)?[6-9](?:[\s-]*\d){9}(?!\d)/g;
const NUMBER_WORDS = /\b(?:(?:zero|one|two|three|four|five|six|seven|eight|nine|ek|do|teen|char|paanch)\b[\s,.-]*){5,}/gi;

// Fails closed: only listed everyday words and short numbers pass. All else becomes a tag.
export function mask(text) {
  return normalize(text)
    .replace(/[[\]]/g, ' ')
    .replace(/\S+@\S+|https?:\/\/\S+/g, ' [ID] ')
    .replace(/\d(?:[\s.,()/-]*\d){7,}/g, (n) => (/^\d{4}-\d\d-\d\d$/.test(n) ? n : ' [NUMBER] '))
    .replace(NUMBER_WORDS, ' [NUMBER] ')
    .replace(/\[[A-Z]+\]|[\p{L}\p{M}\p{N}]+/gu, (part) => {
      if (part.startsWith('[') || /^(\d{1,2}(am|pm|st|nd|rd|th)?|202\d)$/i.test(part)) return part;
      if (/^\d+$/.test(part)) return '[NUMBER]';
      return isPlain(key(part)) ? part : '[X]';
    })
    .replace(/\[X\](?:[\s,./#&-]*\[X\])+/g, '[X]')
    .replace(/\s+/g, ' ')
    .trim();
}

const DAY_WORDS = [
  ['day_after_tomorrow', /day after tomorrow|\b(parson?|prso|marunaal)\b|परसों?|மறுநாள்/],
  ['tomorrow', /\b(tomorrow|tommorow|tomorow|tmrw|tmr|kal|kl|naalai|naalaikku)\b|कल|நாளை/],
  ['today', /\b(today|tonight|aaj)\b|आज|இன்று|இன்னைக்கு/],
  ['monday', /\b(monday|somvar)\b|सोमवार|திங்கள்/],
  ['tuesday', /\b(tuesday|mangalvar)\b|मंगलवार|செவ்வாய்/],
  ['wednesday', /\b(wednesday|wensday|wednsday|budhvar)\b|बुधवार|புதன்/],
  ['thursday', /\b(thursday|guruvar)\b|गुरुवार|வியாழன்/],
  ['friday', /\b(friday|shukravar)\b|शुक्रवार|வெள்ளி/],
  ['saturday', /\b(saturday|shanivar)\b|शनिवार|சனி/],
  ['sunday', /\b(sunday|ravivar|itwar)\b|रविवार|ஞாயிறு/],
];
const SLOT_WORDS = [
  ['morning', /\b(morning|mrng|mrning|subah|subh|sbh|kaalai)\b|सुबहा?|காலை/],
  ['afternoon', /\b(afternoon|dopahar|madhiyam)\b|दोपहर|மதியம்/],
  ['evening', /\b(evening|evning|evng|tonight|shaam|sham|maalai)\b|शाम|மாலை|சாயங்காலம்|சாயந்திரம்/],
];

// Reads simple day and slot words, for messages that the LLM must not see.
export function readWhen(text) {
  const t = tokens(text).join(' ');
  const find = (list) => list.find(([, re]) => re.test(t))?.[0] ?? null;
  return { day: find(DAY_WORDS), slot: find(SLOT_WORDS) };
}

const WHEN_FILLER = words(`please pls plz yes ok okay haan ji hai sir in the at on for it is me to come deliver send ko mein bhej bhejo bhejna do dena aana aao aa jao vaanga anuppunga
  कृपया हाँ हां जी है को में भेज भेजो भेजिए दो दीजिए आना आओ ஆம் சரி க்கு வாருங்கள் வாங்க வரவும் அனுப்புங்கள் அனுப்பவும்`);

// Returns null when the message says anything more than a day or a time. Then the AI must read it.
export function readSimpleWhen(text) {
  const when = readWhen(text);
  if (!when.day && !when.slot) return null;
  let rest = tokens(text).join(' ');
  for (const [name, re] of [...DAY_WORDS, ...SLOT_WORDS]) if (name === when.day || name === when.slot) rest = rest.replace(re, ' ');
  // "நாளை மறுநாள்" is one day: the pattern above removes only its second word.
  if (when.day === 'day_after_tomorrow') rest = rest.replace(/நாளை|\bnaalai\b/, ' ');
  return tokens(rest).every((t) => WHEN_FILLER.has(t)) ? when : null;
}

const YES = words(`yes ys yep yeah ya y ok okay okey correct right sure confirm confirmed fine perfect great ahead absolutely haan han haa ha hn haanji hanji aama aamaam sari
  sahi theek thik bilkul हाँ हां हा सही ठीक बिल्कुल ओके ஆம் ஆமாம் ஆமா சரி சரிதான் ஓகே 👍`);
const YES_FILLER = words(`it is that thats s please go all looks sounds good done ji hai kar do kardo sir जी है கண்டிப்பாக`);
const NO = words('no nope nah nahi nahin nai galat wrong नहीं नही गलत இல்லை இல்ல தவறு');
const NO_FILLER = words('it is that thats s ji hai sir जी है this');

// Returns 'confirm' or 'deny' only when the whole message is a plain yes or no.
export function plainAnswer(text) {
  const toks = text.includes('👍') ? [...tokens(text), '👍'] : tokens(text);
  const only = (main, filler) => toks.some((t) => main.has(t)) && toks.every((t) => main.has(t) || filler.has(t));
  return only(YES, YES_FILLER) ? 'confirm' : only(NO, NO_FILLER) ? 'deny' : null;
}

const STOP_ALONE = new Set([
  'stop', 'stop stop', 'please stop', 'stop please', 'stop it', 'unsubscribe', 'opt out', 'optout', 'band karo', 'bas band karo', 'stop karo',
  'बंद करो', 'बंद करें', 'बंद कीजिए', 'बंद कर दो', 'स्टॉप', 'स्टाप', 'रोको', 'நிறுத்து', 'நிறுத்துங்கள்', 'நிறுத்தவும்', 'ஸ்டாப்',
].map(key));
const STOP_PHRASE = [
  /\bstop\b.{0,25}\b(messag\w*|msgs?|texting|sms|contacting)\b/,
  /\b(messages?|msgs?|sms|bhejna)\b.{0,12}\bband kar/,
  /\b(messages?|msgs?|sms)\b.{0,8}\bmat (kar|bhej|kij)/,
  /(मैसेज|मेसेज|संदेश).{0,12}(मत|बंद)/,
  /\b(do not|dont|don't|don t|never)\s+(ever\s+)?(contact|message|text)\s+me\b/,
  /\b(contact|sampark)\b.{0,8}\bmat\b/,
  /(संपर्क|सम्पर्क|कॉन्टैक्ट).{0,8}(मत|न कर|बंद)/,
  /தொடர்பு.{0,12}(வேண்டாம்|கொள்ளாதீர்கள்|கொள்ளாதே)/,
  /(மெசேஜ்|செய்தி|மெசேஜ).{0,20}(வேண்டாம்|அனுப்பாதீர்கள்|அனுப்பாதே|நிறுத்து)/,
];

// Runs before the LLM, so an opt-out works even when the LLM is down. The LLM finds less common wordings.
export function isStop(text) {
  const t = tokens(text).join(' ');
  if (STOP_ALONE.has(t)) return true;
  return !/parcel|order|deliver|पार्सल|ऑर्डर|பார்சல்|ஆர்டர்/.test(t) && STOP_PHRASE.some((re) => re.test(t));
}

// Returns null when the message does not show a language, for example "ok" or a bare address.
export function detectLanguage(text) {
  if (/[\u0b80-\u0bff]/.test(text)) return 'ta';
  if (/[\u0900-\u097f]/.test(text)) return 'hi';
  const toks = tokens(text);
  const hinglish = toks.filter((t) => HINGLISH.has(t)).length;
  const english = toks.filter((t) => ENGLISH.has(t)).length;
  if (hinglish && hinglish >= english) return 'hinglish';
  return english && !plainAnswer(text) && !isStop(text) ? 'en' : null;
}

const EDGE = words(`should be the address is it its s my our full complete correct sorry and at in no to of
  mera meri mere hai ka ki ke ko ghar pata galat sahi aur ye yeh hum please wrong here i am live stay we
  पता है मेरा मेरी मेरे का की के को घर गलत सही और यह हैं पूरा முகவரி என் எனது எங்கள் சரியான இது மற்றும் வீடு`);

function trimEdges(segment) {
  let s = segment.trim();
  for (;;) {
    const first = /^[^\p{L}\p{M}\p{N}]*([\p{L}\p{M}\p{N}]+)[\s:'-]+/u.exec(s);
    // "House 14" is the house number, but "house is at ..." is not a part of the address.
    if (!first || !EDGE.has(key(first[1])) || /^(ghar|घर|வீடு)\s+\d/iu.test(s)) break;
    s = s.slice(first[0].length);
  }
  for (;;) {
    const last = /[\s:'-]+([\p{L}\p{M}\p{N}]+)[^\p{L}\p{M}\p{N}]*$/u.exec(s);
    if (!last || !EDGE.has(key(last[1]))) break;
    s = s.slice(0, last.index);
  }
  return s.replace(/^[\s,:;.-]+|[\s,:;.-]+$/g, '');
}

const PIN_LABEL = String.raw`(?:pin\s*code|pincode|pin|पिन\s*कोड|पिनकोड|पिन|பின்\s*கோடு|பின்கோடு|பின்)\s*(?:number|no\.?|is|hai|है|:|-|=)*\s*`;
const BEFORE = /(^|[\s,])(near\s*by|nearby|near|close to|next to|beside|opposite|opp\.?|behind|in front of)\s+([^,.;।\n]+)/iu;
const LABEL = /(^|[\s,])(?:landmark|लैंडमार्क|லேண்ட்மார்க்)\s*(?:is|hai|है|:|-)*\s*(?:near\s+)?([^,.;।\n]+)/iu;
const AFTER = /([^,.;।\n]+?)\s+(?:(?:ke|k|के)\s+)?(paas|pas|pass|samne|saamne|peeche|piche|पास|सामने|पीछे|அருகில்|அருகே|பக்கத்தில்|எதிரில்|பின்னால்)(?=[\s,.;।]|$)(?:\s+(?:hai|mein|है|में))?/iu;

// Splits an address into parts without any outside service. Missing parts are null.
export function parseAddress(text) {
  let t = ` ${normalize(text).replace(PHONE, ' ').replace(/\b(new|naya|updated)\s+(address|pata)\b/gi, ' address')} `;
  let pincode = null;
  let badPincode = null;

  const six = [...t.matchAll(/(?<!\d)\d{6}(?!\d)/g)].at(-1)?.[0];
  const labelled = new RegExp(`${PIN_LABEL}(\\d[\\d\\s-]*\\d|\\d)`, 'iu').exec(t);
  const labelledDigits = labelled?.[1].replace(/\D/g, '');
  if (six) pincode = six;
  else if (labelledDigits?.length === 6) pincode = labelledDigits;
  else if (labelled) badPincode = labelledDigits;
  else badPincode = /(?<!\d)(\d{5}|\d{7,8})(?!\d)\s*(?:hai|है)?[\s.!।]*$/u.exec(t)?.[1] ?? null;

  if (labelled && (labelledDigits === (pincode ?? badPincode))) t = t.replace(labelled[0], ', ');
  if (six) t = t.replace(new RegExp(`(?:${PIN_LABEL})?${six}`, 'giu'), ', ');
  else if (badPincode && !labelled) t = t.replace(badPincode, ', ');
  t = t.replace(new RegExp(`[\\s,]${PIN_LABEL}(?=[,.\\s]*$)`, 'iu'), ', ');

  const real = (s) => s && tokens(s).some((w) => !isPlain(w)) ? s : null;
  let landmark = null;
  let match;
  if ((match = LABEL.exec(t)) && real(trimEdges(match[2]))) {
    landmark = trimEdges(match[2]);
  } else if ((match = BEFORE.exec(t)) && real(trimEdges(match[3]))) {
    landmark = trimEdges(match[3]);
    if (!/^(near|nearby|close|next|beside)/i.test(match[2])) landmark = `${match[2]} ${landmark}`;
  } else if ((match = AFTER.exec(t)) && real(trimEdges(match[1]))) {
    landmark = trimEdges(match[1]);
  }
  if (landmark) t = t.replace(match[0], ', ');

  const kept = [];
  for (const sentence of t.split(/(?<!\b(?:dr|st|no|opp|mr|mrs|smt|apt|bldg|rd))[.?!।]+\s|\n/iu)) {
    const toks = tokens(sentence);
    // "House no is missing" talks about the address and is not a part of it.
    if (toks.length > 2 && toks.every((w) => isPlain(w) || PLACE.has(w))) continue;
    for (const segment of sentence.split(/[,;]|:\s/)) {
      const part = trimEdges(segment);
      const segmentTokens = tokens(part);
      if (segmentTokens.length && !segmentTokens.every(isPlain)) kept.push(part);
    }
  }
  let line1 = kept.join(', ') || null;
  if (!line1 && landmark && /\d/.test(landmark) && hasPlace(tokens(landmark))) [line1, landmark] = [landmark, null];
  return { line1, landmark, pincode, badPincode };
}

// The TMS refuses a very short house line.
export const isUsableLine = (line) => Boolean(line) && line.length >= 5 && /\p{L}/u.test(line);
