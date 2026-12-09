import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import { deleteUnusedUploads } from '../src/domain/photos.ts';
import { createTestApp, HERE, send, signInCustomer, uploadPhoto } from './helpers.ts';

const MINUTE = 60_000;

type App = ReturnType<typeof createTestApp>['app'];
type Deps = ReturnType<typeof createTestApp>['deps'];

/** An order from Casablanca with two photos. Espresso is sold out there. */
function photoOrder(selfie: string, spot: string, itemId = 'saari-cappuccino') {
  return {
    cafeId: 'saaripaahtimo',
    lines: [{ itemId, quantity: 1 }],
    note: '',
    coordinates: HERE,
    delivery: { kind: 'photos', selfie, spot },
    payment: { methodId: 'card-4242', label: 'Test card' },
  };
}

async function setup() {
  const t = createTestApp();
  await send(t.app, 'GET', `/cafes?latitude=${HERE.latitude}&longitude=${HERE.longitude}`);
  return { ...t, customer: await signInCustomer(t.app) };
}

const order = (app: App, customer: string, body: unknown) =>
  send(app, 'POST', '/orders', body, customer);

const onDisk = (deps: Deps, photo: string) =>
  existsSync(path.join(deps.uploadsDir, path.basename(photo)));

test('an order can only use photos its own customer uploaded', async () => {
  const { app, customer } = await setup();
  const other = await signInCustomer(app, '+358409999999');
  const theirs = photoOrder(await uploadPhoto(app, other), await uploadPhoto(app, other));

  const response = await order(app, customer, theirs);
  assert.equal(response.status, 400);
  assert.equal(((await response.json()) as { field: string }).field, 'delivery.selfie');

  const madeUp = '/uploads/00000000-0000-0000-0000-000000000000.jpg';
  const neverUploaded = await order(app, customer, photoOrder(madeUp, madeUp));
  assert.equal(neverUploaded.status, 400);
});

test('a photo belongs to one order only', async () => {
  const { app, customer } = await setup();
  const body = photoOrder(await uploadPhoto(app, customer), await uploadPhoto(app, customer));
  assert.equal((await order(app, customer, body)).status, 201);
  assert.equal((await order(app, customer, body)).status, 400, 'the same photos again');

  const one = await uploadPhoto(app, customer);
  assert.equal((await order(app, customer, photoOrder(one, one))).status, 400, 'selfie = spot');
});

test('photos of a refused order are deleted after 30 minutes; photos in an order stay', async () => {
  const { app, deps, clock, customer } = await setup();
  const selfie = await uploadPhoto(app, customer);
  const spot = await uploadPhoto(app, customer);
  const refused = await order(app, customer, photoOrder(selfie, spot, 'saari-espresso'));
  assert.equal(refused.status, 409, 'espresso is sold out');

  const usedSelfie = await uploadPhoto(app, customer);
  const usedSpot = await uploadPhoto(app, customer);
  assert.equal((await order(app, customer, photoOrder(usedSelfie, usedSpot))).status, 201);

  clock.advance(29 * MINUTE);
  assert.equal(await deleteUnusedUploads(deps), 0);
  assert.ok(onDisk(deps, selfie));

  clock.advance(2 * MINUTE);
  assert.equal(await deleteUnusedUploads(deps), 2);
  assert.equal(onDisk(deps, selfie), false);
  assert.equal(onDisk(deps, spot), false);
  assert.ok(onDisk(deps, usedSelfie));
  assert.ok(onDisk(deps, usedSpot));
});

test('a new spot photo (E10) must be the customer’s own upload too', async () => {
  const { app, customer } = await setup();
  const created = await order(
    app,
    customer,
    photoOrder(await uploadPhoto(app, customer), await uploadPhoto(app, customer)),
  );
  const { order: placed } = (await created.json()) as { order: { id: string } };
  await send(app, 'POST', `/orders/${placed.id}/confirm`, undefined, customer);

  const other = await signInCustomer(app, '+358409999999');
  const response = await send(
    app,
    'POST',
    `/orders/${placed.id}/spot`,
    { coordinates: HERE, delivery: { kind: 'photo', spot: await uploadPhoto(app, other) } },
    customer,
  );
  assert.equal(response.status, 400);
});

test('SVG uploads are refused: an SVG file can carry scripts', async () => {
  const { app, customer } = await setup();
  const response = await app.request('http://test.local/uploads', {
    method: 'POST',
    headers: { 'Content-Type': 'image/svg+xml', Authorization: `Bearer ${customer}` },
    body: '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
  });
  assert.equal(response.status, 415);
});
