import { dateProblem, nearestDate, openSlots, resolveDay, today, weekday } from './dates.js';
import { LANGUAGES, reply } from './replies.js';
import {
  detectLanguage, hasPlaceWord, isAddressLike, isCommonOnly, isStop, isUsableLine, mask, parseAddress, plainAnswer, readSimpleWhen, readWhen,
} from './text.js';
import { saveToTms } from './writes.js';

const FIRST_QUESTION = {
  CUSTOMER_NOT_REACHABLE: 'when',
  FUTURE_DELIVERY_REQUESTED: 'when',
  ADDRESS_ISSUE: 'address',
  COD_NOT_READY: 'pay',
  CUSTOMER_REFUSED: 'want',
};
const ADDRESS_QUESTIONS = ['address', 'pincode', 'landmark'];
const MAX_REPEATS = 2;
const NEGATIVE = /\b(no|not|nahi|nahin)\b|नहीं|இல்லை/iu;
// The TMS does not tell us the city of a pincode. These are the pilot cities, by the first three digits.
const CITIES = {
  110: 'Delhi', 226: 'Lucknow', 302: 'Jaipur', 400: 'Mumbai', 411: 'Pune', 500: 'Hyderabad', 560: 'Bengaluru', 600: 'Chennai', 641: 'Coimbatore', 800: 'Patna',
};
// Returns null when the city of a new pincode is not known.
function cityOf(pincode, old) {
  return CITIES[pincode.slice(0, 3)] ?? (pincode.slice(0, 2) === old.pincode.slice(0, 2) ? old.city : null);
}

// Staff get these cases, but the customer is not waiting for a person.
const QUIET_REASONS = ['message_after_stop', 'opt_out_failed', 'no_reply'];

