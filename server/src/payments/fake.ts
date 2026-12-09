import { randomUUID } from 'node:crypto';

import type { Payments } from './types.ts';

/** Pretend Stripe accounts start with this, real ones with only "acct_". */
const FAKE_ACCOUNT_PREFIX = 'acct_fake_';

/** A café's pretend account, when it takes fake payments. */
export function fakeAccountFor(cafeId: string): string {
  return `${FAKE_ACCOUNT_PREFIX}${cafeId}`;
}

export function isFakeAccount(accountId: string | null): boolean {
  return accountId?.startsWith(FAKE_ACCOUNT_PREFIX) ?? false;
}

/**
 * Pretend payments, used when there's no Stripe key and in tests. Every payment is held at
 * once, except with Stripe's always-declining test card 0002. It remembers what it captured
 * and released, so tests can check that money moved exactly once.
 *
 * A café's pretend Stripe account is ready to take payments as soon as its owner asks for the
 * onboarding link: there's no form to fill in.
 */
export function createFakePayments() {
  const methods = new Map<string, string>();
  /** Every payment started: how much, on which account (null: Shoot's), Shoot's fee. */
  const reservations = new Map<
    string,
    { amountCents: number; accountId: string | null; feeCents: number }
  >();
  const captures: string[] = [];
  const releases: string[] = [];
  /** Each café account, and whether it can take payments. */
  const accounts = new Map<string, boolean>();
  let failCapture = false;

  /** Like Stripe: a payment on a café's account is only found on that account. */
  function find(paymentId: string, accountId: string | null) {
    const reservation = reservations.get(paymentId);
    if (!reservation || reservation.accountId !== accountId) {
      throw new Error(`No such payment ${paymentId} on ${accountId ?? 'Shoot’s account'}.`);
    }
    return reservation;
  }

  const payments: Payments = {
    async reserve(amountCents, methodId, onAccount) {
      const paymentId = `fake_${randomUUID()}`;
      methods.set(paymentId, methodId);
      reservations.set(paymentId, {
        amountCents,
        accountId: onAccount.accountId,
        feeCents: onAccount.feeCents,
      });
      return { paymentId, clientSecret: null };
    },
    async isReserved(paymentId, accountId) {
      if (!reservations.has(paymentId)) return false;
      find(paymentId, accountId);
      return methods.get(paymentId) !== 'card-0002';
    },
    async capture(paymentId, accountId) {
      find(paymentId, accountId);
      if (failCapture) {
        failCapture = false;
        throw new Error('The card reservation could not be captured.');
      }
      captures.push(paymentId);
    },
    async release(paymentId, accountId) {
      find(paymentId, accountId);
      releases.push(paymentId);
    },
    async createAccount() {
      const accountId = fakeAccountFor(randomUUID());
      accounts.set(accountId, false);
      return accountId;
    },
    async onboardingLink(accountId) {
      accounts.set(accountId, true);
      return null;
    },
    async canTakePayments(accountId) {
      return accounts.get(accountId) ?? false;
    },
  };

  return {
    ...payments,
    reservations,
    captures,
    releases,
    accounts,
    /** Makes the next capture fail, like a reservation that lapsed at the bank. */
    failNextCapture() {
      failCapture = true;
    },
  };
}
