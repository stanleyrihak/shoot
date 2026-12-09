import assert from 'node:assert/strict';
import { test } from 'node:test';

import { loadConfig } from '../src/config.ts';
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

test('the tunnel address gets https:// when it has none, and no trailing slash', () => {
  const https = 'https://abc.ngrok-free.dev';
  assert.equal(loadConfig({ TUNNEL_URL: 'abc.ngrok-free.dev' }).tunnelUrl, https);
  assert.equal(loadConfig({ TUNNEL_URL: 'https://abc.ngrok-free.dev/' }).tunnelUrl, https);
  assert.equal(loadConfig({ TUNNEL_URL: ' ' }).tunnelUrl, undefined);
  assert.equal(loadConfig({}).tunnelUrl, undefined);
});
