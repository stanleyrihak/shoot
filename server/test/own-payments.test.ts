import assert from 'node:assert/strict';
import { test } from 'node:test';

import { serviceFeeCents } from '@shoot/shared';

import { createTestApp, HERE, send, signInCustomer, signInSeller } from './helpers.ts';

// Casablanca sets up its own Stripe account (fake payments: ready at once). A cappuccino is
// €4.20 and the delivery €0.50: €4.70 for the café, and the service fee on top.
const CAPPUCCINO = {
  cafeId: 'saaripaahtimo',
  lines: [{ itemId: 'saari-cappuccino', quantity: 1 }],
  coordinates: HERE,
  delivery: { kind: 'spot', spotCode: 'shoot-spot:saari-table-4' },
  payment: { methodId: 'card-4242', label: 'Test card' },
};

async function setup() {
  const t = createTestApp();
  await send(t.app, 'GET', `/cafes?latitude=${HERE.latitude}&longitude=${HERE.longitude}`);
  const seller = await signInSeller(t.app);
  await send(t.app, 'POST', '/seller/payments/onboarding', undefined, seller);
  const { stripe_account: account } = t.deps.db
    .prepare("SELECT stripe_account FROM cafes WHERE id = 'saaripaahtimo'")
    .get() as { stripe_account: string };
  return { ...t, seller, account, customer: await signInCustomer(t.app) };
}

type Placed = {
  order: { id: string; serviceFeeCents: number; totalCents: number };
  payment: { stripeAccountId: string | null };
};

test('an order from a café with its own account: service fee on top, paid to the café', async () => {
  const { app, deps, payments, seller, account, customer } = await setup();
  const created = await send(app, 'POST', '/orders', CAPPUCCINO, customer);
  assert.equal(created.status, 201);
  const { order, payment } = (await created.json()) as Placed;
  assert.equal(order.serviceFeeCents, serviceFeeCents(470));
  assert.equal(order.totalCents, 470 + serviceFeeCents(470));
  assert.equal(payment.stripeAccountId, account, 'the app’s payment sheet needs the account');

  const { payment_id: paymentId } = deps.db
    .prepare('SELECT payment_id FROM orders WHERE id = ?')
    .get(order.id) as { payment_id: string };
  assert.deepEqual(payments.reservations.get(paymentId), {
    amountCents: order.totalCents,
    accountId: account,
    feeCents: 10,
  });

  // Confirm and accept find the payment on the café's account (the fake insists, like Stripe).
  await send(app, 'POST', `/orders/${order.id}/confirm`, undefined, customer);
  const accepted = await send(app, 'POST', `/seller/orders/${order.id}/accept`, undefined, seller);
  assert.equal(accepted.status, 200);
  assert.deepEqual(payments.captures, [paymentId]);
});

test('a declined order releases the money on the café’s account', async () => {
  const { app, payments, seller, customer } = await setup();
  const { order } = (await (
    await send(app, 'POST', '/orders', CAPPUCCINO, customer)
  ).json()) as Placed;
  await send(app, 'POST', `/orders/${order.id}/confirm`, undefined, customer);
  const declined = await send(
    app,
    'POST',
    `/seller/orders/${order.id}/decline`,
    { reason: 'too-busy' },
    seller,
  );
  assert.equal(declined.status, 200);
  assert.equal(payments.releases.length, 1);
});

test('the total the app expects must include the service fee', async () => {
  const { app, customer } = await setup();
  const withoutFee = await send(
    app,
    'POST',
    '/orders',
    { ...CAPPUCCINO, expectedTotalCents: 470 },
    customer,
  );
  assert.equal(withoutFee.status, 409);
  const body = (await withoutFee.json()) as { error: string; totalCents: number };
  assert.deepEqual([body.error, body.totalCents], ['price_changed', 470 + serviceFeeCents(470)]);

  const right = await send(
    app,
    'POST',
    '/orders',
    { ...CAPPUCCINO, expectedTotalCents: 470 + serviceFeeCents(470) },
    customer,
  );
  assert.equal(right.status, 201);
});

