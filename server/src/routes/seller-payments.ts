import { Hono } from 'hono';

import { requireSeller } from '../auth/sessions.ts';
import type { Deps } from '../deps.ts';
import { checkPaymentsReady } from '../domain/cafe-payments.ts';
import { originOf, readJson } from '../request.ts';
import type { CafeRow } from '../views.ts';
import { getCafeRow } from './cafes.ts';

/** Where the seller app opens when Stripe's form is done (its scheme in app.json). */
const SELLER_APP = 'shootseller://payments';

/**
 * The app's own address to come back to, when it sends one: "shootseller://payments" in a
 * real build, "exp://192.168.0.101:8081/--/payments" in Expo Go. Only these schemes: the page
 * must not send people anywhere else. Anything else gives the default.
 */
function appAddress(value: unknown) {
  return typeof value === 'string' && /^(shootseller|exps?):\/\/[^\s"'<>]*$/.test(value)
    ? value
    : SELLER_APP;
}

/**
 * A small page for the browser Stripe's form sends back. The browser isn't signed in to Shoot,
 * so the page changes nothing: it opens the seller app, which checks the status itself (or
 * asks for a new link, when the old one expired). The app's browser closes on that address.
 */
function backToApp(state: 'done' | 'expired', app: string) {
  const url = `${app}${app.includes('?') ? '&' : '?'}state=${state}`;
  return `<!doctype html>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="refresh" content="0; url=${url}">
<title>Shoot</title>
<body style="font-family: system-ui, sans-serif; padding: 2rem; line-height: 1.5">
<p>${state === 'done' ? 'Back to Shoot…' : 'This link has expired. Back to Shoot to get a new one…'}</p>
<p><a href="${url}">Open the Shoot seller app</a></p>
</body>`;
}

/**
 * The café's payments: its own Stripe account, so customers pay the café directly and Stripe
 * pays the café out. The owner fills in their details on Stripe's own form, which the seller
 * app opens in the phone's browser. A café can't go live before Stripe says it's ready.
 */
export function sellerPaymentRoutes(deps: Deps) {
  const { db } = deps;
  const app = new Hono();

  const checkReady = (cafe: CafeRow) => checkPaymentsReady(deps, cafe);

  /** not_started: no Stripe account yet. pending: Stripe still needs details. ready. */
  function status(cafe: CafeRow, ready: boolean) {
    return !cafe.stripe_account ? 'not_started' : ready ? 'ready' : 'pending';
  }

  app.get('/seller/payments', async (c) => {
    const { cafeId } = requireSeller(c, deps);
    const cafe = getCafeRow(db, cafeId);
    return c.json({ status: status(cafe, await checkReady(cafe)) });
  });

  /**
   * "Set up payments" (and "Continue" when Stripe needs more): creates the café's Stripe
   * account the first time, then answers with a fresh link to Stripe's form, `url`. A link
   * works once and only for a few minutes, so the app asks for one on every tap. `url` is
   * null when there's nothing to fill in (fake payments). `returnTo` (optional) is the app's
   * own address, where the browser goes back to when the form is done.
   */
  app.post('/seller/payments/onboarding', async (c) => {
    const { cafeId, email } = requireSeller(c, deps);
    const back = encodeURIComponent(appAddress((await readJson(c)).returnTo));
    let cafe = getCafeRow(db, cafeId);
    if (!cafe.stripe_account) {
      const account = await deps.payments.createAccount({ name: cafe.name, email });
      // Only if no other tap got there first while Stripe answered: one account per café.
      db.prepare('UPDATE cafes SET stripe_account = ? WHERE id = ? AND stripe_account IS NULL').run(
        account,
        cafeId,
      );
      cafe = getCafeRow(db, cafeId);
    }
    const origin = originOf(c);
    const url = await deps.payments.onboardingLink(cafe.stripe_account as string, {
      returnUrl: `${origin}/stripe/onboarding/return?to=${back}`,
      refreshUrl: `${origin}/stripe/onboarding/refresh?to=${back}`,
    });
    return c.json({ url, status: status(cafe, await checkReady(cafe)) });
  });

  app.get('/stripe/onboarding/return', (c) =>
    c.html(backToApp('done', appAddress(c.req.query('to')))),
  );
  app.get('/stripe/onboarding/refresh', (c) =>
    c.html(backToApp('expired', appAddress(c.req.query('to')))),
  );

  return app;
}