// Status: active, resolved, staff (a person must act, the agent is silent) or stopped (opted out, silent for good).
export function createAgent({ store, llm, settings, now = Date.now }) {
  const queues = new Map();

  // One message at a time for each parcel.
  function inOrder(key, task) {
    const turn = (queues.get(key) ?? Promise.resolve()).then(task);
    const settled = turn.catch(() => {}).then(() => {
      if (queues.get(key) === settled) queues.delete(key);
    });
    queues.set(key, settled);
    return turn;
  }

  const reasonOf = (ndr) => (ndr.reason_code in FIRST_QUESTION ? ndr.reason_code : 'CUSTOMER_NOT_REACHABLE');

  function firstState(ndr, language) {
    const asking = FIRST_QUESTION[reasonOf(ndr)];
    const want = asking === 'address' ? { address: {} } : {};
    return { asking, want, confirming: null, repeats: 0, question: reply(language, `ask_${asking}`) };
  }

  // Returns null when the TMS does not know the parcel.
  async function start(awb, tms) {
    const ndr = await tms.getNdr(awb);
    if (!ndr) return null;
    return inOrder(ndr.ndr_id, async () => {
      const shipment = await tms.getShipment(awb);
      const language = LANGUAGES.includes(ndr.customer?.preferred_language) ? ndr.customer.preferred_language : 'en';
      const chat = { ndr, status: 'active', language, state: firstState(ndr, language) };
      chat.id = store.addConversation(chat);

      const turn = createTurn(chat, tms);
      let messages;
      if (shipment.opted_out || wrote(ndr, 'opt-out')) {
        chat.status = 'stopped';
        messages = [];
      } else if (ndr.attempt_no > settings.maxAgentAttempt) {
        messages = turn.toStaff('attempt_limit');
      } else if (shipment.status === 'RTO_CONFIRMED' || wrote(ndr, 'rto')) {
        messages = turn.toStaff('already_returned');
      } else {
        messages = [reply(chat.language, reasonOf(ndr), { brand: ndr.brand })];
      }
      return { conversationId: chat.id, messages: finish(chat, messages) };
    });
  }

  function receive(id, text, tms) {
    const { ndr_id: ndrId } = store.getConversation(id);
    return inOrder(ndrId, async () => {
      const chat = store.getConversation(id);
      store.addEvent(id, 'customer', { text });
      return finish(chat, await createTurn(chat, tms).handle(text));
    });
  }

  // What the customer can see. Returns null for an unknown chat.
  function history(id) {
    const chat = store.getConversation(id);
    if (!chat) return null;
    const notice = (name, values) => ({ from: 'notice', text: reply(chat.language, name, values) });
    const messages = store.events(id).flatMap(({ type, at, data }) => {
      if (type === 'customer' || type === 'agent') return { from: type, text: data.text, at };
      if (type === 'staff') return { from: type, by: data.by, text: data.text, at };
      if (type === 'needs_staff' && !QUIET_REASONS.includes(data.reason)) return { ...notice('connecting'), at };
      if (type === 'take_over') return { ...notice('joined', { name: data.by }), at };
      if (type === 'hand_back') return { ...notice('assistant_back'), at };
      return [];
    });
    return { brand: chat.ndr.brand, messages };
  }

  // A person takes over, writes, hands back or closes. Resolves to false when the chat does not allow it.
  function staffAct(id, { action, by, text }) {
    return inOrder(store.getConversation(id).ndr_id, () => {
      const chat = store.getConversation(id);
      const optedOut = chat.status === 'stopped' || wrote(chat.ndr, 'opt-out');
      if (optedOut && action !== 'close') return false; // nobody may message this customer again
      if ((action === 'message' || action === 'hand_back') && chat.status !== 'staff') return false;

      if (action === 'message') {
        store.addEvent(id, 'staff', { by, text });
        return true;
      }
      store.addEvent(id, action, { by });
      let messages = [];
      if (action === 'take_over') {
        chat.status = 'staff';
        chat.state.confirming = null;
      } else if (action === 'hand_back') {
        chat.status = 'active';
        chat.state = { ...firstState(chat.ndr, chat.language), reminded: chat.state.reminded, offeredHelp: chat.state.offeredHelp };
        messages = [chat.state.question];
      } else {
        chat.status = optedOut ? 'stopped' : 'resolved';
        Object.assign(chat.state, { asking: null, want: {}, confirming: null, repeats: 0 });
      }
      finish(chat, messages);
      return true;
    });
  }

  // True when a silent chat must get its one reminder, or go to staff after it.
  function isDue(id) {
    const { status, ndr, state } = store.getConversation(id);
    const lastAt = store.events(id).findLast((e) => e.type === 'customer' || e.type === 'agent')?.at;
    if (status !== 'active' || lastAt === undefined) return false;
    const silent = now() - lastAt;
    if (state.reminded) return silent >= settings.staffAfterMinutes * 60_000;
    const remindAt = Date.parse(ndr.attempted_at) + (settings.returnAfterHours - 24) * 3_600_000;
    return silent >= settings.reminderMinutes * 60_000 && !(now() < remindAt); // an unknown failure time counts as old
  }

  // Sends the one reminder to each silent chat, a day before the parcel can go back. Then staff get the case.
  // With `tms`, it first checks that the parcel is still a failed delivery. Resolves to the number of chats that changed.
  async function remind(tms) {
    let changed = 0;
    let failure;
    const shortest = Math.min(settings.reminderMinutes, settings.staffAfterMinutes) * 60_000;
    // One at a time, so that the checks do not hold up the TMS calls of customers who write.
    for (const id of store.silentChats(now() - shortest).filter(isDue)) {
      try {
        if (await inOrder(store.getConversation(id).ndr_id, () => remindOne(id, tms))) changed++;
      } catch (error) {
        failure = error; // the next check tries again
      }
    }
    if (failure) throw failure;
    return changed;
  }

  async function remindOne(id, tms) {
    // A message from the customer may have been in the queue before us.
    if (!isDue(id)) return false;
    const chat = store.getConversation(id);
    const shipment = await tms?.getShipment(chat.awb).catch((error) => {
      if (error.status === 404) return null; // a parcel of a test key, which we cannot check
      throw error;
    });
    if (shipment?.opted_out || wrote(chat.ndr, 'opt-out')) {
      chat.status = 'stopped'; // the customer said STOP in another chat about this parcel
      finish(chat, []);
    } else if (shipment && shipment.status !== 'NDR') {
      chat.status = 'resolved';
      store.addEvent(id, 'not_needed', { status: shipment.status });
      finish(chat, []);
    } else if (chat.state.reminded) {
      chat.status = 'staff';
      store.addEvent(id, 'needs_staff', { reason: 'no_reply' });
      finish(chat, []);
    } else {
      chat.state.reminded = true;
      const text = reply(chat.language, 'reminder', { brand: chat.ndr.brand });
      finish(chat, [[text, chat.state.question].filter(Boolean).join(' ')]);
    }
    return true;
  }

  function finish(chat, messages) {
    store.saveConversation(chat);
    for (const text of messages) store.addEvent(chat.id, 'agent', { text });
    return messages;
  }

  // A rejected write changed nothing. An unknown one may have.
  function wrote(ndr, action) {
    return store.writes(ndr.ndr_id).some((w) => w.action === action && w.status !== 'rejected');
  }

  function createTurn(chat, tms) {
    const { ndr, state } = chat;
    const say = (name, values) => reply(chat.language, name, values);
    const wantBefore = JSON.stringify(state.want);
    let saving = false;

    function toStaff(reason, text = 'staff') {
      chat.status = 'staff';
      state.confirming = null;
      store.addEvent(chat.id, 'needs_staff', { reason });
      return [say(text)];
    }

    // The same question, with nothing new from the customer, is asked three times at most.
    function ask(question, notes = [], values = {}) {
      const repeated = state.asking === question && JSON.stringify(state.want) === wantBefore;
      state.repeats = repeated ? state.repeats + 1 : 0;
      if (state.repeats > MAX_REPEATS) return toStaff('no_clear_answer');
      state.asking = question;
      if (question !== 'confirm') state.confirming = null;
      chat.status = 'active';
      state.question = question === 'confirm' ? `${summary()} ${say('is_correct')}` : say(`ask_${question}`, values);
      return [[...notes, state.question].join(' ')];
    }

    function summary() {
      return state.confirming.map(([action, body]) => {
        if (action === 'address') {
          const address = [body.line1, body.landmark, `${body.city} ${body.pincode}`].filter(Boolean).join(', ');
          return say('sum_address', { address });
        }
        return say({ reattempt: 'sum_when', 'payment-mode': 'sum_prepaid', rto: 'sum_rto' }[action], body);
      }).join(' ');
    }

    async function stop() {
      // Silence comes first: it must hold even if the TMS call fails or the server stops.
      chat.status = 'stopped';
      state.confirming = null;
      store.saveConversation(chat);
      try {
        await saveToTms({ store, tms, ndr, action: 'opt-out', body: {} });
        store.addEvent(chat.id, 'write', { action: 'opt-out' });
      } catch (error) {
        store.addEvent(chat.id, 'needs_staff', { reason: 'opt_out_failed', code: error.code ?? null });
      }
      return [say('stopped')];
    }

    // Returns { intent, day, slot, address }. Only masked everyday text reaches the AI.
    async function understand(text) {
      const answer = plainAnswer(text);
      if (answer) return { intent: answer };

      if (state.asking === 'landmark' && isCommonOnly(text) && /landmark|लैंडमार्क|லேண்ட்மார்க்/iu.test(text) && NEGATIVE.test(text)) return { intent: 'deny' };

      const aboutAddress = ADDRESS_QUESTIONS.includes(state.asking);
      if (state.asking === 'landmark' && isCommonOnly(text) && hasPlaceWord(text) && !NEGATIVE.test(text)) {
        return { intent: 'address', address: { landmark: parseAddress(text).landmark ?? text.trim() } };
      }
      if ((aboutAddress || isAddressLike(text)) && !isCommonOnly(text)) return readAddress(text, aboutAddress);

      const simple = readSimpleWhen(text);
      if (simple) return { intent: 'reschedule', ...simple };

      const masked = mask(text);
      const result = await llm.classify({
        today: `${weekday(today(now()))} ${today(now())}`,
        question: state.asking,
        confirming: state.confirming?.map(([action]) => action) ?? null,
        message: masked,
      });
      store.addEvent(chat.id, 'ai', result);
      if (!detectLanguage(text)) chat.language = result.language;
      if (result.intent === 'unclear' && (result.day || result.slot)) return { ...result, intent: 'reschedule' };
      // A yes with hidden words can hold a condition that the AI did not see.
      if (result.intent === 'confirm' && /\[[A-Z]+\]/.test(masked)) return { intent: 'ask_again' };
      return result;
    }

    function readAddress(text, aboutAddress) {
      const found = parseAddress(text);
      const when = readWhen(text);
      const address = {};
      if (found.pincode) address.pincode = found.pincode;
      if (found.badPincode) address.badPincode = found.badPincode;
      if (found.landmark) address.landmark = found.landmark;
      if (state.asking === 'landmark' && !Object.keys(address).length) address.landmark = found.line1 ?? text.trim();
      else if (found.line1 && (/\d/.test(found.line1) || hasPlaceWord(found.line1))) address.line1 = found.line1;
      const isAddress = aboutAddress || address.pincode || address.badPincode || address.line1;
      if (isAddress && Object.keys(address).length) return { intent: 'address', address, ...when };
      return when.day ? { intent: 'reschedule', ...when } : { intent: 'ask_again' };
    }

    async function handle(text) {
      if (chat.status === 'stopped') {
        store.addEvent(chat.id, 'needs_staff', { reason: 'message_after_stop' });
        return [];
      }
      // An address in English letters does not mean that the customer changed to English.
      const language = detectLanguage(text);
      if (language && !(language === 'en' && isAddressLike(text))) chat.language = language;
      if (isStop(text)) return stop();
      if (chat.status === 'staff') {
        // A late reply comes back to the agent, unless a person took the case.
        const last = store.events(chat.id).findLast((e) => ['needs_staff', 'take_over', 'staff'].includes(e.type));
        if (last?.data.reason !== 'no_reply') return [];
        chat.status = 'active';
        store.saveConversation(chat); // now, so that a crash cannot leave the case with nobody
        store.addEvent(chat.id, 'customer_back');
      }

      let message;
      try {
        message = await understand(text);
      } catch (error) {
        store.addEvent(chat.id, 'error', { source: 'ai', message: error.message });
        // The customer still confirms, so a simple reading by code is safe here.
        const when = readWhen(text);
        message = when.day || when.slot ? { intent: 'reschedule', ...when } : { intent: 'unclear' };
      }
      try {
        return await act(message);
      } catch (error) {
        if (error.name !== 'TmsError') throw error;
        store.addEvent(chat.id, 'error', { source: 'tms', status: error.status, code: error.code });
        if (error.code === 'OPTED_OUT') {
          chat.status = 'stopped';
          return [];
        }
        // The note tells staff that the TMS may hold the change already.
        return saving ? toStaff(error.retryable ? 'write_unknown' : 'write_refused', 'staff_write') : toStaff('tms_failed');
      }
    }

    async function act({ intent, day, slot, address }) {
      const { want } = state;
      const changes = ['reschedule', 'change_address', 'address', 'pay_online', 'refuse', 'want_order'];
      if (changes.includes(intent) && wrote(ndr, 'rto')) return toStaff('change_after_return');

      switch (intent) {
        case 'stop':
          return stop();
        case 'confirm':
          return confirm();
        case 'deny':
          return deny();
        case 'reschedule':
        case 'want_order':
          delete want.rto;
          if (!day && !slot && want.address) break;
          delete want.prepaid;
          setWhen(day, slot);
          break;
        case 'change_address':
        case 'address':
          delete want.rto;
          want.address = { ...want.address, ...address };
          if (address?.pincode) delete want.address.badPincode;
          else if (address?.badPincode) delete want.address.pincode;
          if (day) setWhen(day, slot);
          break;
        case 'pay_online':
          delete want.rto;
          if (ndr.payment_mode !== 'COD' || wrote(ndr, 'payment-mode')) {
            want.when ??= {};
            return advance([say('already_prepaid')]);
          }
          want.prepaid = true;
          if (day || slot) setWhen(day, slot);
          else if (!want.when?.date || !want.when.slot) delete want.when;
          break;
        case 'refuse':
          state.want = { rto: true };
          break;
        case 'privacy':
          return state.asking ? repeat([say('privacy')]) : [say('privacy')];
        case 'thanks':
          return state.asking ? repeat() : [say('thanks')];
        case 'ask_again':
          return repeat();
        case 'discount':
          return state.asking ? repeat([say('no_discount')]) : [say('no_discount')];
        case 'off_topic':
          return state.asking ? repeat([say('only_delivery')]) : [say('only_delivery')];
        case 'unclear':
          return state.asking ? repeat([say('not_understood')]) : toStaff('unclear');
        case 'human':
          // Offer help once. A second request always reaches a person.
          if (!state.asking || state.offeredHelp) return toStaff('human');
          state.offeredHelp = true;
          if (!day && !slot) return repeat([say('offer_help')]);
          delete want.rto;
          setWhen(day, slot);
          return advance([say('offer_help')]);
        case 'abuse':
          return toStaff('abuse', 'sorry_staff');
        default:
          return toStaff(intent);
      }
      return advance();
    }

    function setWhen(day, slot) {
      const when = (state.want.when ??= {});
      const date = day ? resolveDay(day, now()) : null;
      if (date) when.date = date;
      if (slot) when.slot = slot;
    }

    function repeat(notes) {
      if (state.asking === 'slot') return advance(notes);
      return ask(state.asking ?? 'when', notes);
    }

    function deny() {
      const { want } = state;
      if (state.confirming) {
        state.confirming = null;
        if (want.address) {
          state.want = { address: {}, ...(want.when && { when: want.when }) };
          return ask('address');
        }
        state.want = { when: {} };
        return ask('when');
      }
      if (state.asking === 'want') {
        state.want = { rto: true };
        return advance();
      }
      if (state.asking === 'landmark') {
        want.address.noLandmark = true;
        return advance();
      }
      if (state.asking === 'pay') {
        want.when = {};
        return advance();
      }
      return state.asking ? repeat() : [say('thanks')];
    }

    // Asks for the next missing detail, or asks the customer to confirm.
    async function advance(notes = []) {
      const { want } = state;
      const writes = [];

      if (want.address) {
        const a = want.address;
        if (a.badPincode) {
          notes.push(say('bad_pincode', { pincode: a.badPincode }));
          delete a.badPincode;
        }
        if (a.pincode) {
          const { valid, serviceable } = await tms.getPincode(a.pincode);
          if (!valid || !serviceable) {
            notes.push(say(valid ? 'not_served' : 'bad_pincode', { pincode: a.pincode }));
            delete a.pincode;
          }
        }
        if (!isUsableLine(a.line1)) return ask('address', notes);
        if (!a.pincode) return ask('pincode', notes);
        const moved = a.pincode.slice(0, 3) !== ndr.address.pincode.slice(0, 3);
        const city = moved ? cityOf(a.pincode, ndr.address) : ndr.address.city;
        if (moved && (settings.cityChangeToStaff || !city)) return toStaff('city_change');
        if (!a.landmark && !a.noLandmark) return ask('landmark', notes);
        writes.push(['address', { line1: a.line1, landmark: a.landmark ?? '', city, pincode: a.pincode }]);
      }

      if (want.when) {
        const { when } = want;
        if (!when.date) return ask(when.slot ? 'day' : 'when', notes);
        const problem = dateProblem(when.date, when.slot, now(), settings.slotEnds);
        if (problem) {
          when.date = nearestDate(when.date, when.slot, now(), settings.slotEnds);
          notes.push(say(problem, { date: when.date }));
        }
        if (!when.slot) return ask('slot', notes, { date: when.date, slots: openSlots(when.date, now(), settings.slotEnds) });

        const booked = store.writes(ndr.ndr_id).filter((w) => w.action === 'reattempt' && w.status !== 'rejected');
        const last = booked.at(-1);
        if (last?.status === 'done' && last.body.date === when.date && last.body.slot === when.slot && !writes.length) {
          return settle([say('already_booked', when)]);
        }
        if (booked.length >= settings.maxBookings) return toStaff('booking_limit');
        writes.push(['reattempt', { date: when.date, slot: when.slot }]);
      }

      if (want.prepaid) writes.push(['payment-mode', { mode: 'prepaid' }]);
      if (want.rto) writes.push(['rto', { reason: 'Customer refused or did not order' }]);
      if (!writes.length) return ask('when', notes);

      state.confirming = writes;
      return ask('confirm', notes);
    }

    function settle(messages) {
      chat.status = 'resolved';
      Object.assign(state, { asking: null, want: {}, confirming: null, repeats: 0 });
      return messages;
    }

    async function confirm() {
      if (!state.confirming) {
        if (state.asking === 'pay') return act({ intent: 'pay_online' });
        if (state.asking === 'want') return act({ intent: 'want_order' });
        return state.asking ? repeat() : [say('thanks')];
      }
      const writes = state.confirming;
      const slot = writes.find(([action]) => action === 'reattempt')?.[1];
      // Time has passed since we asked, so check the slot again.
      if (slot && dateProblem(slot.date, slot.slot, now(), settings.slotEnds)) return advance();

      saving = true;
      for (const [action, body] of writes) {
        await saveToTms({ store, tms, ndr, action, body });
        store.addEvent(chat.id, 'write', { action, body });
      }
      saving = false;
      const done = { address: 'done_address', reattempt: 'done_when', 'payment-mode': 'done_prepaid', rto: 'done_rto' };
      const messages = settle([writes.map(([action, body]) => say(done[action], body)).join(' ')]);
      // A new address needs a new delivery, so ask for the day if none is booked.
      return writes.some(([action]) => action === 'address') && !wrote(ndr, 'reattempt') ? ask('when', messages) : messages;
    }

    return { handle, toStaff };
  }

  return { start, receive, remind, history, staffAct };
}
