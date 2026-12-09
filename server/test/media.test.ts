import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createTestApp, HERE, send, signInSeller } from './helpers.ts';

type App = ReturnType<typeof createTestApp>['app'];

/** Sends a photo as the raw body, the way the app uploads one. */
function sendPhoto(app: App, url: string, token: string, type = 'image/jpeg') {
  return app.request(`http://test.local${url}`, {
    method: 'POST',
    headers: { 'Content-Type': type, Authorization: `Bearer ${token}` },
    body: new Uint8Array([0xff, 0xd8, 0xff, 0xe0]),
  });
}

async function setup() {
  const t = createTestApp();
  await send(t.app, 'GET', `/cafes?latitude=${HERE.latitude}&longitude=${HERE.longitude}`);
  return { ...t, seller: await signInSeller(t.app) };
}

const pathOf = (url: string) => new URL(url).pathname;

test('a seller sets the café’s photos; customers see them, and the old one still opens', async () => {
  const { app, seller } = await setup();
  const first = await sendPhoto(app, '/seller/cafe/photos/image', seller);
  assert.equal(first.status, 200);
  const { image: firstImage } = (await first.json()) as { image: string };
  assert.match(pathOf(firstImage), /^\/media\/[0-9a-f-]{36}\.jpg$/);

  await sendPhoto(app, '/seller/cafe/photos/cover', seller);
  await sendPhoto(app, '/seller/cafe/photos/image', seller);
  const cafe = (await (await send(app, 'GET', '/cafes/saaripaahtimo')).json()) as {
    image: string;
    coverImage: string;
  };
  assert.notEqual(cafe.image, firstImage);
  assert.match(pathOf(cafe.coverImage), /^\/media\//);

  const old = await send(app, 'GET', pathOf(firstImage));
  assert.equal(old.status, 200, 'past orders still show the old photo');
  assert.equal(old.headers.get('content-type'), 'image/jpeg');
});

test('a menu item gets a photo; another café’s item is 404', async () => {
  const { app, seller } = await setup();
  const response = await sendPhoto(app, '/seller/menu-items/saari-green-tea/photo', seller);
  assert.equal(response.status, 200);
  const { image } = (await response.json()) as { image: string };
  assert.match(pathOf(image), /^\/media\//);

  const other = await sendPhoto(app, '/seller/menu-items/kampus-soup/photo', seller);
  assert.equal(other.status, 404);
});

test('only JPEG or PNG, and only for the café’s own photo kinds', async () => {
  const { app, seller } = await setup();
  assert.equal(
    (await sendPhoto(app, '/seller/cafe/photos/image', seller, 'image/svg+xml')).status,
    415,
  );
  assert.equal((await sendPhoto(app, '/seller/cafe/photos/logo', seller)).status, 400);
  assert.equal((await sendPhoto(app, '/seller/cafe/photos/image', 'not-a-token')).status, 401);
});
