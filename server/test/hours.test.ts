import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createTestApp, HERE, send, signInCustomer, signInSeller } from './helpers.ts';

// The tests' clock starts on Tuesday 17 November 2026 at 09:00 UTC: 11:00 in Helsinki.

const WEEKDAY = { opens: '07:30', closes: '18:00' };
const HOURS = {
  mon: WEEKDAY,
  tue: WEEKDAY,
  wed: WEEKDAY,
  thu: WEEKDAY,
  fri: WEEKDAY,
  sat: { opens: '10:00', closes: '16:00' },
  sun: null,
};

type App = ReturnType<typeof createTestApp>['app'];

async function setup() {
  const t = createTestApp();
  await send(t.app, 'GET', `/cafes?latitude=${HERE.latitude}&longitude=${HERE.longitude}`);
  const seller = await signInSeller(t.app);
  const set = await send(t.app, 'PATCH', '/seller/cafe', { openingHours: HOURS }, seller);
  assert.equal(set.status, 200);
  return { ...t, seller };
}

async function casablanca(app: App) {
  const response = await send(app, 'GET', '/cafes/saaripaahtimo');
  const { isOpen, openUntil } = (await response.json()) as { isOpen: boolean; openUntil: string };
  return { isOpen, openUntil };
}

test('the server decides from the opening hours, in the café’s time zone', async () => {
  const { app, clock } = await setup();
  assert.deepEqual(await casablanca(app), { isOpen: true, openUntil: '18:00' });

  clock.set(Date.parse('2026-11-17T15:59:00Z')); // 17:59 in Helsinki
  assert.equal((await casablanca(app)).isOpen, true);
  clock.set(Date.parse('2026-11-17T16:00:00Z')); // 18:00 in Helsinki
  assert.deepEqual(await casablanca(app), { isOpen: false, openUntil: '' });
  clock.set(Date.parse('2026-11-22T10:00:00Z')); // Sunday, closed all day
  assert.equal((await casablanca(app)).isOpen, false);
});

test('a closed café refuses orders with 409 cafe_closed', async () => {
  const { app, clock } = await setup();
  clock.set(Date.parse('2026-11-17T17:00:00Z')); // 19:00 in Helsinki
  const customer = await signInCustomer(app);
  const response = await send(
    app,
    'POST',
    '/orders',
    {
      cafeId: 'saaripaahtimo',
      lines: [{ itemId: 'saari-cappuccino', quantity: 1 }],
      coordinates: HERE,
      delivery: { kind: 'spot', spotCode: 'shoot-spot:saari-table-4' },
      payment: { methodId: 'card-4242', label: 'Test card' },
    },
    customer,
  );
  assert.equal(response.status, 409);
  assert.equal(((await response.json()) as { error: string }).error, 'cafe_closed');
});

test('opening hours need every day, real times, and closing after opening', async () => {
  const { app, seller } = await setup();
  const fieldOf = async (openingHours: unknown) => {
    const response = await send(app, 'PATCH', '/seller/cafe', { openingHours }, seller);
    return response.status === 200 ? 'ok' : ((await response.json()) as { field: string }).field;
  };
  const { sun: _sun, ...withoutSunday } = HOURS;
  assert.equal(await fieldOf(withoutSunday), 'openingHours.sun');
  assert.equal(
    await fieldOf({ ...HOURS, mon: { opens: '18:00', closes: '07:30' } }),
    'openingHours.mon',
  );
  assert.equal(
    await fieldOf({ ...HOURS, mon: { opens: '25:00', closes: '26:00' } }),
    'openingHours.mon.opens',
  );
  assert.equal(await fieldOf({ ...HOURS, mon: { opens: '06:00', closes: '24:00' } }), 'ok');
});

test('a café without opening hours, like the test cafés, stays open as before', async () => {
  const { app, clock } = createTestApp();
  await send(app, 'GET', `/cafes?latitude=${HERE.latitude}&longitude=${HERE.longitude}`);
  clock.set(Date.parse('2026-11-17T23:00:00Z')); // 01:00 in Helsinki
  assert.deepEqual(await casablanca(app), { isOpen: true, openUntil: '18:00' });
});
