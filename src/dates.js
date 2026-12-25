const DAY_MS = 86_400_000;
const IST_MS = 5.5 * 3_600_000;
const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const WINDOW_DAYS = 3;
export const SLOTS = ['morning', 'afternoon', 'evening'];

const toDate = (ms) => new Date(ms).toISOString().slice(0, 10);
export const today = (now) => toDate(now + IST_MS);
export const addDays = (date, days) => toDate(Date.parse(date) + days * DAY_MS);
export const weekday = (date) => WEEKDAYS[new Date(date).getUTCDay()];
const daysBetween = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);

const RELATIVE = { today: 0, tomorrow: 1, day_after_tomorrow: 2 };

// Turns the LLM's label into a date. The LLM never does date arithmetic. Returns null for an unknown label.
export function resolveDay(label, now) {
  const start = today(now);
  if (label in RELATIVE) return addDays(start, RELATIVE[label]);
  if (WEEKDAYS.includes(label)) {
    return addDays(start, (WEEKDAYS.indexOf(label) - WEEKDAYS.indexOf(weekday(start)) + 7) % 7);
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(label) && !Number.isNaN(Date.parse(label)) && addDays(label, 0) === label) return label;
  const later = /^\+(\d{1,3})$/.exec(label);
  return later ? addDays(start, Number(later[1])) : null;
}

export function openSlots(date, now, slotEnds) {
  if (date !== today(now)) return SLOTS;
  const hour = ((now + IST_MS) % DAY_MS) / 3_600_000;
  return SLOTS.filter((slot) => hour < slotEnds[slot]);
}

// Returns null when the date (and the slot, if given) can be booked, or the reason why not.
export function dateProblem(date, slot, now, slotEnds) {
  const offset = daysBetween(today(now), date);
  if (offset < 0) return 'past';
  if (weekday(date) === 'sunday') return 'sunday';
  if (offset > WINDOW_DAYS) return 'too_far';
  const open = openSlots(date, now, slotEnds);
  return (slot ? open.includes(slot) : open.length > 0) ? null : 'slot_ended';
}

// The bookable date closest to the one the customer asked for; the later one if two are equally close.
export function nearestDate(date, slot, now, slotEnds) {
  return Array.from({ length: WINDOW_DAYS + 1 }, (_, i) => addDays(today(now), i))
    .filter((d) => !dateProblem(d, slot, now, slotEnds))
    .sort((a, b) => Math.abs(daysBetween(date, a)) - Math.abs(daysBetween(date, b)) || (a < b ? 1 : -1))[0];
}
