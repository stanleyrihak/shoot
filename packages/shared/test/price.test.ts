import assert from 'node:assert/strict';
import { test } from 'node:test';

import { orderAmounts, parsePriceInput, serviceFeeCents, SHOOT_FEE_CENTS } from '../src/price.ts';

test('an order costs its items and delivery, plus the service fee only when the café has one', () => {
  assert.deepEqual(
    orderAmounts({ subtotalCents: 420, deliveryFeeCents: 50, hasServiceFee: true }),
    {
      subtotalCents: 420,
      deliveryFeeCents: 50,
      serviceFeeCents: serviceFeeCents(470),
      totalCents: 470 + serviceFeeCents(470),
    },
  );
  assert.equal(
    orderAmounts({ subtotalCents: 420, deliveryFeeCents: 50, hasServiceFee: false }).totalCents,
    470,
  );
});

test('the service fee covers Stripe and Shoot: €2.00 becomes €2.39', () => {
  assert.equal(serviceFeeCents(200), 39);
  assert.equal(serviceFeeCents(400), 42);
  assert.equal(serviceFeeCents(1000), 51);
});

test('after Stripe’s 1.5% + €0.25, the café keeps its price and Shoot its fee', () => {
  for (let base = 50; base <= 20_000; base += 7) {
    const total = base + serviceFeeCents(base);
    const stripe = Math.round(total * 0.015) + 25;
    const left = total - stripe - SHOOT_FEE_CENTS;
    // Rounding up to the cent can leave the café one cent more, never less.
    assert.ok(left === base || left === base + 1, `base ${base}: café gets ${left}`);
  }
});

test('parsePriceInput reads euros with a comma or a point', () => {
  assert.equal(parsePriceInput('3,50'), 350);
  assert.equal(parsePriceInput('3.50'), 350);
  assert.equal(parsePriceInput('3.5'), 350);
  assert.equal(parsePriceInput('3'), 300);
  assert.equal(parsePriceInput(' 4,20 '), 420);
});

test('parsePriceInput refuses what isn’t a price', () => {
  for (const text of ['', 'abc', '-1', '3.555', '3,5,0', '1000']) {
    assert.equal(parsePriceInput(text), null, text);
  }
});
