import assert from 'node:assert/strict';
import { test } from 'node:test';

import { orderAmounts } from '@shoot/shared';

import { createTestApp, HERE, send, signInCustomer, signInSeller } from './helpers.ts';

const NEW_ORDER = {
  cafeId: 'saaripaahtimo',
  lines: [{ itemId: 'saari-cappuccino', quantity: 1 }],
  note: '',
  coordinates: HERE,
  delivery: { kind: 'spot', spotCode: 'shoot-spot:saari-table-4' },
  payment: { methodId: 'wallet', label: 'Apple Pay' },
};
/** About 1 km north of HERE. */
const FAR = { latitude: HERE.latitude + 0.009, longitude: HERE.longitude };

async function setup() {
  const t = createTestApp();
  await send(t.app, 'GET', `/cafes?latitude=${HERE.latitude}&longitude=${HERE.longitude}`);
  return { ...t, customer: await signInCustomer(t.app), seller: await signInSeller(t.app) };
}

test('the seller edits the café’s profile, and customers see it', async () => {
  const { app, seller } = await setup();
  const response = await send(
    app,
    'PATCH',
    '/seller/cafe',
    {
      name: '  Casablanca Coffee ',
      phone: '+358 40 765 4321',
      readyInMin: 6,
      radiusM: 150,
      categories: ['coffee', 'lunch', 'coffee'],
    },
    seller,
  );
  assert.equal(response.status, 200);

  const cafe = (await (await send(app, 'GET', '/cafes/saaripaahtimo')).json()) as Record<
    string,
    unknown
  >;
  assert.equal(cafe.name, 'Casablanca Coffee');
  assert.equal(cafe.phone, '+358407654321');
  assert.equal(cafe.readyInMin, 6);
  assert.equal(cafe.radiusM, 150);
  assert.deepEqual(cafe.categories, ['coffee', 'lunch']);
});

test('a café sets its delivery fee: new orders pay it, placed orders keep theirs', async () => {
  const { app, customer, seller } = await setup();
  const before = await send(app, 'POST', '/orders', NEW_ORDER, customer);
  const { order: placed } = (await before.json()) as { order: { id: string } };

  const changed = await send(app, 'PATCH', '/seller/cafe', { deliveryFeeCents: 80 }, seller);
  assert.equal(((await changed.json()) as { deliveryFeeCents: number }).deliveryFeeCents, 80);

  const after = await send(app, 'POST', '/orders', NEW_ORDER, customer);
  const { order } = (await after.json()) as {
    order: { deliveryFeeCents: number; subtotalCents: number; totalCents: number };
  };
  assert.equal(order.deliveryFeeCents, 80);
  assert.equal(
    order.totalCents,
    orderAmounts({ subtotalCents: order.subtotalCents, deliveryFeeCents: 80 }).totalCents,
  );
  const old = (await (
    await send(app, 'GET', `/orders/${placed.id}`, undefined, customer)
  ).json()) as {
    deliveryFeeCents: number;
  };
  assert.equal(old.deliveryFeeCents, 50);

  const free = await send(app, 'PATCH', '/seller/cafe', { deliveryFeeCents: 0 }, seller);
  assert.equal(free.status, 200);
  const tooMuch = await send(app, 'PATCH', '/seller/cafe', { deliveryFeeCents: 2000 }, seller);
  assert.equal(((await tooMuch.json()) as { field: string }).field, 'deliveryFeeCents');
});

test('a bad profile field is 400 and changes nothing', async () => {
  const { app, seller } = await setup();
  const response = await send(
    app,
    'PATCH',
    '/seller/cafe',
    { name: 'New name', radiusM: 5000 },
    seller,
  );
  assert.equal(response.status, 400);
  assert.equal(((await response.json()) as { field: string }).field, 'radiusM');
  const cafe = (await (await send(app, 'GET', '/cafes/saaripaahtimo')).json()) as { name: string };
  assert.equal(cafe.name, 'Casablanca');
  const tea = await send(app, 'PATCH', '/seller/cafe', { categories: ['tea'] }, seller);
  assert.equal(((await tea.json()) as { field: string }).field, 'categories[0]');
});

