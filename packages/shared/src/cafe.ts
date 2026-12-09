import type { MenuSection, OrderStatus } from './types.ts';

/** The menu's sections, in the order the apps show them. */
export const MENU_SECTIONS: readonly MenuSection[] = ['coffee', 'tea', 'pastry', 'lunch'];

/** How far a café can deliver: the choices on the Stand tab, in metres. */
export const RADIUS_CHOICES_M = [50, 100, 200, 500, 1000, 2000] as const;

/** "18:00": a closing time, 24-hour, as the seller sets it. */
export function isClockTime(text: string) {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(text);
}

/**
 * True once the clock has reached `closesAt` ("18:00") today. A café closes then until its
 * seller opens it again, so a time that has passed means "closed", not "closes tomorrow".
 */
export function isPastClosing(closesAt: string, now: Date) {
  const [hours, minutes] = closesAt.split(':').map(Number);
  return now.getHours() * 60 + now.getMinutes() >= hours * 60 + minutes;
}

/**
 * When the customer can call the café: once it has accepted the order, until it's delivered.
 * Before that the café hasn't promised anything yet.
 */
export function customerCanCall(status: OrderStatus) {
  return status === 'preparing' || status === 'on-the-way';
}
