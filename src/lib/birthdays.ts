export interface Birthday {
  birth_month: number;
  birth_day: number;
  leap_day_on: 'feb28' | 'mar1';
}

export const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const DAY = 86_400_000;

/** Calendar days as UTC midnights, so daylight saving never shifts a count. */
const utc = (year: number, month: number, day: number) => Date.UTC(year, month - 1, day);
const calendarDay = (date: Date) => utc(date.getFullYear(), date.getMonth() + 1, date.getDate());
const isLeap = (year: number) => new Date(utc(year, 2, 29)).getUTCMonth() === 1;

export function daysInMonth(month: number) {
  return month === 2 ? 29 : [4, 6, 9, 11].includes(month) ? 30 : 31;
}

function celebratedIn(year: number, b: Birthday) {
  if (b.birth_month === 2 && b.birth_day === 29 && !isLeap(year)) {
    return b.leap_day_on === 'mar1' ? utc(year, 3, 1) : utc(year, 2, 28);
  }
  return utc(year, b.birth_month, b.birth_day);
}

/** Days until the next celebration; 0 means today. */
export function daysUntil(b: Birthday, today = new Date()) {
  const now = calendarDay(today);
  const thisYear = celebratedIn(today.getFullYear(), b);
  const next = thisYear >= now ? thisYear : celebratedIn(today.getFullYear() + 1, b);
  return Math.round((next - now) / DAY);
}

/** Days since the last celebration; 0 means today. */
export function daysSince(b: Birthday, today = new Date()) {
  const now = calendarDay(today);
  const thisYear = celebratedIn(today.getFullYear(), b);
  const last = thisYear <= now ? thisYear : celebratedIn(today.getFullYear() - 1, b);
  return Math.round((now - last) / DAY);
}

export function nextDate(b: Birthday, today = new Date()) {
  return new Date(calendarDay(today) + daysUntil(b, today) * DAY);
}

export function nextDateLabel(b: Birthday, today = new Date()) {
  return nextDate(b, today).toLocaleDateString('en', {
    weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC',
  });
}

export const birthdayLabel = (b: Birthday) => `${MONTHS[b.birth_month - 1]} ${b.birth_day}`;

export function countdownLabel(days: number) {
  if (days === 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  return `In ${days} days`;
}
