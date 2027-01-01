// When a booked job starts. The app shows these slots: morning 8-12, afternoon 12-4, evening 4-8 (India time).
const SLOT_HOURS = { morning: [8, 12], afternoon: [12, 16], evening: [16, 20] };
const HOUR = 60 * 60 * 1000;
const IST_OFFSET = 5.5 * HOUR; // the server itself runs in UTC

/** Midnight in India of the day this moment falls on */
const indiaDayStart = (date) => {
    const shifted = new Date(date).getTime() + IST_OFFSET;
    return new Date(shifted - (shifted % (24 * HOUR)) - IST_OFFSET);
};

/** { start, end } of the slot on that day; null for 'urgent', which has no fixed time */
const slotTimes = (date, timeSlot) => {
    const hours = SLOT_HOURS[timeSlot];
    if (!hours || !date) return null;
    const day = indiaDayStart(date).getTime();
    return { start: new Date(day + hours[0] * HOUR), end: new Date(day + hours[1] * HOUR) };
};

/** '2 Jan, Morning', for notifications */
const jobTimeText = (date, timeSlot) => {
    const day = new Date(date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });
    return timeSlot === 'urgent' ? `${day}, Urgent / ASAP` : `${day}, ${timeSlot.charAt(0).toUpperCase()}${timeSlot.slice(1)}`;
};

module.exports = { SLOT_HOURS, HOUR, indiaDayStart, slotTimes, jobTimeText };
