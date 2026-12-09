import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createInvite } from '../src/domain/invites.ts';
import { createTestApp, HERE, send } from './helpers.ts';

const DAY = 24 * 60 * 60_000;

type App = ReturnType<typeof createTestApp>['app'];
type Seller = { cafe: { id: string; name: string; status: string; image: string } };

function signUp(app: App, code: string, email = 'anna@example.com') {
  return send(app, 'POST', '/seller/auth/sign-up', {
    code,
    email,
    password: 'a long password',
    name: 'Anna',
    cafeName: 'Anna’s Coffee Cart',
  });
}

test('a café signs up with an invite: a draft café and its owner, signed in', async () => {
  const { app, deps } = createTestApp();
  const { code } = createInvite(deps.db, deps.now());

  const response = await signUp(app, code);
  assert.equal(response.status, 201);
  const { token, seller } = (await response.json()) as { token: string; seller: Seller };
  assert.equal(seller.cafe.name, 'Anna’s Coffee Cart');
  assert.equal(seller.cafe.status, 'draft');
  assert.equal(seller.cafe.image, '', 'no photo yet');

  assert.equal((await send(app, 'GET', '/seller/me', undefined, token)).status, 200);
  const signIn = await send(app, 'POST', '/seller/auth/sign-in', {
    email: 'Anna@Example.com',
    password: 'a long password',
  });
  assert.equal(signIn.status, 200);

  const list = await send(
    app,
    'GET',
    `/cafes?latitude=${HERE.latitude}&longitude=${HERE.longitude}`,
  );
  const ids = ((await list.json()) as { id: string }[]).map((cafe) => cafe.id);
  assert.ok(!ids.includes(seller.cafe.id), 'customers don’t see a draft café');
});

test('an invite works once, and not after it expires', async () => {
  const { app, deps, clock } = createTestApp();
  const { code } = createInvite(deps.db, deps.now(), 7);
  assert.equal((await signUp(app, code)).status, 201);

  const again = await signUp(app, code, 'someone@example.com');
  assert.equal(again.status, 400);
  assert.equal(((await again.json()) as { error: string }).error, 'invalid_invite');

  const late = createInvite(deps.db, deps.now(), 7);
  clock.advance(7 * DAY);
  assert.equal((await signUp(app, late.code, 'late@example.com')).status, 400);
  assert.equal((await signUp(app, 'NOPE-NOPE', 'nobody@example.com')).status, 400);
});

test('the code can be typed in lower case, with spaces or without the dash', async () => {
  const { app, deps } = createTestApp();
  const { code } = createInvite(deps.db, deps.now());
  assert.match(code, /^[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}$/);
  const typed = ` ${code.replace('-', ' ').toLowerCase()} `;
  assert.equal((await signUp(app, typed)).status, 201);
});

test('an email that already has an account is 409, and the invite stays unused', async () => {
  const { app, deps } = createTestApp();
  const { code } = createInvite(deps.db, deps.now());
  const taken = await signUp(app, code, 'seller@shoot.com');
  assert.equal(taken.status, 409);
  assert.equal(((await taken.json()) as { error: string }).error, 'email_taken');
  assert.equal((await signUp(app, code, 'new@example.com')).status, 201);
});

test('a short password or a bad email is 400, and nothing is created', async () => {
  const { app, deps } = createTestApp();
  const { code } = createInvite(deps.db, deps.now());
  const short = await send(app, 'POST', '/seller/auth/sign-up', {
    code,
    email: 'anna@example.com',
    password: 'short',
    name: 'Anna',
    cafeName: 'Cart',
  });
  assert.equal(short.status, 400);
  assert.equal(((await short.json()) as { field: string }).field, 'password');
  const badEmail = await signUp(app, code, 'not an email');
  assert.equal(((await badEmail.json()) as { field: string }).field, 'email');
  assert.equal((await signUp(app, code)).status, 201, 'the invite still works');
});
