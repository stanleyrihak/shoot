import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

import { addMissingColumns } from '../src/db/open.ts';
import { createTestApp, HERE, send, signInCustomer } from './helpers.ts';

type Cafe = { id: string; image: string; coordinates: { latitude: number; longitude: number } };

/** Puts Casablanca back into draft, like a café that just signed up, with a menu and a place. */
function makeDraft(deps: ReturnType<typeof createTestApp>['deps']) {
  deps.db.prepare("UPDATE cafes SET status = 'draft' WHERE id = 'saaripaahtimo'").run();
}

test('cafés are placed around the first position', async () => {
  const { app } = createTestApp();
  const response = await send(app, 'GET', '/cafes?latitude=60.45&longitude=22.27');
  assert.equal(response.status, 200);
  const cafes = (await response.json()) as Cafe[];
  assert.equal(cafes.length, 3);
  for (const cafe of cafes) {
    assert.equal(typeof cafe.coordinates.latitude, 'number');
    assert.equal(typeof cafe.coordinates.longitude, 'number');
    assert.match(cafe.image, /^http:\/\//);
  }
});

test('customers don’t see a café in draft, and can’t order from it', async () => {
  const { app, deps } = createTestApp();
  await send(app, 'GET', `/cafes?latitude=${HERE.latitude}&longitude=${HERE.longitude}`);
  makeDraft(deps);

  const list = await send(
    app,
    'GET',
    `/cafes?latitude=${HERE.latitude}&longitude=${HERE.longitude}`,
  );
  const ids = ((await list.json()) as Cafe[]).map((cafe) => cafe.id);
  assert.deepEqual(ids.sort(), ['kampuskuppi', 'torikahvila-ruska']);
  assert.equal((await send(app, 'GET', '/cafes/saaripaahtimo')).status, 404);
  assert.equal((await send(app, 'GET', '/cafes/saaripaahtimo/menu')).status, 404);
  const search = await send(app, 'GET', '/menu-items?cafeIds=saaripaahtimo,kampuskuppi');
  const cafeIds = new Set(((await search.json()) as { cafeId: string }[]).map((i) => i.cafeId));
  assert.deepEqual([...cafeIds], ['kampuskuppi']);

  const customer = await signInCustomer(app);
  const order = await send(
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
  assert.equal(order.status, 404);
  assert.equal(((await order.json()) as { error: string }).error, 'cafe_not_found');
});

test('a column added later reaches an existing database, with its default', () => {
  const db = new DatabaseSync(':memory:');
  db.exec("CREATE TABLE cafes (id TEXT PRIMARY KEY); INSERT INTO cafes VALUES ('old')");
  const column = { table: 'cafes', column: 'status', definition: "TEXT NOT NULL DEFAULT 'live'" };
  addMissingColumns(db, [column]);
  addMissingColumns(db, [column]); // a second start changes nothing
  assert.deepEqual({ ...db.prepare('SELECT * FROM cafes').get() }, { id: 'old', status: 'live' });
});

test('menu of an unknown café is 404', async () => {
  const { app } = createTestApp();
  const response = await send(app, 'GET', '/cafes/nope/menu');
  assert.equal(response.status, 404);
  assert.equal(((await response.json()) as { error: string }).error, 'cafe_not_found');
});

test('spot lookup', async () => {
  const { app } = createTestApp();
  const code = encodeURIComponent('shoot-spot:saari-table-4');

  const found = await send(app, 'GET', `/cafes/saaripaahtimo/spot?code=${code}`);
  assert.equal(found.status, 200);
  assert.equal(((await found.json()) as { label: string }).label, 'Table 4, by the window');

  const other = await send(app, 'GET', `/cafes/kampuskuppi/spot?code=${code}`);
  assert.equal(other.status, 404);
  assert.equal(((await other.json()) as { error: string }).error, 'not_a_spot');
});
