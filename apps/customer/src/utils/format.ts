// Money and distances are written the same way in both apps and on the server.
export { formatDistance, formatPrice } from '@shoot/shared';

/** A time of day as "9:51", like the clock on the phone. Used for "Ready in ~10 min (9:51)". */
export function formatClockTime(date: Date) {
  return `${date.getHours()}:${String(date.getMinutes()).padStart(2, '0')}`;
}

/** 1 → "1 item", 3 → "3 items". */
export function formatItemCount(count: number) {
  return count === 1 ? '1 item' : `${count} items`;
}
