import { FAKE_PAYMENTS_CAFE_ID } from '../db/seed.ts';
import type { Deps } from '../deps.ts';
import { fakeAccountFor } from '../payments/fake.ts';
import type { CafeRow } from '../views.ts';

/**
 * The Stripe account an order from this café is paid on: the café's own, once Stripe lets it
 * take payments. Null when it can't yet: then the café takes no orders, because the money
 * would otherwise go to Shoot's account instead of the café's.
 *
 * With fake payments (no Stripe key) every café can, on a pretend account: development and
 * the tests work without setting up Stripe, the service fee included. In development with
 * Stripe, one test café keeps a pretend account (FAKE_PAYMENTS_CAFE_ID), to test both side by
 * side; main.ts sends its payments to the fake.
 */
export function paymentAccountFor(deps: Deps, cafe: CafeRow): string | null {
  const { stripeSecretKey, production } = deps.config;
  if (!stripeSecretKey) return cafe.stripe_account ?? fakeAccountFor(cafe.id);
  if (!production && cafe.id === FAKE_PAYMENTS_CAFE_ID) return fakeAccountFor(cafe.id);
  return cafe.stripe_account && cafe.payments_ready === 1 ? cafe.stripe_account : null;
}

/** Whether the café can be paid, so take orders (paymentAccountFor gives an account). */
export function takesPayments(deps: Deps, cafe: CafeRow): boolean {
  return paymentAccountFor(deps, cafe) !== null;
}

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
