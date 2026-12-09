import { isFakeAccount } from './fake.ts';
import type { Payments } from './types.ts';

/**
 * Stripe, except for payments on a pretend account (acct_fake_…): those go to the fake. In
 * development that lets a test café take fake payments while the others use Stripe
 * (FAKE_PAYMENTS_CAFE_ID in db/seed.ts). New café accounts are always Stripe's.
 */
export function withFakeCafes(stripe: Payments, fake: Payments): Payments {
  const on = (accountId: string | null) => (isFakeAccount(accountId) ? fake : stripe);
  return {
    reserve: (amountCents, methodId, onAccount) =>
      on(onAccount.accountId).reserve(amountCents, methodId, onAccount),
    isReserved: (paymentId, accountId) => on(accountId).isReserved(paymentId, accountId),
    capture: (paymentId, accountId) => on(accountId).capture(paymentId, accountId),
    release: (paymentId, accountId) => on(accountId).release(paymentId, accountId),
    createAccount: (cafe) => stripe.createAccount(cafe),
    onboardingLink: (accountId, urls) => on(accountId).onboardingLink(accountId, urls),
    canTakePayments: (accountId) => on(accountId).canTakePayments(accountId),
  };
}
