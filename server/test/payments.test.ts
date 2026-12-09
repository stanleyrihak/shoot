import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createFakePayments } from '../src/payments/fake.ts';

/** Every payment is on a café's own account; Shoot gets €0.10 of it. */
const CAFE = 'acct_cafe';
const ON_CAFE = { accountId: CAFE, feeCents: 10 };

test('card-0002 is never reserved', async () => {
  const payments = createFakePayments();
  const declined = await payments.reserve(470, 'card-0002', ON_CAFE);
  const paid = await payments.reserve(470, 'wallet', ON_CAFE);
  assert.equal(await payments.isReserved(declined.paymentId, CAFE), false);
  assert.equal(await payments.isReserved(paid.paymentId, CAFE), true);
  assert.equal(paid.clientSecret, null);
});

test('capture and release are recorded', async () => {
  const payments = createFakePayments();
  const first = await payments.reserve(470, 'wallet', ON_CAFE);
  const second = await payments.reserve(470, 'wallet', ON_CAFE);
  await payments.capture(first.paymentId, CAFE);
  await payments.release(second.paymentId, CAFE);
  assert.deepEqual(payments.captures, [first.paymentId]);
  assert.deepEqual(payments.releases, [second.paymentId]);
});

test('failNextCapture makes one capture throw', async () => {
  const payments = createFakePayments();
  const first = await payments.reserve(470, 'wallet', ON_CAFE);
  const second = await payments.reserve(470, 'wallet', ON_CAFE);
  payments.failNextCapture();
  await assert.rejects(payments.capture(first.paymentId, CAFE));
  await payments.capture(second.paymentId, CAFE);
  assert.deepEqual(payments.captures, [second.paymentId]);
});

test('an unknown payment is not reserved', async () => {
  const payments = createFakePayments();
  assert.equal(await payments.isReserved('nope', null), false);
});

test('like Stripe, a payment on a café’s account is only found on that account', async () => {
  const payments = createFakePayments();
  const { paymentId } = await payments.reserve(513, 'card-4242', ON_CAFE);
  assert.deepEqual(payments.reservations.get(paymentId), { amountCents: 513, ...ON_CAFE });
  await assert.rejects(payments.capture(paymentId, null));
  await payments.capture(paymentId, CAFE);
  assert.deepEqual(payments.captures, [paymentId]);
});
