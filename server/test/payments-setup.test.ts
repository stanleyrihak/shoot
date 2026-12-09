import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createTestApp, send, signInSeller } from './helpers.ts';

type Deps = ReturnType<typeof createTestApp>['deps'];

const accountOf = (deps: Deps) =>
  (
    deps.db.prepare("SELECT stripe_account FROM cafes WHERE id = 'saaripaahtimo'").get() as {
      stripe_account: string | null;
    }
  ).stripe_account;

test('a café sets up payments: its own Stripe account, ready to take payments', async () => {
  const { app, deps } = createTestApp();
  const seller = await signInSeller(app);
  const before = await send(app, 'GET', '/seller/payments', undefined, seller);
  assert.deepEqual(await before.json(), { status: 'not_started' });

  const response = await send(app, 'POST', '/seller/payments/onboarding', undefined, seller);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { url: null, status: 'ready' }, 'fake: nothing to fill');
  const account = accountOf(deps);
  assert.match(account ?? '', /^acct_fake_/);

  await send(app, 'POST', '/seller/payments/onboarding', undefined, seller);
  assert.equal(accountOf(deps), account, 'one account per café, however often the seller taps');
});

test('the status follows what Stripe says, every time the seller looks', async () => {
  const { app, deps, payments } = createTestApp();
  const seller = await signInSeller(app);
  await send(app, 'POST', '/seller/payments/onboarding', undefined, seller);

  payments.accounts.set(accountOf(deps) as string, false); // Stripe wants more details
  const pending = await send(app, 'GET', '/seller/payments', undefined, seller);
  assert.deepEqual(await pending.json(), { status: 'pending' });
});

test('Stripe’s form sends the browser back to the seller app', async () => {
  const { app } = createTestApp();
  const done = await send(app, 'GET', '/stripe/onboarding/return');
  assert.equal(done.status, 200);
  assert.match(await done.text(), /shootseller:\/\/payments\?state=done/);
  const expired = await send(app, 'GET', '/stripe/onboarding/refresh');
  assert.match(await expired.text(), /shootseller:\/\/payments\?state=expired/);
});

test('the page goes back to the app’s own address, Expo Go’s too, but nowhere else', async () => {
  const { app } = createTestApp();
  const expoGo = encodeURIComponent('exp://192.168.0.101:8081/--/payments');
  const toExpoGo = await send(app, 'GET', `/stripe/onboarding/return?to=${expoGo}`);
  assert.match(await toExpoGo.text(), /exp:\/\/192\.168\.0\.101:8081\/--\/payments\?state=done/);

  const elsewhere = encodeURIComponent('https://evil.example/login');
  const refused = await (
    await send(app, 'GET', `/stripe/onboarding/return?to=${elsewhere}`)
  ).text();
  assert.doesNotMatch(refused, /evil/);
  assert.match(refused, /shootseller:\/\/payments\?state=done/);
});

test('only a signed-in seller can set up payments', async () => {
  const { app } = createTestApp();
  assert.equal((await send(app, 'POST', '/seller/payments/onboarding')).status, 401);
});
