import { isPastClosing } from '@shoot/shared';

import type { Deps } from '../deps.ts';

/**
 * Closes every open café whose closing time ("18:00", in the server's time zone) has come.
 * It stays closed until its seller opens it again on the Stand tab. Runs with the order timer.
 */
export function closeAtClosingTime(deps: Deps) {
  const now = new Date(deps.now());
  const open = deps.db.prepare('SELECT id, open_until FROM cafes WHERE is_open = 1').all() as {
    id: string;
    open_until: string;
  }[];
  const close = deps.db.prepare('UPDATE cafes SET is_open = 0 WHERE id = ?');
  for (const cafe of open) {
    if (isPastClosing(cafe.open_until, now)) close.run(cafe.id);
  }
}