test('sell from here moves the stand, and range is measured from it', async () => {
  const { app, customer, seller } = await setup();
  const moved = await send(app, 'PATCH', '/seller/cafe', { coordinates: FAR }, seller);
  assert.equal(moved.status, 200);
  assert.deepEqual(((await moved.json()) as { coordinates: unknown }).coordinates, FAR);

  const refused = await send(app, 'POST', '/orders', NEW_ORDER, customer);
  assert.equal(refused.status, 422);
  assert.equal(((await refused.json()) as { error: string }).error, 'out_of_range');
});

test('sell from here is 409 cafe_busy while an order is unfinished', async () => {
  const { app, customer, seller } = await setup();
  const created = await send(app, 'POST', '/orders', NEW_ORDER, customer);
  const { order } = (await created.json()) as { order: { id: string } };
  await send(app, 'POST', `/orders/${order.id}/confirm`, undefined, customer);

  const refused = await send(app, 'PATCH', '/seller/cafe', { coordinates: FAR }, seller);
  assert.equal(refused.status, 409);
  assert.equal(((await refused.json()) as { error: string }).error, 'cafe_busy');
  const cafe = (await (await send(app, 'GET', '/cafes/saaripaahtimo')).json()) as {
    coordinates: { latitude: number };
  };
  assert.notEqual(cafe.coordinates.latitude, FAR.latitude);
});

test('bad coordinates are 400 and change nothing', async () => {
  const { app, seller } = await setup();
  const refused = await send(
    app,
    'PATCH',
    '/seller/cafe',
    { coordinates: { latitude: 95, longitude: 0 }, isPaused: true },
    seller,
  );
  assert.equal(refused.status, 400);
  const cafe = (await (await send(app, 'GET', '/cafes/saaripaahtimo')).json()) as {
    isPaused: boolean;
  };
  assert.equal(cafe.isPaused, false);
});

test('the seller’s menu has every item of their café, sold out too', async () => {
  const { app, seller } = await setup();
  await send(app, 'PATCH', '/seller/menu-items/saari-cappuccino', { soldOut: true }, seller);
  const response = await send(app, 'GET', '/seller/menu', undefined, seller);
  assert.equal(response.status, 200);
  const items = (await response.json()) as { id: string; cafeId: string; soldOut: boolean }[];
  assert.ok(items.length > 0);
  assert.ok(items.every((item) => item.cafeId === 'saaripaahtimo'));
  assert.equal(items.find((item) => item.id === 'saari-cappuccino')?.soldOut, true);
});

test('a seller adds an item: it ends the menu, and customers can order it', async () => {
  const { app, customer, seller } = await setup();
  const created = await send(
    app,
    'POST',
    '/seller/menu-items',
    { name: ' Oat latte ', priceCents: 480, section: 'coffee', description: 'With oat milk' },
    seller,
  );
  assert.equal(created.status, 201);
  const item = (await created.json()) as { id: string; name: string; soldOut: boolean };
  assert.equal(item.name, 'Oat latte');
  assert.equal(item.soldOut, false);

  const menu = (await (await send(app, 'GET', '/cafes/saaripaahtimo/menu')).json()) as {
    id: string;
  }[];
  assert.equal(menu.at(-1)?.id, item.id);
  const order = await send(
    app,
    'POST',
    '/orders',
    { ...NEW_ORDER, lines: [{ itemId: item.id, quantity: 2 }] },
    customer,
  );
  assert.equal(order.status, 201);
  assert.equal(
    ((await order.json()) as { order: { subtotalCents: number } }).order.subtotalCents,
    960,
  );
});

test('a seller renames an item and moves it to another section', async () => {
  const { app, seller } = await setup();
  const response = await send(
    app,
    'PATCH',
    '/seller/menu-items/saari-green-tea',
    { name: 'Sencha', section: 'tea' },
    seller,
  );
  const item = (await response.json()) as { name: string; section: string };
  assert.deepEqual([item.name, item.section], ['Sencha', 'tea']);
  const bad = await send(
    app,
    'PATCH',
    '/seller/menu-items/saari-green-tea',
    { section: 'soup' },
    seller,
  );
  assert.equal(bad.status, 400);
});

