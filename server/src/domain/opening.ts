import { openingChange } from '@shoot/shared';

import type { Deps } from '../deps.ts';

/**
 * Opens each café at its opening time and closes it at its closing time ("08:00", "18:00",
 * the server's time zone). Only the moment acts: a café the seller closed by hand stays
 * closed until its next opening time. Runs with the order timer.
 */
export function applyOpeningHours(deps: Deps) {
  const now = new Date(deps.now());
  const cafes = deps.db
    .prepare('SELECT id, opens_at, open_until, hours_checked_at FROM cafes')
    .all() as {
    id: string;
    opens_at: string;
    open_until: string;
    hours_checked_at: string | null;
  }[];
  const setOpen = deps.db.prepare(
    'UPDATE cafes SET is_open = ?, hours_checked_at = ? WHERE id = ?',
  );
  const checked = deps.db.prepare('UPDATE cafes SET hours_checked_at = ? WHERE id = ?');
  for (const cafe of cafes) {
    // First run on this café: nothing to catch up on, start counting from now.
    const since = cafe.hours_checked_at ? new Date(cafe.hours_checked_at) : now;
    const change = openingChange({ opensAt: cafe.opens_at, closesAt: cafe.open_until }, since, now);
    if (change) {
      setOpen.run(change === 'open' ? 1 : 0, now.toISOString(), cafe.id);
    } else {
      checked.run(now.toISOString(), cafe.id);
    }
  }
}
