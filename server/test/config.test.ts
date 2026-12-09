import assert from 'node:assert/strict';
import { test } from 'node:test';

import { configProblems, internetProblems, loadConfig } from '../src/config.ts';
import { createTestApp, HERE, send } from './helpers.ts';

test('config says fake without a Stripe key', async () => {
  const { app } = createTestApp();
  const response = await send(app, 'GET', '/config');
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { payments: 'fake', stripePublishableKey: null });
});

test('config gives the publishable key with Stripe', async () => {
  const { app } = createTestApp({
    STRIPE_SECRET_KEY: 'sk_test_x',
    STRIPE_PUBLISHABLE_KEY: 'pk_test_y',
  });
  const response = await send(app, 'GET', '/config');
  assert.deepEqual(await response.json(), {
    payments: 'stripe',
    stripePublishableKey: 'pk_test_y',
  });
});

test('config says stripe with a null key when only the secret key is set', async () => {
  const { app } = createTestApp({ STRIPE_SECRET_KEY: 'sk_test_x' });
  const response = await send(app, 'GET', '/config');
  assert.deepEqual(await response.json(), { payments: 'stripe', stripePublishableKey: null });
});

test('the /dev routes exist only with DEV_ROUTES=1, and never in production', async () => {
  const anchor = async (env: Record<string, string>) =>
    (await send(createTestApp(env).app, 'POST', '/dev/anchor', { coordinates: HERE })).status;
  assert.equal(await anchor({}), 404);
  assert.equal(await anchor({ DEV_ROUTES: '1' }), 204);
  assert.equal(await anchor({ DEV_ROUTES: '1', NODE_ENV: 'production' }), 404);
});

test('production won’t start with fake payments', () => {
  assert.deepEqual(configProblems(loadConfig({})), []);
  const problems = configProblems(loadConfig({ NODE_ENV: 'production' }));
  assert.equal(problems.length, 2);
  assert.match(problems[0] ?? '', /STRIPE_SECRET_KEY/);
  const withKeys = loadConfig({
    NODE_ENV: 'production',
    STRIPE_SECRET_KEY: 'sk_test_x',
    STRIPE_PUBLISHABLE_KEY: 'pk_test_y',
  });
  assert.deepEqual(configProblems(withKeys), []);
});

test('production ignores the fixed SMS code and has no test sellers', () => {
  const config = loadConfig({
    NODE_ENV: 'production',
    SMS_CODE: '123456',
    SEED_SELLER_PASSWORD: 'a long password',
  });
  assert.equal(config.fixedSmsCode, '');
  assert.equal(config.seedSellerPassword, undefined);
});

test('the tunnel won’t open with the README’s seller password or DEV_ROUTES', () => {
  assert.match(internetProblems(loadConfig({}))[0] ?? '', /1234/);
  assert.match(
    internetProblems(loadConfig({ SEED_SELLER_PASSWORD: 'short' }))[0] ?? '',
    /8 characters/,
  );
  const devRoutes = loadConfig({ SEED_SELLER_PASSWORD: 'a long password', DEV_ROUTES: '1' });
  assert.match(internetProblems(devRoutes)[0] ?? '', /DEV_ROUTES/);
  assert.deepEqual(internetProblems(loadConfig({ SEED_SELLER_PASSWORD: 'a long password' })), []);
});

test('a hosted server (ON_INTERNET=1) won’t start with the README’s seller password', () => {
  assert.match(configProblems(loadConfig({ ON_INTERNET: '1' }))[0] ?? '', /1234/);
  const safe = loadConfig({ ON_INTERNET: '1', SEED_SELLER_PASSWORD: 'a long password' });
  assert.deepEqual(configProblems(safe), []);
  // On the laptop, the Wi-Fi at home is fine with 1234.
  assert.deepEqual(configProblems(loadConfig({})), []);
});

test('the tunnel address gets https:// when it has none, and no trailing slash', () => {
  const https = 'https://abc.ngrok-free.dev';
  assert.equal(loadConfig({ TUNNEL_URL: 'abc.ngrok-free.dev' }).tunnelUrl, https);
  assert.equal(loadConfig({ TUNNEL_URL: 'https://abc.ngrok-free.dev/' }).tunnelUrl, https);
  assert.equal(loadConfig({ TUNNEL_URL: ' ' }).tunnelUrl, undefined);
  assert.equal(loadConfig({}).tunnelUrl, undefined);
});
