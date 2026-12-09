/**
 * Money for an order, in two steps: reserve when the customer pays, then capture (take it)
 * when the café accepts, or release it when the order ends without that.
 * Stripe (stripe.ts) and the fake used in development and tests (fake.ts) both do this.
 *
 * Cafés that sign up get their own Stripe account (Stripe Connect), so customers pay the café
 * directly and Stripe pays the café out. The last three functions set that account up.
 */
export interface Payments {
  /**
   * Starts a payment. `clientSecret` is what the app's Stripe sheet needs; null when fake.
   * With `onAccount`, the customer pays the café's own Stripe account (a "direct charge"),
   * and Shoot gets `feeCents` of it (Stripe's "application fee"). Without, the payment goes to
   * Shoot's account, like the test cafés'.
   */
  reserve(
    amountCents: number,
    methodId: string,
    onAccount?: { accountId: string; feeCents: number },
  ): Promise<{ paymentId: string; clientSecret: string | null }>;
  // A payment on a café's account is only found on that account: `accountId` says which one
  // (null for Shoot's own).
  /** True once the customer has paid and the money is held. */
  isReserved(paymentId: string, accountId: string | null): Promise<boolean>;
  capture(paymentId: string, accountId: string | null): Promise<void>;
  release(paymentId: string, accountId: string | null): Promise<void>;

  /** Creates a café's own Stripe account and returns its id ("acct_…"). */
  createAccount(cafe: { name: string; email: string }): Promise<string>;
  /**
   * A link to Stripe's own form, where the café's owner fills in their business, identity and
   * bank details: Shoot never sees them. A link works once and only for a few minutes. Null
   * when there's nothing to fill in (the fake: ready at once).
   */
  onboardingLink(
    accountId: string,
    urls: { returnUrl: string; refreshUrl: string },
  ): Promise<string | null>;
  /** True once Stripe lets the account take card payments. */
  canTakePayments(accountId: string): Promise<boolean>;
}
