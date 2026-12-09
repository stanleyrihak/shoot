/** The highest price the server accepts, in cents (€999.99 would be a typo, not a coffee). */
const MAX_PRICE_CENTS = 99_999;

/** Shoot's commission on every order from a café that takes its own payments, in cents. */
export const SHOOT_FEE_CENTS = 10;

// Stripe's fee for a standard European card: 1.5% (15 per mille) + €0.25 per payment.
const STRIPE_PER_MILLE = 15;
const STRIPE_FIXED_CENTS = 25;

/**
 * The service fee on an order whose items and delivery cost `baseCents`: Stripe's fee plus
 * Shoot's, so that after Stripe takes its 1.5% + €0.25 of the whole total, the café keeps
 * `baseCents` and Shoot SHOOT_FEE_CENTS. Rounded up to the cent. €2.00 gives 39 (€2.39 in all).
 *
 * total × (1 − 1.5%) − €0.25 = base + Shoot's fee, so total = (base + fee + €0.25) / 0.985.
 * Whole numbers only: ceil(a / b) is floor((a + b − 1) / b), with no rounding errors.
 */
/**
 * What an order costs: its items, the café's delivery fee and, when the café takes its own
 * payments (`hasServiceFee`), the service fee on top. The server charges `totalCents`; the
 * customer app shows the lines and sends the same total along as the one it expects.
 */
export function orderAmounts(order: {
  subtotalCents: number;
  deliveryFeeCents: number;
  hasServiceFee: boolean;
}) {
  const baseCents = order.subtotalCents + order.deliveryFeeCents;
  const service = order.hasServiceFee ? serviceFeeCents(baseCents) : 0;
  return {
    subtotalCents: order.subtotalCents,
    deliveryFeeCents: order.deliveryFeeCents,
    serviceFeeCents: service,
    totalCents: baseCents + service,
  };
}

export function serviceFeeCents(baseCents: number): number {
  const numerator = (baseCents + SHOOT_FEE_CENTS + STRIPE_FIXED_CENTS) * 1000;
  const denominator = 1000 - STRIPE_PER_MILLE;
  const totalCents = Math.floor((numerator + denominator - 1) / denominator);
  return totalCents - baseCents;
}

/**
 * A price the seller typed, in euros, as cents: "3,50" and "3.5" are 350. Finnish phones type
 * a comma, others a point; both work. Null for anything that isn't a price: empty, letters,
 * negative, more than two decimals, or €1000 and up.
 */
export function parsePriceInput(text: string): number | null {
  const match = /^(\d{1,3})(?:[.,](\d{1,2}))?$/.exec(text.trim());
  if (!match) return null;
  const cents = Number(match[1]) * 100 + Number((match[2] ?? '0').padEnd(2, '0'));
  return cents <= MAX_PRICE_CENTS ? cents : null;
}
