import Stripe from 'stripe';

import type { Payments } from './types.ts';

/**
 * Real payments through Stripe (test mode with a `sk_test_…` key).
 *
 * `capture_method: 'manual'` is what makes "reserve now, charge on accept" work: paying in the
 * app only authorizes the amount, `capture` takes it, and `cancel` lets it go. Stripe holds an
 * uncaptured card payment for about 7 days, far longer than the 5-minute accept window.
 *
 * The secret key stays on the server. The app only gets the PaymentIntent's client secret,
 * which can confirm this one payment and nothing else.
 */
export function createStripePayments(secretKey: string): Payments {
  const stripe = new Stripe(secretKey);

  /** A request on a café's own account ("Stripe-Account" header), or on Shoot's. */
  const on = (accountId: string | null | undefined) =>
    accountId ? { stripeAccount: accountId } : undefined;

  return {
    async reserve(amountCents, _methodId, onAccount) {
      const intent = onAccount
        ? await stripe.paymentIntents.create(
            {
              amount: amountCents,
              currency: 'eur',
              capture_method: 'manual',
              application_fee_amount: onAccount.feeCents,
              // The café runs its own Stripe account and could switch on pay-later methods
              // (Klarna) there, which don't fit a reservation the café takes minutes later.
              // So cards only here, Apple Pay and Google Pay included: they pay with a card.
              allowed_payment_method_types: ['card'],
            },
            on(onAccount.accountId),
          )
        : await stripe.paymentIntents.create({
            amount: amountCents,
            currency: 'eur',
            capture_method: 'manual',
            // Which methods the sheet offers is set in Stripe's dashboard (Settings → Payment
            // methods). For Shoot: cards only (Google Pay on Android is a card too). Pay-later
            // and app-redirect methods (Klarna, Satispay) behave differently with a reservation
            // the café takes later.
            automatic_payment_methods: { enabled: true },
          });
      return { paymentId: intent.id, clientSecret: intent.client_secret };
    },
    async isReserved(paymentId, accountId) {
      const intent = await stripe.paymentIntents.retrieve(paymentId, {}, on(accountId));
      // "requires_capture" means the customer paid and the money is held for us.
      return intent.status === 'requires_capture';
    },
    async capture(paymentId, accountId) {
      await stripe.paymentIntents.capture(paymentId, {}, on(accountId));
    },
    async release(paymentId, accountId) {
      await stripe.paymentIntents.cancel(paymentId, {}, on(accountId));
    },

    // Café accounts, with Stripe's Accounts v2 API. As set up in the Stripe dashboard: the café
    // gets the full Stripe Dashboard and its own login, Stripe bills the café for its card fees
    // (so Shoot pays no Connect fees), and Stripe carries losses a café can't pay back.
    async createAccount({ name, email }) {
      const account = await stripe.v2.core.accounts.create({
        display_name: name,
        contact_email: email,
        dashboard: 'full',
        identity: { country: CAFE_COUNTRY },
        configuration: { merchant: { capabilities: { card_payments: { requested: true } } } },
        defaults: {
          currency: 'eur',
          responsibilities: { fees_collector: 'stripe', losses_collector: 'stripe' },
        },
      });
      return account.id;
    },
    async onboardingLink(accountId, { returnUrl, refreshUrl }) {
      const link = await stripe.v2.core.accountLinks.create({
        account: accountId,
        use_case: {
          type: 'account_onboarding',
          account_onboarding: {
            // Everything Stripe will need, now: no surprise requests once orders come in.
            collection_options: { fields: 'eventually_due' },
            return_url: returnUrl,
            refresh_url: refreshUrl,
          },
        },
      });
      return link.url;
    },
    async canTakePayments(accountId) {
      const account = await stripe.v2.core.accounts.retrieve(accountId, {
        include: ['configuration.merchant'],
      });
      return account.configuration?.merchant?.capabilities?.card_payments?.status === 'active';
    },
  };
}

/** Where the cafés are, so Stripe's form asks for that country's details: Finland. */
const CAFE_COUNTRY = 'fi';
