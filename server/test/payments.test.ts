import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createFakePayments } from '../src/payments/fake.ts';

test('card-0002 is never reserved', async () => {
  const payments = createFakePayments();
  const declined = await payments.reserve(470, 'card-0002');
  const paid = await payments.reserve(470, 'wallet');
  assert.equal(await payments.isReserved(declined.paymentId, null), false);
  assert.equal(await payments.isReserved(paid.paymentId, null), true);
  assert.equal(paid.clientSecret, null);
});

test('capture and release are recorded', async () => {
  const payments = createFakePayments();
  const first = await payments.reserve(470, 'wallet');
  const second = await payments.reserve(470, 'wallet');
  await payments.capture(first.paymentId, null);
  await payments.release(second.paymentId, null);
  assert.deepEqual(payments.captures, [first.paymentId]);
  assert.deepEqual(payments.releases, [second.paymentId]);
});

test('failNextCapture makes one capture throw', async () => {
  const payments = createFakePayments();
  const first = await payments.reserve(470, 'wallet');
  const second = await payments.reserve(470, 'wallet');
  payments.failNextCapture();
  await assert.rejects(payments.capture(first.paymentId, null));
  await payments.capture(second.paymentId, null);
  assert.deepEqual(payments.captures, [second.paymentId]);
});

test('an unknown payment is not reserved', async () => {
  const payments = createFakePayments();
  assert.equal(await payments.isReserved('nope', null), false);
});

test('like Stripe, a payment on a café’s account is only found on that account', async () => {
  const payments = createFakePayments();
  const { paymentId } = await payments.reserve(513, 'card-4242', {
    accountId: 'acct_cafe',
    feeCents: 10,
  });
  assert.deepEqual(payments.reservations.get(paymentId), {
    amountCents: 513,
    accountId: 'acct_cafe',
    feeCents: 10,
  });
  await assert.rejects(payments.capture(paymentId, null));
  await payments.capture(paymentId, 'acct_cafe');
  assert.deepEqual(payments.captures, [paymentId]);
});
