import { slotName } from './helpers';

// When a booked job can start. The server uses the same hours (backend/src/helpers/jobTime.helper.js).
export const TIME_SLOTS = [
  { id: 'urgent',    icon: 'bolt',    label: 'Urgent / ASAP', sub: 'Within 1-2 hrs' },
  { id: 'morning',   icon: 'sunrise', label: 'Morning',       sub: '8 AM – 12 PM', startHour: 8,  endHour: 12 },
  { id: 'afternoon', icon: 'sun',     label: 'Afternoon',     sub: '12 PM – 4 PM', startHour: 12, endHour: 16 },
  { id: 'evening',   icon: 'moon',    label: 'Evening',       sub: '4 PM – 8 PM',  startHour: 16, endHour: 20 },
];

/** A slot that has already ended today can't be booked for today */
export const isSlotOver = (slot, date, now = new Date()) =>
  Boolean(slot.endHour) && date.toDateString() === now.toDateString() && now.getHours() >= slot.endHour;

export const nextDays = (count = 7) => Array.from({ length: count }, (_, i) => {
  const d = new Date();
  d.setDate(d.getDate() + i);
  return d;
});

/** '3 Jan, Morning' */
export const jobTimeText = (date, timeSlot) => {
  const day = date ? new Date(date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : 'Today';
  return `${day}, ${slotName(timeSlot)}`;
};

/** Booked for more than an hour from now: nobody is travelling yet. Urgent jobs have no fixed time. */
export const isForLater = (job, now = Date.now()) => {
  const slot = TIME_SLOTS.find((s) => s.id === job?.timeSlot);
  const day = job?.preferredDate || job?.createdAt;
  if (!slot?.startHour || !day) return false;
  return new Date(day).setHours(slot.startHour, 0, 0, 0) - now > 60 * 60 * 1000;
};
