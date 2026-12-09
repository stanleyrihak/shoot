import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createInvite } from '../src/domain/invites.ts';
import { createTestApp, HERE, send, signInCustomer, signInSeller, uploadPhoto } from './helpers.ts';

type App = ReturnType<typeof createTestApp>['app'];

const ALWAYS = { opens: '00:00', closes: '24:00' };
const OPEN_ALL_WEEK = {
  mon: ALWAYS,
  tue: ALWAYS,
  wed: ALWAYS,
  thu: ALWAYS,
  fri: ALWAYS,
  sat: ALWAYS,
  sun: ALWAYS,
};

function sendPhoto(app: App, url: string, token: string) {
  return app.request(`http://test.local${url}`, {
    method: 'POST',
    headers: { 'Content-Type': 'image/jpeg', Authorization: `Bearer ${token}` },
    body: new Uint8Array([0xff, 0xd8, 0xff, 0xe0]),
  });
}

/** A café that just signed up with an invite: its id and its owner's token. */
async function newCafe(app: App, deps: ReturnType<typeof createTestApp>['deps']) {
  const { code } = createInvite(deps.db, deps.now());
  const response = await send(app, 'POST', '/seller/auth/sign-up', {
    code,
    email: 'anna@example.com',
    password: 'a long password',
    name: 'Anna',
    cafeName: 'Anna’s Cart',
  });
  const { token, seller } = (await response.json()) as {
    token: string;
    seller: { cafe: { id: string } };
  };
  return { cafeId: seller.cafe.id, owner: token };
}

async function missing(app: App, owner: string) {
  const me = await send(app, 'GET', '/seller/me', undefined, owner);
  return ((await me.json()) as { missingToGoLive: string[] }).missingToGoLive;
}

test('a new café can’t go live empty, and says what it still needs', async () => {
  const { app, deps } = createTestApp();
  const { owner } = await newCafe(app, deps);
  const all = ['phone', 'location', 'image', 'cover', 'openingHours', 'menu', 'payments'];
  assert.deepEqual(await missing(app, owner), all);

  const response = await send(app, 'POST', '/seller/cafe/publish', undefined, owner);
  assert.equal(response.status, 409);
  const body = (await response.json()) as { error: string; message: string; missing: string[] };
  assert.equal(body.error, 'not_ready');
  assert.deepEqual(body.missing, all);
  assert.match(
    body.message,
    /^Add a phone number, .*, a menu item and payment details \(Set up payments\) first\.$/,
  );
});

test('going live asks Stripe again: a café Stripe stopped can’t go live', async () => {
  const { app, deps, payments } = createTestApp();
  const { cafeId, owner } = await newCafe(app, deps);
  await send(app, 'POST', '/seller/payments/onboarding', undefined, owner);
  assert.ok(!(await missing(app, owner)).includes('payments'));

  const { stripe_account: account } = deps.db
    .prepare('SELECT stripe_account FROM cafes WHERE id = ?')
    .get(cafeId) as { stripe_account: string };
  payments.accounts.set(account, false); // Stripe now wants a document
  const response = await send(app, 'POST', '/seller/cafe/publish', undefined, owner);
  assert.ok(((await response.json()) as { missing: string[] }).missing.includes('payments'));
});

test('a café that is already live answers as it is', async () => {
  const { app } = createTestApp();
  const seller = await signInSeller(app);
  const response = await send(app, 'POST', '/seller/cafe/publish', undefined, seller);
  assert.equal(response.status, 200);
  assert.equal(((await response.json()) as { status: string }).status, 'live');
});

test('a new café goes live once it has everything, and customers can order', async () => {
  const { app, deps } = createTestApp();
  const { cafeId, owner } = await newCafe(app, deps);

  await send(
    app,
    'PATCH',
    '/seller/cafe',
    { phone: '+358 40 111 2222', openingHours: OPEN_ALL_WEEK, coordinates: HERE },
    owner,
  );
  await sendPhoto(app, '/seller/cafe/photos/image', owner);
  assert.deepEqual(await missing(app, owner), ['cover', 'menu', 'payments']);
  await sendPhoto(app, '/seller/cafe/photos/cover', owner);
  const created = await send(
    app,
    'POST',
    '/seller/menu-items',
    { name: 'Filter coffee', priceCents: 300, section: 'coffee' },
    owner,
  );
  const { id: itemId } = (await created.json()) as { id: string };
  assert.deepEqual(await missing(app, owner), ['payments']);
  await send(app, 'POST', '/seller/payments/onboarding', undefined, owner);
  assert.deepEqual(await missing(app, owner), []);

  const published = await send(app, 'POST', '/seller/cafe/publish', undefined, owner);
  assert.equal(published.status, 200);
  assert.equal(((await published.json()) as { status: string }).status, 'live');

  const list = await send(
    app,
    'GET',
    `/cafes?latitude=${HERE.latitude}&longitude=${HERE.longitude}`,
  );
  assert.ok(((await list.json()) as { id: string }[]).some((cafe) => cafe.id === cafeId));
  const customer = await signInCustomer(app);
  const order = await send(
    app,
    'POST',
    '/orders',
    {
      cafeId,
      lines: [{ itemId, quantity: 1 }],
      coordinates: HERE,
      delivery: {
        kind: 'photos',
        selfie: await uploadPhoto(app, customer),
        spot: await uploadPhoto(app, customer),
      },
      payment: { methodId: 'card-4242', label: 'Test card' },
    },
    customer,
  );
  assert.equal(order.status, 201);
});
