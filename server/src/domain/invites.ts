import { randomInt } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';

// Invites for new cafés. Shoot decides which cafés sell through it: Stripe holds a platform
// responsible for the businesses it brings in. Shoot creates a code (scripts/create-invite.ts)
// and sends it to the café owner, who signs up with it in the seller app. A code works once.

/** No 0/O or 1/I/L: the code is read from a message and typed on a phone. */
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const INVITE_LIFETIME_DAYS = 14;

/** "ABCD-EFGH": 31^8, about 850 billion codes, so guessing one isn't practical. */
function newCode() {
  const letters = Array.from({ length: 8 }, () => ALPHABET[randomInt(ALPHABET.length)]);
  return `${letters.slice(0, 4).join('')}-${letters.slice(4).join('')}`;
}

/** Creates a code that works once, for `days` days from `now`. */
export function createInvite(db: DatabaseSync, now: number, days = INVITE_LIFETIME_DAYS) {
  const code = newCode();
  const expiresAt = new Date(now + days * 24 * 60 * 60_000).toISOString();
  db.prepare('INSERT INTO invites (code, created_at, expires_at) VALUES (?, ?, ?)').run(
    code,
    new Date(now).toISOString(),
    expiresAt,
  );
  return { code, expiresAt };
}

/** " abcd efgh" or "ABCDEFGH" becomes "ABCD-EFGH", the way it's stored. */
export function normalizeInviteCode(text: string) {
  const letters = text.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return letters.length === 8 ? `${letters.slice(0, 4)}-${letters.slice(4)}` : letters;
}
