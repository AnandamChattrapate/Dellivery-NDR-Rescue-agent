import { createHash, timingSafeEqual } from 'node:crypto';

const ACTIONS = ['take_over', 'message', 'hand_back', 'close'];
const digest = (text) => createHash('sha256').update(text).digest();

// Returns the staff name from the browser's sign-in, or null. All staff share one password.
export function staffName(header, password) {
  const [, encoded] = /^Basic (.+)$/i.exec(header ?? '') ?? [];
  if (!encoded || !password) return null;
  const [, name, given] = /^([^:]*):(.*)$/s.exec(Buffer.from(encoded, 'base64').toString('utf8')) ?? [];
  if (given === undefined || !timingSafeEqual(digest(given), digest(password))) return null;
  return name.trim().slice(0, 40) || 'staff';
}

export function createConsole({ store, agent, usdToInr }) {
  return {
    list: (filters) => ({ chats: store.listChats(filters), metrics: metrics() }),

    // The chat, and every event of the parcel, also from its other chats.
    show(id) {
      const chat = store.getConversation(id);
      if (!chat) return null;
      const { ndr, status, language, awb } = chat;
      return {
        id, awb, status, language, brand: ndr.brand, reason: ndr.reason_code, attempt: ndr.attempt_no, paymentMode: ndr.payment_mode,
        customer: ndr.customer ?? {}, address: ndr.address ?? {}, timeline: store.parcelEvents(chat.ndr_id),
      };
    },

    isAction: (action) => ACTIONS.includes(action),
    act: (id, change) => agent.staffAct(id, change),
  };

  function metrics() {
    const m = store.metrics();
    const minutes = m.resolvedMs.map((ms) => ms / 60_000).sort((a, b) => a - b);
    const mid = Math.floor(minutes.length / 2);
    const median = !minutes.length ? null : minutes.length % 2 ? minutes[mid] : (minutes[mid - 1] + minutes[mid]) / 2;
    return {
      contacted: m.contacted, replied: m.replied, resolved: m.resolved, rescued: m.rescued, returned: m.returned, stopped: m.stopped,
      waiting: m.waiting, noReply: m.noReply,
      rescuedPercent: m.contacted ? Math.round((100 * m.rescued) / m.contacted) : null,
      medianMinutes: median,
      costPerRescueInr: m.rescued ? (m.costUsd * usdToInr) / m.rescued : null,
    };
  }
}