test('a deleted item leaves the menu; ordering it is 409 sold_out; past orders keep it', async () => {
  const { app, customer, seller } = await setup();
  const placed = await send(app, 'POST', '/orders', NEW_ORDER, customer);
  const { order } = (await placed.json()) as { order: { id: string } };

  const deleted = await send(
    app,
    'DELETE',
    '/seller/menu-items/saari-cappuccino',
    undefined,
    seller,
  );
  assert.equal(deleted.status, 204);
  const menu = (await (await send(app, 'GET', '/cafes/saaripaahtimo/menu')).json()) as {
    id: string;
  }[];
  assert.ok(!menu.some((item) => item.id === 'saari-cappuccino'));

  const again = await send(app, 'POST', '/orders', NEW_ORDER, customer);
  assert.equal(again.status, 409);
  assert.equal(((await again.json()) as { error: string }).error, 'sold_out');

  const past = (await (
    await send(app, 'GET', `/orders/${order.id}`, undefined, customer)
  ).json()) as {
    lines: { name: string }[];
  };
  assert.equal(past.lines[0]?.name, 'Cappuccino');
  assert.equal(
    (await send(app, 'DELETE', '/seller/menu-items/kampus-soup', undefined, seller)).status,
    404,
  );
});

test('a payment confirmed after the stand moved out of range is refused and released', async () => {
  const { app, customer, seller, payments } = await setup();
  const created = await send(app, 'POST', '/orders', NEW_ORDER, customer);
  const { order } = (await created.json()) as { order: { id: string } };
  // Not paid yet, so the stand can still move.
  const moved = await send(app, 'PATCH', '/seller/cafe', { coordinates: FAR }, seller);
  assert.equal(moved.status, 200);

  const confirmed = await send(app, 'POST', `/orders/${order.id}/confirm`, undefined, customer);
  assert.equal(confirmed.status, 422);
  assert.equal(((await confirmed.json()) as { error: string }).error, 'out_of_range');
  assert.equal(payments.releases.length, 1);
  const queue = (await (await send(app, 'GET', '/seller/orders', undefined, seller)).json()) as [];
  assert.equal(queue.length, 0);
});

test('an order with an out-of-date expected total is 409 price_changed', async () => {
  const { app, customer, seller } = await setup();
  const before = (await (await send(app, 'GET', '/seller/menu', undefined, seller)).json()) as {
    id: string;
    priceCents: number;
  }[];
  const oldPrice = before.find((item) => item.id === 'saari-cappuccino')?.priceCents ?? 0;
  await send(
    app,
    'PATCH',
    '/seller/menu-items/saari-cappuccino',
    { priceCents: oldPrice + 70 },
    seller,
  );

  const total = (priceCents: number) =>
    orderAmounts({ subtotalCents: priceCents, deliveryFeeCents: 50 }).totalCents;
  const stale = await send(
    app,
    'POST',
    '/orders',
    { ...NEW_ORDER, expectedTotalCents: total(oldPrice) },
    customer,
  );
  assert.equal(stale.status, 409);
  const body = (await stale.json()) as { error: string; totalCents: number };
  assert.deepEqual([body.error, body.totalCents], ['price_changed', total(oldPrice + 70)]);

  const fresh = await send(
    app,
    'POST',
    '/orders',
    { ...NEW_ORDER, expectedTotalCents: total(oldPrice + 70) },
    customer,
  );
  assert.equal(fresh.status, 201);
});

test('deleting the account removes the number from the café’s copy of its orders', async () => {
  const { app, customer, seller } = await setup();
  const created = await send(app, 'POST', '/orders', NEW_ORDER, customer);
  const { order } = (await created.json()) as { order: { id: string } };
  await send(app, 'POST', `/orders/${order.id}/confirm`, undefined, customer);
  await send(app, 'POST', `/seller/orders/${order.id}/decline`, { reason: 'too-busy' }, seller);

  const deleted = await send(app, 'DELETE', '/me', undefined, customer);
  assert.equal(deleted.status, 204);
  const queue = (await (await send(app, 'GET', '/seller/orders', undefined, seller)).json()) as {
    id: string;
    customerPhone: string;
  }[];
  assert.equal(queue.find((o) => o.id === order.id)?.customerPhone, '');
});
