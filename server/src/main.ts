import { mkdirSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import path from 'node:path';

import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { logger } from 'hono/logger';

import { createApp } from './app.ts';
import { configProblems, loadConfig } from './config.ts';
import { openDb } from './db/open.ts';
import type { Deps } from './deps.ts';
import { abandonUnpaid, expireOverdue } from './domain/orders.ts';
import { deleteUnusedUploads } from './domain/photos.ts';
import { createFakePayments } from './payments/fake.ts';
import { createStripePayments } from './payments/stripe.ts';
import type { Payments } from './payments/types.ts';
import { withFakeCafes } from './payments/with-fake-cafes.ts';
import { createHub } from './realtime/hub.ts';
import { createTracker } from './realtime/tracker.ts';

const config = loadConfig(process.env);
// Refuse to start rather than run wrongly, for example production with fake payments.
const problems = configProblems(config);
if (problems.length > 0) {
  console.error('The server can’t start:');
  for (const problem of problems) console.error(`  - ${problem}`);
  process.exit(1);
}

const uploadsDir = path.join(config.dataDir, 'uploads');
mkdirSync(uploadsDir, { recursive: true });
const mediaDir = path.join(config.dataDir, 'media');
mkdirSync(mediaDir, { recursive: true });

// Stripe when there's a key (STRIPE_SECRET_KEY=sk_test_… in server/.env.local), otherwise
// pretend payments, so the app works before anyone has a Stripe account. In development with
// Stripe, one test café still pays with pretend payments (FAKE_PAYMENTS_CAFE_ID in db/seed.ts).
function choosePayments(): Payments {
  if (!config.stripeSecretKey) return createFakePayments();
  const stripe = createStripePayments(config.stripeSecretKey);
  return config.production ? stripe : withFakeCafes(stripe, createFakePayments());
}
const payments = choosePayments();

const db = openDb(path.join(config.dataDir, 'shoot.db'), {
  seedSellerPassword: config.seedSellerPassword,
});
const deps: Deps = {
  db,
  payments,
  hub: createHub(),
  tracker: createTracker(),
  now: Date.now,
  uploadsDir,
  mediaDir,
  publicDir: config.publicDir,
  config,
};

// The logger prints every request ("GET /cafes 200 3ms"); the app itself stays quiet,
// so tests don't print it.
const app = createApp(deps);
const root = new Hono();
root.use(logger());
root.route('/', app);

/** The computer's addresses on the Wi-Fi, which a phone on the same network can reach. */
function lanAddresses() {
  return Object.values(networkInterfaces())
    .flat()
    .filter((net) => net && net.family === 'IPv4' && !net.internal)
    .map((net) => net?.address);
}

// 0.0.0.0: listen on every network, not only this computer, so your phone can connect.
const server = serve({ fetch: root.fetch, port: config.port, hostname: '0.0.0.0' }, () => {
  console.log(
    `Shoot server on http://localhost:${config.port}${config.production ? ' (production)' : ''}`,
  );
  for (const address of lanAddresses()) {
    console.log(`  from your phone: http://${address}:${config.port}`);
  }
  console.log(`  SMS code: ${config.fixedSmsCode || 'random, printed when sent'}`);
  console.log(
    `  payments: ${
      !config.stripeSecretKey
        ? 'fake (every payment goes through)'
        : config.production
          ? 'Stripe'
          : 'Stripe (BlueBell: fake, for testing)'
    }`,
  );
  if (config.stripeSecretKey && !config.stripePublishableKey) {
    console.log('  ! STRIPE_PUBLISHABLE_KEY is missing: the app can’t show the payment sheet.');
  }
  if (config.seedSellerPassword) {
    console.log(
      `  seller sign-in: seller@shoot.com / ${config.seedSellerPassword} (also seller2@, seller3@)`,
    );
  }
  if (config.devRoutes) {
    console.log('  /dev routes: on (DEV_ROUTES=1), no sign-in needed');
  }
});
app.injectWebSocket(server);

// The timer: every 15 seconds, end paid orders the café didn't accept within 5 minutes
// (the money is released), drop orders that were started but never paid, and delete photos
// that no order took within 30 minutes.
// An accept that arrives late is refused even between two runs (acceptOrder checks the time).
const TIMER_MS = 15_000;
setInterval(() => {
  Promise.all([expireOverdue(deps), abandonUnpaid(deps), deleteUnusedUploads(deps)]).catch(
    (error: unknown) => {
      console.error('The order timer failed', error);
    },
  );
}, TIMER_MS);

// Every 20 seconds, a ping on every live connection: the apps reconnect if it stops coming.
setInterval(() => deps.hub.ping(), 20_000);
