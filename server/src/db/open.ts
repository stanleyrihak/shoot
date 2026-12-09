import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { hashPasswordSync, verifyPasswordSync } from '../auth/passwords.ts';
import { ADDED_COLUMNS, SCHEMA } from './schema.ts';
import { SEED_CAFES, SEED_MENU, SEED_SPOTS } from './seed.ts';

// Hashing takes a moment on purpose, and tests open a fresh database each time. So the test
// sellers share one hash per password, made once per run. Real accounts get their own salt.
const seedHashes = new Map<string, string>();

type OpenOptions = {
  /**
   * The test sellers' password (development). Without it, no test sellers are created or
   * changed: production, and the create-seller script.
   */
  seedSellerPassword?: string;
};

/**
 * Opens (or creates) the database and fills an empty one with the test cafés.
 * `':memory:'` gives a fresh database that disappears when the process ends: what tests use.
 *
 * Node's built-in SQLite driver is synchronous: each query finishes before the next line
 * runs. Node handles one request at a time between `await`s, so two writes never interleave.
 */
export function openDb(file: string, { seedSellerPassword }: OpenOptions = {}): DatabaseSync {
  if (file !== ':memory:') {
    mkdirSync(path.dirname(file), { recursive: true });
  }
  const db = new DatabaseSync(file);
  db.exec(SCHEMA);
  addMissingColumns(db, ADDED_COLUMNS);
  seed(db);
  if (seedSellerPassword) ensureSeedSellers(db, seedSellerPassword);
  return db;
}

/** Adds each column its table doesn't have yet, with its default for the existing rows. */
export function addMissingColumns(db: DatabaseSync, columns: typeof ADDED_COLUMNS) {
  for (const { table, column, definition } of columns) {
    const existing = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
    if (existing.some((row) => row.name === column)) continue;
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

/**
 * One test seller per test café (seller@shoot.com, seller2@…, seller3@…), with `password`.
 * A missing one is created, and one with another password gets this one. So changing
 * SEED_SELLER_PASSWORD takes effect on the next start, without deleting the database.
 */
function ensureSeedSellers(db: DatabaseSync, password: string) {
  const find = db.prepare('SELECT id, password_hash AS hash FROM staff WHERE email = ?');
  const insert = db.prepare(
    'INSERT INTO staff (id, cafe_id, email, name, password_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)',
  );
  const update = db.prepare('UPDATE staff SET password_hash = ? WHERE id = ?');

  for (const cafe of SEED_CAFES) {
    const row = find.get(cafe.sellerEmail) as { id: string; hash: string } | undefined;
    if (row && verifyPasswordSync(password, row.hash)) continue;

    let hash = seedHashes.get(password);
    if (!hash) {
      hash = hashPasswordSync(password);
      seedHashes.set(password, hash);
    }
    if (row) {
      update.run(hash, row.id);
    } else {
      insert.run(
        randomUUID(),
        cafe.id,
        cafe.sellerEmail,
        `${cafe.name} seller`,
        hash,
        new Date().toISOString(),
      );
    }
  }
}

/** Runs once, on an empty database. Later starts keep your changes. */
function seed(db: DatabaseSync) {
  const { count } = db.prepare('SELECT COUNT(*) AS count FROM cafes').get() as { count: number };
  if (count > 0) return;

  const insertCafe = db.prepare(`
    INSERT INTO cafes (id, name, image, cover_image, north_m, east_m, radius_m, open_until,
      ready_in_min, delivery_fee_cents, categories, phone)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertItem = db.prepare(`
    INSERT INTO menu_items (id, cafe_id, position, name, description, price_cents, image,
      section, sold_out)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertSpot = db.prepare('INSERT INTO spots (id, cafe_id, label, code) VALUES (?, ?, ?, ?)');

  db.exec('BEGIN');
  for (const cafe of SEED_CAFES) {
    insertCafe.run(
      cafe.id,
      cafe.name,
      cafe.image,
      cafe.coverImage,
      cafe.offset.northM,
      cafe.offset.eastM,
      cafe.radiusM,
      cafe.openUntil,
      cafe.readyInMin,
      cafe.deliveryFeeCents,
      JSON.stringify(cafe.categories),
      cafe.phone,
    );
  }
  SEED_MENU.forEach((item, position) => {
    insertItem.run(
      item.id,
      item.cafeId,
      position,
      item.name,
      item.description,
      item.priceCents,
      item.image ?? null,
      item.section,
      item.soldOut ? 1 : 0,
    );
  });
  for (const spot of SEED_SPOTS) {
    insertSpot.run(spot.id, spot.cafeId, spot.label, spot.code);
  }
  db.exec('COMMIT');
}
