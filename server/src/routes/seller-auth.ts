import { randomBytes, randomUUID } from 'node:crypto';

import { Hono } from 'hono';

import { hashPassword, hashPasswordSync, verifyPassword } from '../auth/passwords.ts';
import { requireSeller } from '../auth/sessions.ts';
import type { Deps } from '../deps.ts';
import { takesPayments } from '../domain/cafe-payments.ts';
import { missingToGoLive } from '../domain/go-live.ts';
import { normalizeInviteCode } from '../domain/invites.ts';
import { HttpError } from '../errors.ts';
import { bearerToken, originOf, readJson } from '../request.ts';
import { type CafeRow, toCafe } from '../views.ts';
import { asEmail, asString, asText } from '../validate.ts';
import { getCafeRow } from './cafes.ts';

// Compared against when the email is unknown, so a wrong email takes as long as a wrong
// password: the response time mustn't reveal which emails have accounts.
const DUMMY_HASH = hashPasswordSync('not a real password');

/** What a café that just signed up starts with. It changes them in the Stand tab. */
const NEW_CAFE = {
  radiusM: 100,
  readyInMin: 10,
  // The café's own money, for bringing the order. Like the test cafés, until it sets its own.
  deliveryFeeCents: 50,
  categories: ['coffee'],
};

/**
 * Seller accounts: sign-up with an invite (a new café), sign-in by email and password.
 * More staff for an existing café come from scripts/create-seller.ts.
 */
export function sellerAuthRoutes(deps: Deps) {
  const { db } = deps;
  const app = new Hono();

  /**
   * The seller and their café. `missingToGoLive` lists what a draft café still needs before
   * it can go live (domain/go-live.ts), for the seller app's checklist; empty once live.
   */
  function sellerJson(staffId: string, origin: string) {
    const staff = db
      .prepare('SELECT id, cafe_id, email, name FROM staff WHERE id = ?')
      .get(staffId) as { id: string; cafe_id: string; email: string; name: string };
    const cafe: CafeRow = getCafeRow(db, staff.cafe_id);
    return {
      id: staff.id,
      name: staff.name,
      email: staff.email,
      cafe: toCafe(cafe, origin, deps.now(), takesPayments(deps, cafe)),
      missingToGoLive: cafe.status === 'live' ? [] : missingToGoLive(db, cafe),
    };
  }

  /** A new session for this staff member: the token the app sends with every request. */
  function startSession(staffId: string) {
    const token = randomBytes(32).toString('base64url');
    db.prepare('INSERT INTO sessions (token, staff_id, created_at) VALUES (?, ?, ?)').run(
      token,
      staffId,
      new Date(deps.now()).toISOString(),
    );
    return token;
  }

  /**
   * A new café signs up with an invite code from Shoot. Creates the café as a draft (not shown
   * to customers until it goes live) and its owner's account, and signs the owner in.
   */
  app.post('/seller/auth/sign-up', async (c) => {
    const body = await readJson(c);
    const code = normalizeInviteCode(asString(body.code, 'code', 20));
    const email = asEmail(body.email);
    const password = asText(body.password, 'password', 8, 200);
    const name = asText(body.name, 'name', 1, 60);
    const cafeName = asText(body.cafeName, 'cafeName', 1, 60);

    // Hashing takes a moment, so it comes first. Everything after it runs without waiting:
    // no other request can use the same code or email in between.
    const passwordHash = await hashPassword(password);
    const now = new Date(deps.now()).toISOString();

    const invite = db
      .prepare('SELECT expires_at AS expiresAt, used_at AS usedAt FROM invites WHERE code = ?')
      .get(code) as { expiresAt: string; usedAt: string | null } | undefined;
    if (!invite || invite.usedAt || invite.expiresAt <= now) {
      throw new HttpError(
        400,
        'invalid_invite',
        'This invite code doesn’t work. Ask Shoot for a new one.',
      );
    }
    if (db.prepare('SELECT 1 FROM staff WHERE email = ?').get(email)) {
      throw new HttpError(
        409,
        'email_taken',
        'There’s already an account with this email. Sign in instead.',
      );
    }

    const cafeId = randomUUID();
    const staffId = randomUUID();
    db.exec('BEGIN');
    try {
      // No photos, phone or selling point yet: the café adds them before it goes live.
      db.prepare(
        `INSERT INTO cafes (id, name, image, cover_image, north_m, east_m, radius_m, open_until,
           ready_in_min, delivery_fee_cents, categories, phone, status)
         VALUES (?, ?, '', '', 0, 0, ?, '', ?, ?, ?, '', 'draft')`,
      ).run(
        cafeId,
        cafeName,
        NEW_CAFE.radiusM,
        NEW_CAFE.readyInMin,
        NEW_CAFE.deliveryFeeCents,
        JSON.stringify(NEW_CAFE.categories),
      );
      db.prepare(
        'INSERT INTO staff (id, cafe_id, email, name, password_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      ).run(staffId, cafeId, email, name, passwordHash, now);
      db.prepare('UPDATE invites SET used_at = ?, cafe_id = ? WHERE code = ?').run(
        now,
        cafeId,
        code,
      );
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }

    return c.json({ token: startSession(staffId), seller: sellerJson(staffId, originOf(c)) }, 201);
  });

  app.post('/seller/auth/sign-in', async (c) => {
    const body = await readJson(c);
    const email = asString(body.email, 'email', 200).trim().toLowerCase();
    const password = asString(body.password, 'password', 200);

    const staff = db.prepare('SELECT id, password_hash FROM staff WHERE email = ?').get(email) as
      { id: string; password_hash: string } | undefined;
    const ok = await verifyPassword(password, staff?.password_hash ?? DUMMY_HASH);
    if (!staff || !ok) {
      // The same answer for both cases, again so nobody can find out which emails exist.
      throw new HttpError(401, 'wrong_credentials', 'Wrong email or password.');
    }

    return c.json({ token: startSession(staff.id), seller: sellerJson(staff.id, originOf(c)) });
  });

  app.post('/seller/auth/sign-out', (c) => {
    requireSeller(c, deps);
    db.prepare('DELETE FROM sessions WHERE token = ?').run(bearerToken(c));
    return c.body(null, 204);
  });

  app.get('/seller/me', (c) => c.json(sellerJson(requireSeller(c, deps).staffId, originOf(c))));

  return app;
}
