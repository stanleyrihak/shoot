import type { DatabaseSync } from 'node:sqlite';

import type { CafeRow } from '../views.ts';

// What a café that signed up needs before customers see it. Until then it's a draft: the
// seller fills in the Stand and Menu tabs, then goes live (POST /seller/cafe/publish).

/** Each step, and how the seller app can name it: "Add a phone number". */
export const GO_LIVE_STEPS = {
  phone: 'a phone number',
  location: 'a selling point (Sell from here)',
  image: 'a café photo',
  cover: 'a cover photo',
  openingHours: 'opening hours',
  menu: 'a menu item',
  payments: 'payment details (Set up payments)',
} as const;

export type GoLiveStep = keyof typeof GO_LIVE_STEPS;

/** The steps this café hasn't done yet, in the order of GO_LIVE_STEPS; empty when ready. */
export function missingToGoLive(db: DatabaseSync, cafe: CafeRow): GoLiveStep[] {
  const hasMenu = db.prepare('SELECT 1 FROM menu_items WHERE cafe_id = ? LIMIT 1').get(cafe.id);
  const done: Record<GoLiveStep, boolean> = {
    phone: cafe.phone !== '',
    location: cafe.latitude !== null && cafe.longitude !== null,
    image: cafe.image !== '',
    cover: cafe.cover_image !== '',
    openingHours: cafe.opening_hours !== null,
    menu: hasMenu !== undefined,
    // As Stripe last said (domain/cafe-payments.ts); publishing asks Stripe again first.
    payments: cafe.payments_ready === 1,
  };
  return (Object.keys(GO_LIVE_STEPS) as GoLiveStep[]).filter((step) => !done[step]);
}

/** ["phone", "menu"] becomes "a phone number and a menu item". */
export function describeSteps(steps: GoLiveStep[]): string {
  const names = steps.map((step) => GO_LIVE_STEPS[step]);
  return names.length > 1
    ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
    : (names[0] ?? '');
}
