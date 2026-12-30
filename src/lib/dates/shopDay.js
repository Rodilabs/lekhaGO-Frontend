/**
 * Days as the shop counts them: in Nepal time, whatever the device's clock
 * zone is. The server files the Day Book by Nepal days too, so "today" on a
 * laptop set to another zone still opens the same book.
 */
export const SHOP_TIME_ZONE = 'Asia/Kathmandu';

const pad = (value) => String(value).padStart(2, '0');

/** YYYY-MM-DD of `now` in Nepal time. */
export function shopTodayISO(now = new Date()) {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: SHOP_TIME_ZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(now);
    const get = (type) => parts.find((part) => part.type === type)?.value;
    const year = get('year');
    const month = get('month');
    const day = get('day');
    if (year && month && day) return `${year}-${month}-${day}`;
  } catch {
    // Very old browsers without time zone data: fall through to the offset.
  }
  // Nepal is UTC+05:45 all year (no daylight saving).
  const shifted = new Date(now.getTime() + (5 * 60 + 45) * 60 * 1000);
  return `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())}`;
}

/** First day of the month that `iso` falls in. */
export function startOfMonthISO(iso) {
  return `${String(iso).slice(0, 7)}-01`;
}
