const hours = (value, fallback) => (value ? value.split(',').map(Number) : fallback);

export function loadSettings(env = process.env) {
  const [morning, afternoon, evening] = hours(env.SLOT_END_HOURS, [12, 16, 20]);
  return {
    slotEnds: { morning, afternoon, evening }, // IST hours
    // Two messages in 48 hours, so staff still have a day before the 3-day limit that we assume.
    reminderMinutes: Number(env.REMINDER_MINUTES || 1440), // silence before the one reminder
    staffAfterMinutes: Number(env.STAFF_AFTER_MINUTES || 1440), // silence after the reminder, then staff get the case
    maxAgentAttempt: Number(env.MAX_AGENT_ATTEMPT || 2), // staff take over after a later attempt fails
    maxBookings: Number(env.MAX_BOOKINGS || 4), // the first booking and three changes; the TMS sets no limit
    usdToInr: Number(env.USD_TO_INR || 90), // only for the cost on the console
    cityChangeToStaff: env.CITY_CHANGE_TO_STAFF !== '0',
  };
}
