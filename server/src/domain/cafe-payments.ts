import type { Deps } from '../deps.ts';
import type { CafeRow } from '../views.ts';

/**
 * Asks Stripe whether the café's own account can take card payments, and remembers the answer
 * in `payments_ready` (what /seller/me's checklist shows). False before the café has an
 * account. Stripe can change its mind, for example when it needs a new document, so this asks
 * again whenever it matters: when the seller looks, and before going live.
 */
export async function checkPaymentsReady(deps: Deps, cafe: CafeRow): Promise<boolean> {
  if (!cafe.stripe_account) return false;
  const ready = await deps.payments.canTakePayments(cafe.stripe_account);
  deps.db.prepare('UPDATE cafes SET payments_ready = ? WHERE id = ?').run(ready ? 1 : 0, cafe.id);
  return ready;
}
