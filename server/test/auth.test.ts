import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createTestApp, send, signInCustomer, signInSeller } from './helpers.ts';

const PHONE = '+358401234567';
const HOUR = 60 * 60_000;

type App = ReturnType<typeof createTestApp>['app'];

async function verify(app: App, code: string) {
  const response = await send(app, 'POST', '/auth/verify', { phone: PHONE, code });
  const body = (await response.json()) as { error?: string; retryAfterS?: number };
  return { status: response.status, ...body };
}

const askCode = async (app: App, phone = PHONE) =>
  (await send(app, 'POST', '/auth/code', { phone })).status;

test('sign-in creates an account once', async () => {
  const { app } = createTestApp();

  assert.equal((await send(app, 'POST', '/auth/code', { phone: '+358 40 123 4567' })).status, 204);
  const first = await send(app, 'POST', '/auth/verify', { phone: PHONE, code: '123456' });
  assert.equal(first.status, 200);
  const one = (await first.json()) as { token: string; user: { id: string; phone: string } };
  assert.ok(one.token.length > 20);
  assert.equal(one.user.phone, PHONE);

  await send(app, 'POST', '/auth/code', { phone: PHONE });
  const again = (await (
    await send(app, 'POST', '/auth/verify', { phone: PHONE, code: '123456' })
  ).json()) as { user: { id: string } };
  assert.equal(again.user.id, one.user.id);
});

test('wrong code is rejected and counted', async () => {
  const { app } = createTestApp();
  await send(app, 'POST', '/auth/code', { phone: PHONE });

  const wrong = await send(app, 'POST', '/auth/verify', { phone: PHONE, code: '000000' });
  assert.equal(wrong.status, 400);
  assert.equal(((await wrong.json()) as { error: string }).error, 'wrong_code');

  for (let i = 0; i < 4; i++) {
    await send(app, 'POST', '/auth/verify', { phone: PHONE, code: '000000' });
  }
  const locked = await send(app, 'POST', '/auth/verify', { phone: PHONE, code: '123456' });
  assert.equal(locked.status, 400);
  assert.equal(((await locked.json()) as { error: string }).error, 'code_expired');
});

test('a new code doesn’t reset the wrong guesses: 10 per number per hour', async () => {
  const { app, clock } = createTestApp();
  await askCode(app);
  for (let i = 0; i < 5; i++) await verify(app, '000000');

  // Before, a new code started the count over. Now the hour's count goes on.
  await askCode(app);
  for (let i = 0; i < 5; i++) assert.equal((await verify(app, '000000')).error, 'wrong_code');
  const blocked = await verify(app, '123456');
  assert.equal(blocked.status, 429);
  assert.equal(blocked.error, 'too_many_attempts');
  assert.equal(blocked.retryAfterS, 3600);

  // Another new code doesn't help either.
  await askCode(app);
  assert.equal((await verify(app, '123456')).status, 429);

  clock.advance(HOUR);
  await askCode(app);
  assert.equal((await verify(app, '123456')).status, 200);
});

test('at most 5 codes per number per hour', async () => {
  const { app, clock } = createTestApp();
  for (let i = 0; i < 5; i++) assert.equal(await askCode(app), 204);

  const sixth = await send(app, 'POST', '/auth/code', { phone: PHONE });
  assert.equal(sixth.status, 429);
  const body = (await sixth.json()) as { error: string; message: string };
  assert.equal(body.error, 'too_many_codes');
  assert.match(body.message, /Try again in 60 min\.$/);

  assert.equal(await askCode(app, '+358409999999'), 204, 'other numbers have their own limit');
  clock.advance(HOUR);
  assert.equal(await askCode(app), 204);
});

test('signing in starts a fresh hour, so signing in often doesn’t block anyone', async () => {
  const { app } = createTestApp();
  for (let i = 0; i < 5; i++) await askCode(app);
  assert.equal((await verify(app, '123456')).status, 200);
  assert.equal(await askCode(app), 204);
});

test('GET /me needs a token', async () => {
  const { app } = createTestApp();
  const without = await send(app, 'GET', '/me');
  assert.equal(without.status, 401);
  assert.equal(((await without.json()) as { error: string }).error, 'unauthorized');

  await send(app, 'POST', '/auth/code', { phone: PHONE });
  const { token } = (await (
    await send(app, 'POST', '/auth/verify', { phone: PHONE, code: '123456' })
  ).json()) as { token: string };
  const me = await send(app, 'GET', '/me', undefined, token);
  assert.equal(me.status, 200);
  assert.equal(((await me.json()) as { phone: string }).phone, PHONE);
});

test('push token routes are gone', async () => {
  const { app } = createTestApp();
  const customer = await signInCustomer(app);
  const seller = await signInSeller(app);
  const forCustomer = await send(app, 'POST', '/me/push-token', { token: 'x' }, customer);
  const forSeller = await send(app, 'POST', '/seller/push-token', { token: 'x' }, seller);
  assert.equal(forCustomer.status, 404);
  assert.equal(forSeller.status, 404);
});

test('changing to a number another account has is 409 phone_taken and says what to do', async () => {
  const { app } = createTestApp();
  await signInCustomer(app, '+358401111111');
  const token = await signInCustomer(app, '+358402222222');
  await send(app, 'POST', '/auth/code', { phone: '+358401111111' });
  const response = await send(
    app,
    'POST',
    '/me/phone',
    { phone: '+358401111111', code: '123456' },
    token,
  );
  assert.equal(response.status, 409);
  const body = (await response.json()) as { error: string; message: string };
  assert.equal(body.error, 'phone_taken');
  assert.equal(
    body.message,
    'This number already has its own Shoot account. Sign out and sign in with it to use that account.',
  );
});
