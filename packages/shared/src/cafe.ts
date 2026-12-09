import type { MenuSection, OrderStatus } from './types.ts';

/** The menu's sections, in the order the apps show them. */
export const MENU_SECTIONS: readonly MenuSection[] = ['coffee', 'tea', 'pastry', 'lunch'];

/** How far a café can deliver, in metres: the seller types any whole number in this range. */
export const RADIUS_MIN_M = 50;
export const RADIUS_MAX_M = 5000;

/** "18:00": an opening or closing time, 24-hour, as the seller sets it. */
export function isClockTime(text: string) {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(text);
}

/** The last moment at or before `now` when the clock showed `time` ("08:00"): today or yesterday. */
function lastTime(time: string, now: Date) {
  const [hours, minutes] = time.split(':').map(Number);
  const at = new Date(now);
  at.setHours(hours, minutes, 0, 0);
  if (at.getTime() > now.getTime()) at.setDate(at.getDate() - 1);
  return at;
}

/**
 * The opening hours' change due between two checks: 'open' when `opensAt` came after `since`
 * (and up to `now`), 'close' when `closesAt` did, the later of the two if both did, else null.
 * Only the moment counts: a seller who closes by hand at 14:00 stays closed until the next
 * opening time, and one who opens late stays open until the next closing time.
 */
export function openingChange(
  hours: { opensAt: string; closesAt: string },
  since: Date,
  now: Date,
): 'open' | 'close' | null {
  const opened = lastTime(hours.opensAt, now).getTime();
  const closed = lastTime(hours.closesAt, now).getTime();
  const after = since.getTime();
  if (opened <= after && closed <= after) return null;
  return opened > closed ? 'open' : 'close';
}

/**
 * When the customer can call the café: once it has accepted the order, until it's delivered.
 * Before that the café hasn't promised anything yet.
 */
export function customerCanCall(status: OrderStatus) {
  return status === 'preparing' || status === 'on-the-way';
}
