import assert from 'node:assert/strict';
import { test } from 'node:test';

import { applyOpeningHours } from '../src/domain/opening.ts';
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

  const fee = 50;
  const stale = await send(
    app,
    'POST',
    '/orders',
    { ...NEW_ORDER, expectedTotalCents: oldPrice + fee },
    customer,
  );
  assert.equal(stale.status, 409);
  const body = (await stale.json()) as { error: string; totalCents: number };
  assert.deepEqual([body.error, body.totalCents], ['price_changed', oldPrice + 70 + fee]);

  const fresh = await send(
    app,
    'POST',
    '/orders',
    { ...NEW_ORDER, expectedTotalCents: oldPrice + 70 + fee },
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

test('the delivery radius is any whole number of metres in range, and range follows it', async () => {
  const { app, customer, seller } = await setup();
  for (const odd of [49, 5001, 150.5, '300']) {
    const refused = await send(app, 'PATCH', '/seller/cafe', { radiusM: odd }, seller);
    assert.equal(refused.status, 400);
  }

  // The test café is 45m away: then the stand moves ~1km off, still inside 1 350m.
  const set = await send(app, 'PATCH', '/seller/cafe', { radiusM: 1350 }, seller);
  assert.equal(((await set.json()) as { radiusM: number }).radiusM, 1350);
  await send(app, 'PATCH', '/seller/cafe', { coordinates: FAR }, seller);
  const created = await send(app, 'POST', '/orders', NEW_ORDER, customer);
  assert.equal(created.status, 201);
});

/** "10:00": the test clock's local time, `hours` from now, on the hour. */
function clockTime(now: number, hours: number) {
  const at = new Date(now + hours * 60 * 60_000);
  return `${String(at.getHours()).padStart(2, '0')}:00`;
}

async function isOpenNow(app: Parameters<typeof send>[0]) {
  const cafe = (await (await send(app, 'GET', '/cafes/saaripaahtimo')).json()) as {
    isOpen: boolean;
  };
  return cafe.isOpen;
}

test('closing and opening the café by hand, and setting its hours', async () => {
  const { app, deps, customer, seller } = await setup();
  const closed = await send(app, 'PATCH', '/seller/cafe', { isOpen: false }, seller);
  assert.equal(((await closed.json()) as { isOpen: boolean }).isOpen, false);
  const refused = await send(app, 'POST', '/orders', NEW_ORDER, customer);
  assert.equal(((await refused.json()) as { error: string }).error, 'cafe_closed');

  // Opening after the closing time is fine: it stays open until the next one.
  const earlier = clockTime(deps.now(), -1);
  const opened = await send(
    app,
    'PATCH',
    '/seller/cafe',
    { isOpen: true, opensAt: '07:30', openUntil: earlier },
    seller,
  );
  const cafe = (await opened.json()) as { isOpen: boolean; opensAt: string; openUntil: string };
  assert.deepEqual(
    { isOpen: cafe.isOpen, opensAt: cafe.opensAt, openUntil: cafe.openUntil },
    { isOpen: true, opensAt: '07:30', openUntil: earlier },
  );

  const bad = await send(app, 'PATCH', '/seller/cafe', { opensAt: '7:30' }, seller);
  assert.equal(bad.status, 400);
});

test('the café opens and closes by itself at its times, once each', async () => {
  const { app, deps, clock, seller } = await setup();
  const opensAt = clockTime(deps.now(), 1);
  const closesAt = clockTime(deps.now(), 3);
  await send(app, 'PATCH', '/seller/cafe', { isOpen: false, opensAt, openUntil: closesAt }, seller);

  applyOpeningHours(deps);
  assert.equal(await isOpenNow(app), false);

  clock.advance(2 * 60 * 60_000);
  applyOpeningHours(deps);
  assert.equal(await isOpenNow(app), true);

  // Closed by hand during the day: the next check doesn't open it again.
  await send(app, 'PATCH', '/seller/cafe', { isOpen: false }, seller);
  clock.advance(60_000);
  applyOpeningHours(deps);
  assert.equal(await isOpenNow(app), false);

  // Opened by hand again, then the closing time comes.
  await send(app, 'PATCH', '/seller/cafe', { isOpen: true }, seller);
  clock.advance(2 * 60 * 60_000);
  applyOpeningHours(deps);
  assert.equal(await isOpenNow(app), false);
});

test('a seller adds, edits and deletes a menu item', async () => {
  const { app, seller } = await setup();
  const created = await send(
    app,
    'POST',
    '/seller/menu-items',
    { name: 'Flat white', priceCents: 390, description: 'Double shot', section: 'coffee' },
    seller,
  );
  assert.equal(created.status, 201);
  const item = (await created.json()) as { id: string; name: string; soldOut: boolean };
  assert.equal(item.name, 'Flat white');
  assert.equal(item.soldOut, false);

  const bad = await send(
    app,
    'POST',
    '/seller/menu-items',
    { name: 'X', priceCents: 1, section: 'beer' },
    seller,
  );
  assert.equal(bad.status, 400);

  const edited = await send(
    app,
    'PATCH',
    `/seller/menu-items/${item.id}`,
    { name: 'Flat white (oat)', section: 'tea' },
    seller,
  );
  assert.deepEqual(
    await edited.json().then((body) => {
      const { name, section } = body as { name: string; section: string };
      return { name, section };
    }),
    { name: 'Flat white (oat)', section: 'tea' },
  );

  const deleted = await send(app, 'DELETE', `/seller/menu-items/${item.id}`, undefined, seller);
  assert.equal(deleted.status, 204);
  const menu = (await (await send(app, 'GET', '/seller/menu', undefined, seller)).json()) as {
    id: string;
  }[];
  assert.equal(
    menu.some((entry) => entry.id === item.id),
    false,
  );
});

test('another café can’t delete your item', async () => {
  const { app, seller } = await setup();
  const other = await signInSeller(app, 'seller2@shoot.com');
  const created = await send(
    app,
    'POST',
    '/seller/menu-items',
    { name: 'Mocha', priceCents: 420, section: 'coffee' },
    seller,
  );
  const { id } = (await created.json()) as { id: string };
  const refused = await send(app, 'DELETE', `/seller/menu-items/${id}`, undefined, other);
  assert.equal(refused.status, 404);
});
