import path from 'node:path';

/** The server folder, whatever folder the server was started from. */
const SERVER_ROOT = path.resolve(import.meta.dirname, '..');

export type Config = ReturnType<typeof loadConfig>;

/**
 * The test sellers' password when SEED_SELLER_PASSWORD isn't set. It's in the README for
 * everyone to read, so a server with it never goes on the internet (internetProblems).
 */
export const DEFAULT_SEED_SELLER_PASSWORD = '1234';

/** "abc.ngrok-free.dev" becomes "https://abc.ngrok-free.dev"; an empty value stays unset. */
function withHttps(address: string | undefined) {
  const trimmed = address?.trim().replace(/\/+$/, '');
  if (!trimmed) return undefined;
  return trimmed.includes('://') ? trimmed : `https://${trimmed}`;
}

/**
 * Everything the server reads from the environment, in one place, with development defaults.
 * Tests call it with `{}` to get the defaults without whatever is set on the computer.
 */
export function loadConfig(env: Record<string, string | undefined>) {
  const production = env.NODE_ENV === 'production';
  return {
    port: Number(env.PORT ?? 4000),
    /** Where the SQLite file and uploaded photos live. Deleting it resets everything. */
    dataDir: path.resolve(env.DATA_DIR ?? path.join(SERVER_ROOT, 'data')),
    publicDir: path.join(SERVER_ROOT, 'public'),
    /**
     * NODE_ENV=production: a real server. No test sellers, no fixed SMS code, no /dev routes,
     * and it won't start with fake payments (see configProblems).
     */
    production,
    /**
     * Development: every number gets this SMS code, and nothing is texted. An empty value gives
     * random codes, printed in the terminal. Production always uses random codes.
     */
    fixedSmsCode: production ? '' : (env.SMS_CODE ?? '123456'),
    /**
     * Without a key the server uses fake payments. Every payment the app makes goes through;
     * only `methodId: 'card-0002'`, which tests and curl can send, declines.
     */
    stripeSecretKey: env.STRIPE_SECRET_KEY || undefined,
    /** The app needs this one (pk_test_…) to show Stripe's payment sheet. It isn't secret. */
    stripePublishableKey: env.STRIPE_PUBLISHABLE_KEY || undefined,
    /**
     * The /dev routes (sell out an item, move the cafés) need no sign-in, so anyone who can
     * reach the server could use them. They exist only with DEV_ROUTES=1, never in production.
     * Neither app calls them; they're for testing with curl.
     */
    devRoutes: !production && env.DEV_ROUTES === '1',
    /**
     * Development: the password of the test sellers (seller@shoot.com, seller2@…, seller3@…).
     * Every start applies it (db/open.ts), so changing it needs no reset. Production has no
     * test sellers: create real ones with scripts/create-seller.ts.
     */
    seedSellerPassword: production
      ? undefined
      : env.SEED_SELLER_PASSWORD || DEFAULT_SEED_SELLER_PASSWORD,
    /**
     * The fixed HTTPS address for `npm run tunnel` (scripts/tunnel.ts). Not used by the server.
     * "abc.ngrok-free.dev" and "https://abc.ngrok-free.dev" both work.
     */
    tunnelUrl: withHttps(env.TUNNEL_URL),
    /**
     * ON_INTERNET=1: a hosted server anyone can reach (fly.toml sets it). It won't start with
     * the settings internetProblems lists.
     */
    onInternet: env.ON_INTERNET === '1',
  };
}

/**
 * Why the server can't start with this configuration, or an empty list. In production every
 * order must be paid for: with fake payments it would go through without anyone paying.
 */
export function configProblems(config: Config): string[] {
  const problems = config.onInternet ? internetProblems(config) : [];
  if (config.production && !config.stripeSecretKey) {
    problems.push('STRIPE_SECRET_KEY is missing. Production doesn’t run with fake payments.');
  }
  if (config.production && !config.stripePublishableKey) {
    problems.push('STRIPE_PUBLISHABLE_KEY is missing. The app needs it for the payment sheet.');
  }
  return problems;
}

/**
 * Why this server shouldn't be on the internet, or an empty list: anyone who knows the address
 * can reach it, and the address is in the apps. `npm run tunnel` checks before opening the
 * tunnel; a hosted server (ON_INTERNET=1) doesn't start. Settings go in server/.env.local on a
 * laptop, and in `fly secrets set` on Fly.
 */
export function internetProblems(config: Config): string[] {
  const problems: string[] = [];
  const password = config.seedSellerPassword;
  if (password === DEFAULT_SEED_SELLER_PASSWORD) {
    problems.push(
      'The test sellers use the password 1234, which is in the README. Set SEED_SELLER_PASSWORD, then restart the server.',
    );
  } else if (password !== undefined && password.length < 8) {
    problems.push('SEED_SELLER_PASSWORD is shorter than 8 characters. Use a longer one.');
  }
  if (config.devRoutes) {
    problems.push(
      'DEV_ROUTES=1 lets anyone move the cafés or sell out items without signing in. Remove it, then restart the server.',
    );
  }
  return problems;
}
