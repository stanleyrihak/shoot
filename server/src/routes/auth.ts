import { randomBytes, randomInt, randomUUID } from 'node:crypto';

import { Hono } from 'hono';

import { requireUser } from '../auth/sessions.ts';
import type { Deps } from '../deps.ts';
import { HttpError } from '../errors.ts';
import { bearerToken, readJson } from '../request.ts';
import { asPhone, asString } from '../validate.ts';

const CODE_LIFETIME_MS = 10 * 60_000;
/** Wrong guesses for one code before it stops working. */
const MAX_ATTEMPTS = 5;

/**
 * Limits per phone number for an hour: codes sent and wrong guesses. Without them, asking for
 * a new code would start the guessing over, and a script could try all million codes in a few
 * hours (and, with a real SMS service, run up the bill). Signing in starts a fresh hour.
 */
const LIMIT_WINDOW_MS = 60 * 60_000;
const MAX_CODES_PER_WINDOW = 5;
const MAX_WRONG_PER_WINDOW = 10;

type Limits = { windowEndsAt: number; codesSent: number; wrongGuesses: number };

/** Customer sign-in by phone number and SMS code, and the customer's own account. */
export function authRoutes(deps: Deps) {
  const { db } = deps;
  const app = new Hono();

  /** The number's limits for the current hour; a new hour starts with nothing counted. */
  function limitsFor(phone: string): Limits {
    const row = db
      .prepare(
        `SELECT window_ends_at AS windowEndsAt, codes_sent AS codesSent,
           wrong_guesses AS wrongGuesses
         FROM sms_limits WHERE phone = ?`,
      )
      .get(phone) as Limits | undefined;
    if (row && row.windowEndsAt > deps.now()) return { ...row };
    return { windowEndsAt: deps.now() + LIMIT_WINDOW_MS, codesSent: 0, wrongGuesses: 0 };
  }

  function saveLimits(phone: string, limits: Limits) {
    db.prepare(
      `INSERT INTO sms_limits (phone, window_ends_at, codes_sent, wrong_guesses)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(phone) DO UPDATE SET window_ends_at = excluded.window_ends_at,
         codes_sent = excluded.codes_sent, wrong_guesses = excluded.wrong_guesses`,
    ).run(phone, limits.windowEndsAt, limits.codesSent, limits.wrongGuesses);
  }

  /** 429 Too Many Requests, saying how long to wait. */
  function tooMany(code: string, what: string, limits: Limits): never {
    const retryAfterS = Math.ceil((limits.windowEndsAt - deps.now()) / 1000);
    const minutes = Math.ceil(retryAfterS / 60);
    throw new HttpError(429, code, `${what} Try again in ${minutes} min.`, { retryAfterS });
  }

  /** Saves a new code for the number and "texts" it (prints it in the terminal). */
  function sendCode(phone: string) {
    const limits = limitsFor(phone);
    if (limits.codesSent >= MAX_CODES_PER_WINDOW) {
      tooMany('too_many_codes', 'That’s a lot of codes for one number.', limits);
    }
    saveLimits(phone, { ...limits, codesSent: limits.codesSent + 1 });

    const code = deps.config.fixedSmsCode || String(randomInt(0, 1_000_000)).padStart(6, '0');
    db.prepare(
      `INSERT INTO login_codes (phone, code, expires_at, attempts) VALUES (?, ?, ?, 0)
       ON CONFLICT(phone) DO UPDATE SET code = excluded.code, expires_at = excluded.expires_at,
         attempts = 0`,
    ).run(phone, code, deps.now() + CODE_LIFETIME_MS);
    if (!deps.config.fixedSmsCode) console.log(`[sms] Code for ${phone}: ${code}`);
  }

  /** Checks a code and uses it up. Throws if it's wrong, old, or guessed too many times. */
  function useCode(phone: string, code: string) {
    const limits = limitsFor(phone);
    if (limits.wrongGuesses >= MAX_WRONG_PER_WINDOW) {
      tooMany('too_many_attempts', 'Too many wrong codes for this number.', limits);
    }
    const row = db
      .prepare('SELECT code, expires_at AS expiresAt, attempts FROM login_codes WHERE phone = ?')
      .get(phone) as { code: string; expiresAt: number; attempts: number } | undefined;

    if (!row || row.expiresAt < deps.now() || row.attempts >= MAX_ATTEMPTS) {
      throw new HttpError(400, 'code_expired', 'This code has expired. Ask for a new one.');
    }
    if (row.code !== code) {
      // Counted for this code and for the hour: a new code doesn't wipe the hour's count.
      db.prepare('UPDATE login_codes SET attempts = attempts + 1 WHERE phone = ?').run(phone);
      saveLimits(phone, { ...limits, wrongGuesses: limits.wrongGuesses + 1 });
      throw new HttpError(400, 'wrong_code', 'That code isn’t right. Check the SMS and try again.');
    }
    db.prepare('DELETE FROM login_codes WHERE phone = ?').run(phone);
    // The right code proves the number is theirs: their next sign-in starts a fresh hour.
    db.prepare('DELETE FROM sms_limits WHERE phone = ?').run(phone);
  }

  /** 1.2: "Send code". Works the same for new and existing users. */
  app.post('/auth/code', async (c) => {
    const body = await readJson(c);
    sendCode(asPhone(body.phone));
    return c.body(null, 204);
  });

  /** 1.3: "Verify". Signs in, and creates the account the first time. */
  app.post('/auth/verify', async (c) => {
    const body = await readJson(c);
    const phone = asPhone(body.phone);
    useCode(phone, asString(body.code, 'code', 10));

    const now = new Date(deps.now()).toISOString();
    db.prepare(
      'INSERT INTO users (id, phone, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING',
    ).run(randomUUID(), phone, now);
    const user = db
      .prepare('SELECT id, phone, created_at AS createdAt FROM users WHERE phone = ?')
      .get(phone) as { id: string; phone: string; createdAt: string };

    // 32 random bytes: impossible to guess. The app keeps it and sends it with every request.
    const token = randomBytes(32).toString('base64url');
    db.prepare('INSERT INTO sessions (token, user_id, created_at) VALUES (?, ?, ?)').run(
      token,
      user.id,
      now,
    );
    return c.json({ token, user: { ...user } });
  });

  app.post('/auth/sign-out', (c) => {
    requireUser(c, deps);
    db.prepare('DELETE FROM sessions WHERE token = ?').run(bearerToken(c));
    return c.body(null, 204);
  });

  app.get('/me', (c) => c.json(requireUser(c, deps)));

  /**
   * Change the phone number (Profile). First POST /auth/code with the new number, then this
   * with the code, which proves the user owns the new number.
   */
  app.post('/me/phone', async (c) => {
    const user = requireUser(c, deps);
    const body = await readJson(c);
    const phone = asPhone(body.phone);

    const taken = db
      .prepare('SELECT id FROM users WHERE phone = ? AND id != ?')
      .get(phone, user.id);
    if (taken) {
      throw new HttpError(
        409,
        'phone_taken',
        'This number already has its own Shoot account. Sign out and sign in with it to use that account.',
      );
    }
    useCode(phone, asString(body.code, 'code', 10));
    db.prepare('UPDATE users SET phone = ? WHERE id = ?').run(phone, user.id);
    return c.json({ ...user, phone });
  });

  /**
   * Delete the account (Apple requires this in apps that let you sign up). Sessions go with it.
   * Orders stay without a user or a number, because the café needs them for its accounts.
   */
  app.delete('/me', (c) => {
    const user = requireUser(c, deps);
    // The café's copies of past orders keep the items and the amount, not the number.
    db.prepare("UPDATE orders SET customer_phone = '' WHERE user_id = ?").run(user.id);
    db.prepare('DELETE FROM users WHERE id = ?').run(user.id);
    return c.body(null, 204);
  });

  return app;
}