// A filter coffee (€2.50) from a test café that never set up Stripe.
const FILTER = {
  ...CAPPUCCINO,
  cafeId: 'kampuskuppi',
  lines: [{ itemId: 'kampus-filter', quantity: 1 }],
  delivery: { kind: 'spot', spotCode: 'shoot-spot:kampus-table-12' },
};

test('fake payments: a café without an account takes orders on a pretend one', async () => {
  const { app, customer } = await setup();
  const cafe = (await (await send(app, 'GET', '/cafes/kampuskuppi')).json()) as {
    takesPayments: boolean;
  };
  assert.equal(cafe.takesPayments, true);
  const created = await send(app, 'POST', '/orders', FILTER, customer);
  assert.equal(created.status, 201);
  const { order, payment } = (await created.json()) as Placed;
  assert.equal(order.serviceFeeCents, serviceFeeCents(300));
  assert.equal(order.totalCents, 300 + serviceFeeCents(300));
  assert.equal(payment.stripeAccountId, 'acct_fake_kampuskuppi');
});

// SantaMonica, a test café without an account. Checked before range, so 350 m away is fine.
const SANTA_MONICA = {
  ...CAPPUCCINO,
  cafeId: 'torikahvila-ruska',
  lines: [{ itemId: 'ruska-cappuccino', quantity: 1 }],
};

test('Stripe: only a café whose own account can take payments takes orders', async () => {
  // A Stripe key in the configuration; the payments themselves stay fake in tests.
  const { app, deps } = createTestApp({ STRIPE_SECRET_KEY: 'sk_test_only_a_test' });
  await send(app, 'GET', `/cafes?latitude=${HERE.latitude}&longitude=${HERE.longitude}`);
  const customer = await signInCustomer(app);
  const refused = async (order: typeof CAPPUCCINO) => {
    const response = await send(app, 'POST', '/orders', order, customer);
    return [response.status, ((await response.json()) as { error?: string }).error];
  };

  const takes = async (id: string) =>
    ((await (await send(app, 'GET', `/cafes/${id}`)).json()) as { takesPayments: boolean })
      .takesPayments;

  // No account at all: the money would go to Shoot's account, so no order.
  assert.equal(await takes('torikahvila-ruska'), false);
  assert.deepEqual(await refused(SANTA_MONICA), [409, 'cafe_not_ready']);

  // An account, but Stripe doesn't let it take payments yet (onboarding not finished).
  const setAccount = deps.db.prepare(
    "UPDATE cafes SET stripe_account = 'acct_saari', payments_ready = ? WHERE id = 'saaripaahtimo'",
  );
  setAccount.run(0);
  assert.equal(await takes('saaripaahtimo'), false);
  assert.deepEqual(await refused(CAPPUCCINO), [409, 'cafe_not_ready']);

  setAccount.run(1);
  assert.equal(await takes('saaripaahtimo'), true);
  const created = await send(app, 'POST', '/orders', CAPPUCCINO, customer);
  assert.equal(created.status, 201);
  const { payment } = (await created.json()) as Placed;
  assert.equal(payment.stripeAccountId, 'acct_saari');
});

test('Stripe in development: BlueBell keeps fake payments, to test without Stripe', async () => {
  const { app } = createTestApp({ STRIPE_SECRET_KEY: 'sk_test_only_a_test' });
  await send(app, 'GET', `/cafes?latitude=${HERE.latitude}&longitude=${HERE.longitude}`);
  const customer = await signInCustomer(app);
  const created = await send(app, 'POST', '/orders', FILTER, customer);
  assert.equal(created.status, 201);
  const { order, payment } = (await created.json()) as Placed;
  assert.equal(payment.stripeAccountId, 'acct_fake_kampuskuppi');
  assert.equal(order.serviceFeeCents, serviceFeeCents(300));
});

test('Stripe in production: BlueBell is a café like any other', async () => {
  const { app } = createTestApp({
    STRIPE_SECRET_KEY: 'sk_live_only_a_test',
    NODE_ENV: 'production',
  });
  const cafe = (await (await send(app, 'GET', '/cafes/kampuskuppi')).json()) as {
    takesPayments: boolean;
  };
  assert.equal(cafe.takesPayments, false);
});
