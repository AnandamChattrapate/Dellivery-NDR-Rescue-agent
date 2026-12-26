const hours = (value, fallback) => (value ? value.split(',').map(Number) : fallback);

export function loadSettings(env = process.env) {
  const [morning, afternoon, evening] = hours(env.SLOT_END_HOURS, [12, 16, 20]);
  return {
    slotEnds: { morning, afternoon, evening }, // IST hours
    reminderMinutes: Number(env.REMINDER_MINUTES || 30), // the shortest silence before the one reminder
    // The client gave no deadline: 72 hours after the failure is our assumption. The reminder goes out a day before it.
    returnAfterHours: Number(env.RETURN_AFTER_HOURS || 72),
    staffAfterMinutes: Number(env.STAFF_AFTER_MINUTES || 240), // silence after the reminder, then staff get the case
    maxAgentAttempt: Number(env.MAX_AGENT_ATTEMPT || 2), // staff take over after a later attempt fails
    maxBookings: Number(env.MAX_BOOKINGS || 4), // the first booking and three changes; the TMS sets no limit
    usdToInr: Number(env.USD_TO_INR || 90), // only for the cost on the console
    cityChangeToStaff: env.CITY_CHANGE_TO_STAFF !== '0',
  };
}
