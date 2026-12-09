import path from 'node:path';
import { parseArgs } from 'node:util';

import { loadConfig } from '../src/config.ts';
import { openDb } from '../src/db/open.ts';
import { createInvite, INVITE_LIFETIME_DAYS } from '../src/domain/invites.ts';

/**
 * Creates an invite code for a new café. Send the code to the café's owner: they sign up with
 * it in the seller app, which creates their café (not shown to customers until it goes live).
 *
 *   npm run create-invite -w @shoot/server
 *   npm run create-invite -w @shoot/server -- --days 30
 */
const { values } = parseArgs({ options: { days: { type: 'string' } } });
const days = values.days === undefined ? INVITE_LIFETIME_DAYS : Number(values.days);
if (!Number.isInteger(days) || days < 1 || days > 90) {
  console.error('--days must be a whole number from 1 to 90.');
  process.exit(1);
}

const config = loadConfig(process.env);
const db = openDb(path.join(config.dataDir, 'shoot.db'));
const { code, expiresAt } = createInvite(db, Date.now(), days);
console.log(`Invite code: ${code}`);
console.log(`It works once, until ${expiresAt.slice(0, 10)}.`);
