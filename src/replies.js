const LOCALES = { en: 'en-IN', hinglish: 'en-IN', hi: 'hi-IN', ta: 'ta-IN' };
export const LANGUAGES = Object.keys(LOCALES);

const SLOTS = {
  en: { morning: 'morning', afternoon: 'afternoon', evening: 'evening' },
  hinglish: { morning: 'subah', afternoon: 'dopahar', evening: 'shaam' },
  hi: { morning: 'सुबह', afternoon: 'दोपहर', evening: 'शाम' },
  ta: { morning: 'காலை', afternoon: 'மதியம்', evening: 'மாலை' },
};

// Each entry is in the order of LANGUAGES. The AI never writes a reply.
const TEXTS = {
  CUSTOMER_NOT_REACHABLE: [
    'Hello, this is the delivery team for your {brand} order. We could not reach you, so your parcel was not delivered. Which day and time suit you: morning, afternoon or evening?',
    'Namaste, hum aapke {brand} order ki delivery team se hain. Aapse sampark nahi ho paya, isliye parcel deliver nahi hua. Kaunsa din aur samay theek rahega: subah, dopahar ya shaam?',
    'नमस्ते, हम आपके {brand} ऑर्डर की डिलीवरी टीम से हैं। आपसे संपर्क नहीं हो पाया, इसलिए पार्सल डिलीवर नहीं हुआ। कौन सा दिन और समय ठीक रहेगा: सुबह, दोपहर या शाम?',
    'வணக்கம், உங்கள் {brand} ஆர்டரின் டெலிவரி குழு பேசுகிறோம். உங்களைத் தொடர்பு கொள்ள முடியவில்லை, அதனால் பார்சல் டெலிவரி ஆகவில்லை. எந்த நாள், எந்த நேரம் வசதி: காலை, மதியம் அல்லது மாலை?',
  ],
  FUTURE_DELIVERY_REQUESTED: [
    'Hello, this is the delivery team for your {brand} order. You asked for a later delivery. Which day and time suit you: morning, afternoon or evening?',
    'Namaste, hum aapke {brand} order ki delivery team se hain. Aapne baad mein delivery ke liye kaha tha. Kaunsa din aur samay theek rahega: subah, dopahar ya shaam?',
    'नमस्ते, हम आपके {brand} ऑर्डर की डिलीवरी टीम से हैं। आपने बाद में डिलीवरी के लिए कहा था। कौन सा दिन और समय ठीक रहेगा: सुबह, दोपहर या शाम?',
    'வணக்கம், உங்கள் {brand} ஆர்டரின் டெலிவரி குழு பேசுகிறோம். பிறகு டெலிவரி செய்யுமாறு கேட்டிருந்தீர்கள். எந்த நாள், எந்த நேரம் வசதி: காலை, மதியம் அல்லது மாலை?',
  ],
  ADDRESS_ISSUE: [
    'Hello, this is the delivery team for your {brand} order. The courier could not find your address. Could you please share your house number and street, a landmark, and the 6-digit pincode?',
    'Namaste, hum aapke {brand} order ki delivery team se hain. Courier ko aapka address nahi mila. Kripya apna ghar ka number aur gali, landmark aur 6 ank ka pincode bhejiye.',
    'नमस्ते, हम आपके {brand} ऑर्डर की डिलीवरी टीम से हैं। कूरियर को आपका पता नहीं मिला। कृपया अपना मकान नंबर और गली, लैंडमार्क और 6 अंकों का पिनकोड भेजिए।',
    'வணக்கம், உங்கள் {brand} ஆர்டரின் டெலிவரி குழு பேசுகிறோம். கூரியரால் உங்கள் முகவரியைக் கண்டுபிடிக்க முடியவில்லை. உங்கள் வீட்டு எண், தெரு, லேண்ட்மார்க் மற்றும் 6 இலக்க பின்கோடை அனுப்புங்கள்.',
  ],
  COD_NOT_READY: [
    'Hello, this is the delivery team for your {brand} order. The cash was not ready at delivery. Do you want to pay online? Or tell us a day and time for a new delivery with cash.',
    'Namaste, hum aapke {brand} order ki delivery team se hain. Delivery ke samay cash taiyar nahi tha. Kya aap online payment karna chahte hain? Ya cash ke saath nayi delivery ka din aur samay bataiye.',
    'नमस्ते, हम आपके {brand} ऑर्डर की डिलीवरी टीम से हैं। डिलीवरी के समय नकद तैयार नहीं था। क्या आप ऑनलाइन भुगतान करना चाहते हैं? या नकद के साथ नई डिलीवरी का दिन और समय बताइए।',
    'வணக்கம், உங்கள் {brand} ஆர்டரின் டெலிவரி குழு பேசுகிறோம். டெலிவரி நேரத்தில் பணம் தயாராக இல்லை. ஆன்லைனில் செலுத்த விரும்புகிறீர்களா? அல்லது பணத்துடன் புதிய டெலிவரிக்கு நாளும் நேரமும் சொல்லுங்கள்.',
  ],
  CUSTOMER_REFUSED: [
    'Hello, this is the delivery team for your {brand} order. The courier told us that the parcel was refused. Do you still want this order?',
    'Namaste, hum aapke {brand} order ki delivery team se hain. Courier ne bataya ki parcel lene se mana kiya gaya. Kya aapko yeh order chahiye?',
    'नमस्ते, हम आपके {brand} ऑर्डर की डिलीवरी टीम से हैं। कूरियर ने बताया कि पार्सल लेने से मना किया गया। क्या आपको यह ऑर्डर चाहिए?',
    'வணக்கம், உங்கள் {brand} ஆர்டரின் டெலிவரி குழு பேசுகிறோம். பார்சல் மறுக்கப்பட்டதாக கூரியர் தெரிவித்தார். இந்த ஆர்டர் உங்களுக்கு வேண்டுமா?',
  ],

  ask_when: [
    'Which day and time suit you: morning, afternoon or evening?',
    'Kaunsa din aur samay theek rahega: subah, dopahar ya shaam?',
    'कौन सा दिन और समय ठीक रहेगा: सुबह, दोपहर या शाम?',
    'எந்த நாள், எந்த நேரம் வசதி: காலை, மதியம் அல்லது மாலை?',
  ],
  ask_day: ['Which day suits you?', 'Kaunsa din theek rahega?', 'कौन सा दिन ठीक रहेगा?', 'எந்த நாள் வசதி?'],
  ask_slot: [
    'Which time suits you on {date}: {slots}?',
    '{date} ko kaunsa samay theek rahega: {slots}?',
    '{date} को कौन सा समय ठीक रहेगा: {slots}?',
    '{date} அன்று எந்த நேரம் வசதி: {slots}?',
  ],
  ask_address: [
    'Could you please share your full address? Example: Flat 7, Example Heights, near Clock Tower, 400001.',
    'Kripya apna poora address bhejiye. Udaharan: Flat 7, Example Heights, Clock Tower ke paas, 400001.',
    'कृपया अपना पूरा पता भेजिए। उदाहरण: Flat 7, Example Heights, Clock Tower के पास, 400001.',
    'உங்கள் முழு முகவரியை அனுப்புங்கள். உதாரணம்: Flat 7, Example Heights, Clock Tower அருகில், 400001.',
  ],
  ask_pincode: [
    'Could you please share the correct 6-digit pincode?',
    'Kripya sahi 6 ank ka pincode bhejiye.',
    'कृपया सही 6 अंकों का पिनकोड भेजिए।',
    'சரியான 6 இலக்க பின்கோடை அனுப்புங்கள்.',
  ],
  ask_landmark: [
    'Could you please share a landmark near your house?',
    'Kripya apne ghar ke paas ka koi landmark bataiye.',
    'कृपया अपने घर के पास का कोई लैंडमार्क बताइए।',
    'உங்கள் வீட்டின் அருகில் உள்ள ஒரு லேண்ட்மார்க்கைச் சொல்லுங்கள்.',
  ],
  ask_pay: [
    'Do you want to pay online? Or tell us a day and time for a new delivery.',
    'Kya aap online payment karna chahte hain? Ya nayi delivery ka din aur samay bataiye.',
    'क्या आप ऑनलाइन भुगतान करना चाहते हैं? या नई डिलीवरी का दिन और समय बताइए।',
    'ஆன்லைனில் செலுத்த விரும்புகிறீர்களா? அல்லது புதிய டெலிவரிக்கு நாளும் நேரமும் சொல்லுங்கள்.',
  ],
  ask_want: ['Do you still want this order?', 'Kya aapko yeh order chahiye?', 'क्या आपको यह ऑर्डर चाहिए?', 'இந்த ஆர்டர் உங்களுக்கு வேண்டுமா?'],

  sum_address: ['New address: {address}.', 'Naya address: {address}.', 'नया पता: {address}।', 'புதிய முகவரி: {address}.'],
  sum_when: ['Delivery on {date}, {slot}.', 'Delivery {date}, {slot} ko.', 'डिलीवरी {date}, {slot} को।', 'டெலிவரி {date}, {slot}.'],
  sum_prepaid: [
    'We will switch your order to online payment and send you a payment link.',
    'Hum aapka order online payment par badal denge aur payment link bhejenge.',
    'हम आपका ऑर्डर ऑनलाइन भुगतान पर बदल देंगे और भुगतान लिंक भेजेंगे।',
    'உங்கள் ஆர்டரை ஆன்லைன் கட்டணத்திற்கு மாற்றி, கட்டண லிங்கை அனுப்புவோம்.',
  ],
  sum_rto: [
    'We will cancel the delivery and return the parcel to the seller.',
    'Hum delivery cancel karke parcel seller ko wapas bhej denge.',
    'हम डिलीवरी रद्द करके पार्सल विक्रेता को वापस भेज देंगे।',
    'டெலிவரியை ரத்து செய்து, பார்சலை விற்பனையாளருக்குத் திருப்பி அனுப்புவோம்.',
  ],
  is_correct: ['Is this correct?', 'Kya yeh sahi hai?', 'क्या यह सही है?', 'இது சரியா?'],

  done_address: ['Done. We saved your new address.', 'Ho gaya. Aapka naya address save ho gaya hai.', 'हो गया। आपका नया पता सेव हो गया है।', 'முடிந்தது. உங்கள் புதிய முகவரி சேமிக்கப்பட்டது.'],
  done_when: [
    'Done. A new delivery is booked for {date}, {slot}.',
    'Ho gaya. Nayi delivery {date}, {slot} ke liye book ho gayi hai.',
    'हो गया। नई डिलीवरी {date}, {slot} के लिए बुक हो गई है।',
    'முடிந்தது. புதிய டெலிவரி {date}, {slot} பதிவு செய்யப்பட்டது.',
  ],
  done_prepaid: [
    'Done. Your order is now on online payment. You will get a payment link.',
    'Ho gaya. Aapka order ab online payment par hai. Aapko payment link milega.',
    'हो गया। आपका ऑर्डर अब ऑनलाइन भुगतान पर है। आपको भुगतान लिंक मिलेगा।',
    'முடிந்தது. உங்கள் ஆர்டர் இப்போது ஆன்லைன் கட்டணத்தில் உள்ளது. கட்டண லிங்க் வரும்.',
  ],
  done_rto: [
    'Done. The parcel will go back to the seller.',
    'Ho gaya. Parcel seller ko wapas chala jayega.',
    'हो गया। पार्सल विक्रेता को वापस चला जाएगा।',
    'முடிந்தது. பார்சல் விற்பனையாளருக்குத் திரும்பிச் செல்லும்.',
  ],

  past: ['That day has passed. The nearest day is {date}.', 'Woh din nikal chuka hai. Sabse paas ka din {date} hai.', 'वह दिन निकल चुका है। सबसे नज़दीकी दिन {date} है।', 'அந்த நாள் கடந்துவிட்டது. அடுத்த அருகிலுள்ள நாள் {date}.'],
  sunday: ['We do not deliver on Sunday. The nearest day is {date}.', 'Hum Sunday ko delivery nahi karte. Sabse paas ka din {date} hai.', 'हम रविवार को डिलीवरी नहीं करते। सबसे नज़दीकी दिन {date} है।', 'ஞாயிற்றுக்கிழமை டெலிவரி இல்லை. அருகிலுள்ள நாள் {date}.'],
  too_far: ['We can deliver only within the next 3 days. The nearest day is {date}.', 'Hum sirf agle 3 din mein delivery kar sakte hain. Sabse paas ka din {date} hai.', 'हम सिर्फ़ अगले 3 दिनों में डिलीवरी कर सकते हैं। सबसे नज़दीकी दिन {date} है।', 'அடுத்த 3 நாட்களுக்குள் மட்டுமே டெலிவரி செய்ய முடியும். அருகிலுள்ள நாள் {date}.'],
  slot_ended: ['That time has ended for today. The nearest day is {date}.', 'Aaj ka woh samay nikal chuka hai. Sabse paas ka din {date} hai.', 'आज का वह समय निकल चुका है। सबसे नज़दीकी दिन {date} है।', 'இன்று அந்த நேரம் முடிந்துவிட்டது. அருகிலுள்ள நாள் {date}.'],
  bad_pincode: ['The pincode {pincode} is not correct.', 'Pincode {pincode} sahi nahi hai.', 'पिनकोड {pincode} सही नहीं है।', 'பின்கோடு {pincode} சரியானது அல்ல.'],
  not_served: ['We do not deliver to pincode {pincode}.', 'Hum pincode {pincode} par delivery nahi karte.', 'हम पिनकोड {pincode} पर डिलीवरी नहीं करते।', 'பின்கோடு {pincode} பகுதிக்கு டெலிவரி இல்லை.'],
  already_booked: ['This is already booked: {date}, {slot}.', 'Yeh pehle se book hai: {date}, {slot}.', 'यह पहले से बुक है: {date}, {slot}।', 'இது ஏற்கனவே பதிவு செய்யப்பட்டுள்ளது: {date}, {slot}.'],
  already_prepaid: ['Your order is already on online payment.', 'Aapka order pehle se online payment par hai.', 'आपका ऑर्डर पहले से ऑनलाइन भुगतान पर है।', 'உங்கள் ஆர்டர் ஏற்கனவே ஆன்லைன் கட்டணத்தில் உள்ளது.'],

  privacy: [
    'We use your details only for this delivery. Our team and the courier can see them.',
    'Hum aapki jaankari sirf is delivery ke liye istemal karte hain. Hamari team aur courier ise dekh sakte hain.',
    'हम आपकी जानकारी सिर्फ़ इस डिलीवरी के लिए इस्तेमाल करते हैं। हमारी टीम और कूरियर इसे देख सकते हैं।',
    'உங்கள் விவரங்களை இந்த டெலிவரிக்கு மட்டுமே பயன்படுத்துகிறோம். எங்கள் குழுவும் கூரியரும் அவற்றைப் பார்க்க முடியும்.',
  ],
  no_discount: [
    'We cannot promise a discount or refund. We can deliver your order again or return it.',
    'Hum discount ya refund ka vaada nahi kar sakte. Hum order dobara deliver kar sakte hain ya wapas bhej sakte hain.',
    'हम छूट या रिफंड का वादा नहीं कर सकते। हम ऑर्डर दोबारा डिलीवर कर सकते हैं या वापस भेज सकते हैं।',
    'தள்ளுபடி அல்லது பணம் திரும்பத் தருவதாக எங்களால் உறுதி தர முடியாது. ஆர்டரை மீண்டும் டெலிவரி செய்யலாம் அல்லது திருப்பி அனுப்பலாம்.',
  ],
  only_delivery: [
    'We can help only with this delivery.',
    'Hum sirf is delivery mein madad kar sakte hain.',
    'हम सिर्फ़ इस डिलीवरी में मदद कर सकते हैं।',
    'இந்த டெலிவரி பற்றி மட்டுமே எங்களால் உதவ முடியும்.',
  ],
  not_understood: [
    'Sorry, we did not understand your message.',
    'Maaf kijiye, hum aapka message samajh nahi paaye.',
    'माफ़ कीजिए, हम आपका मैसेज समझ नहीं पाए।',
    'மன்னிக்கவும், உங்கள் மெசேஜ் எங்களுக்குப் புரியவில்லை.',
  ],
  offer_help: [
    'We can help you with this here, right now. If you still want to talk to a person, please say so again, and our team will contact you.',
    'Hum isme abhi yahin aapki madad kar sakte hain. Agar aap phir bhi kisi vyakti se baat karna chahte hain, to dobara bataiye, hamari team aapse sampark karegi.',
    'हम इसमें अभी यहीं आपकी मदद कर सकते हैं। अगर आप फिर भी किसी व्यक्ति से बात करना चाहते हैं, तो दोबारा बताइए, हमारी टीम आपसे संपर्क करेगी।',
    'இதற்கு இங்கேயே, இப்போதே உதவ முடியும். நீங்கள் இன்னும் ஒருவரிடம் பேச விரும்பினால், மீண்டும் சொல்லுங்கள், எங்கள் குழு உங்களைத் தொடர்பு கொள்ளும்.',
  ],
  sorry_staff: [
    'We are sorry for the trouble. Our team will contact you and help you with this delivery.',
    'Aapko hui pareshani ke liye hum maafi chahte hain. Hamari team aapse sampark karke is delivery mein madad karegi.',
    'आपको हुई परेशानी के लिए हम माफ़ी चाहते हैं। हमारी टीम आपसे संपर्क करके इस डिलीवरी में मदद करेगी।',
    'உங்களுக்கு ஏற்பட்ட சிரமத்திற்கு மன்னிக்கவும். எங்கள் குழு உங்களைத் தொடர்பு கொண்டு இந்த டெலிவரிக்கு உதவும்.',
  ],
  reminder: [
    'This is a reminder about your {brand} order. If we do not hear from you, the parcel may go back to the seller.',
    'Yeh aapke {brand} order ke baare mein ek reminder hai. Aapka jawab nahi mila, toh parcel seller ko wapas ja sakta hai.',
    'यह आपके {brand} ऑर्डर के बारे में एक रिमाइंडर है। आपका जवाब नहीं मिला, तो पार्सल विक्रेता को वापस जा सकता है।',
    'இது உங்கள் {brand} ஆர்டர் பற்றிய நினைவூட்டல். உங்கள் பதில் கிடைக்கவில்லை என்றால், பார்சல் விற்பனையாளருக்குத் திரும்பிச் செல்லலாம்.',
  ],
  thanks: ['Thank you.', 'Dhanyavaad.', 'धन्यवाद।', 'நன்றி.'],
  staff: ['Our team will contact you about this delivery.', 'Hamari team is delivery ke baare mein aapse sampark karegi.', 'हमारी टीम इस डिलीवरी के बारे में आपसे संपर्क करेगी।', 'இந்த டெலிவரி பற்றி எங்கள் குழு உங்களைத் தொடர்பு கொள்ளும்.'],
  staff_write: [
    'We have your request, but we could not confirm it in our system. Our team will complete it.',
    'Aapki request mil gayi hai, lekin system mein confirm nahi ho payi. Hamari team ise poora karegi.',
    'आपका अनुरोध मिल गया है, लेकिन सिस्टम में पुष्टि नहीं हो पाई। हमारी टीम इसे पूरा करेगी।',
    'உங்கள் கோரிக்கை கிடைத்தது, ஆனால் எங்கள் கணினியில் உறுதி செய்ய முடியவில்லை. எங்கள் குழு இதை முடிக்கும்.',
  ],
  connecting: [
    'Connecting you to our delivery team.',
    'Aapko hamari delivery team se jod rahe hain.',
    'आपको हमारी डिलीवरी टीम से जोड़ रहे हैं।',
    'உங்களை எங்கள் டெலிவரி குழுவுடன் இணைக்கிறோம்.',
  ],
  joined: [
    '{name} from the delivery team joined the chat.',
    'Delivery team se {name} chat mein aa gaye hain.',
    'डिलीवरी टीम से {name} चैट में आ गए हैं।',
    'டெலிவரி குழுவிலிருந்து {name} சாட்டில் இணைந்துள்ளார்.',
  ],
  assistant_back: [
    'The automatic assistant is answering again.',
    'Ab automatic assistant jawab de raha hai.',
    'अब ऑटोमैटिक असिस्टेंट जवाब दे रहा है।',
    'இப்போது தானியங்கி உதவியாளர் மீண்டும் பதிலளிக்கிறார்.',
  ],
  stopped: [
    'Okay, we will not message you again. This does not cancel your order.',
    'Theek hai, hum aapko dobara message nahi karenge. Isse aapka order cancel nahi hota.',
    'ठीक है, हम आपको दोबारा मैसेज नहीं करेंगे। इससे आपका ऑर्डर रद्द नहीं होता।',
    'சரி, இனி உங்களுக்கு மெசேஜ் அனுப்ப மாட்டோம். இதனால் உங்கள் ஆர்டர் ரத்து ஆகாது.',
  ],
};

export function reply(language, name, values = {}) {
  const shown = { ...values };
  if (values.date) {
    shown.date = new Intl.DateTimeFormat(LOCALES[language], { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
      .format(new Date(values.date));
  }
  if (values.slot) shown.slot = SLOTS[language][values.slot];
  if (values.slots) shown.slots = values.slots.map((s) => SLOTS[language][s]).join(' / ');
  return TEXTS[name][LANGUAGES.indexOf(language)].replace(/\{(\w+)\}/g, (_, field) => shown[field]);
}
