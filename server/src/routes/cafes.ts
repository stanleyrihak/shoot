import type { DatabaseSync } from 'node:sqlite';

import { Hono } from 'hono';

import { SEED_CAFES } from '../db/seed.ts';
import type { Deps } from '../deps.ts';
import { takesPayments } from '../domain/cafe-payments.ts';
import { HttpError } from '../errors.ts';
import { type Coordinates, moveBy } from '../geo.ts';
import { originOf } from '../request.ts';
import { type CafeRow, type MenuItemRow, toCafe, toMenuItem } from '../views.ts';

/** The test cafés (db/seed.ts), as an SQL list: "id IN (…)" with these as its values. */
const TEST_CAFE_IDS = SEED_CAFES.map((cafe) => cafe.id);
const IN_TEST_CAFES = `id IN (${TEST_CAFE_IDS.map(() => '?').join(', ')})`;

/**
 * Test data only: the test cafés have no real address. The first time someone asks for
 * cafés, they are placed around that position (each at its seeded offset) and saved. So the
 * app works wherever you test it, and walking away really changes the distance.
 * POST /dev/anchor moves them again. Real cafés are never moved: their selling point is the
 * one they set with "Sell from here".
 */
export function placeCafesAround(db: DatabaseSync, anchor: Coordinates) {
  const rows = db
    .prepare(`SELECT id, north_m, east_m FROM cafes WHERE ${IN_TEST_CAFES}`)
    .all(...TEST_CAFE_IDS) as {
    id: string;
    north_m: number;
    east_m: number;
  }[];
  const update = db.prepare('UPDATE cafes SET latitude = ?, longitude = ? WHERE id = ?');
  for (const row of rows) {
    const { latitude, longitude } = moveBy(anchor, row.north_m, row.east_m);
    update.run(latitude, longitude, row.id);
  }
}

export function getCafeRow(db: DatabaseSync, id: string): CafeRow {
  const row = db.prepare('SELECT * FROM cafes WHERE id = ?').get(id) as CafeRow | undefined;
  if (!row) {
    throw new HttpError(404, 'cafe_not_found', 'There is no café with this id.');
  }
  return row;
}

/**
 * A café as customers may see it: live. A café that is still setting up (draft) answers
 * 404 like an unknown one, so nobody can browse or order from it before it's ready.
 */
export function getLiveCafeRow(db: DatabaseSync, id: string): CafeRow {
  const row = getCafeRow(db, id);
  if (row.status !== 'live') {
    throw new HttpError(404, 'cafe_not_found', 'There is no café with this id.');
  }
  return row;
}

/** Cafés, menus and spot codes. Public: browsing doesn't need an account. */
export function cafeRoutes(deps: Deps) {
  const { db } = deps;
  const app = new Hono();

  /** Cafés near a position. The app works out distance and "in range" for the list. */
  app.get('/cafes', (c) => {
    const latitude = Number(c.req.query('latitude'));
    const longitude = Number(c.req.query('longitude'));
    if (
      c.req.query('latitude') === undefined ||
      Number.isNaN(latitude) ||
      Number.isNaN(longitude)
    ) {
      throw new HttpError(400, 'invalid_field', 'Send ?latitude=…&longitude=…', {
        field: 'latitude',
      });
    }

    // A real café without a selling point yet doesn't count: it's placed by its seller.
    const unplaced = db
      .prepare(`SELECT 1 FROM cafes WHERE latitude IS NULL AND ${IN_TEST_CAFES} LIMIT 1`)
      .get(...TEST_CAFE_IDS);
    if (unplaced) placeCafesAround(db, { latitude, longitude });

    // Live cafés with a selling point only. A real server would also only return cafés within
    // a few kilometres (a geo index does that).
    const rows = db
      .prepare("SELECT * FROM cafes WHERE status = 'live' AND latitude IS NOT NULL ORDER BY name")
      .all() as CafeRow[];
    return c.json(
      rows.map((row) => toCafe(row, originOf(c), deps.now(), takesPayments(deps, row))),
    );
  });

  app.get('/cafes/:id', (c) => {
    const row = getLiveCafeRow(db, c.req.param('id'));
    return c.json(toCafe(row, originOf(c), deps.now(), takesPayments(deps, row)));
  });

  app.get('/cafes/:id/menu', (c) => {
    const id = c.req.param('id');
    getLiveCafeRow(db, id);
    const rows = db
      .prepare('SELECT * FROM menu_items WHERE cafe_id = ? ORDER BY position')
      .all(id) as MenuItemRow[];
    return c.json(rows.map((row) => toMenuItem(row, originOf(c))));
  });

  /** Products of several cafés at once, for search on Home: ?cafeIds=a,b,c */
  app.get('/menu-items', (c) => {
    const ids = (c.req.query('cafeIds') ?? '').split(',').filter(Boolean).slice(0, 50);
    if (ids.length === 0) return c.json([]);
    const placeholders = ids.map(() => '?').join(', ');
    const rows = db
      .prepare(
        `SELECT menu_items.* FROM menu_items JOIN cafes ON cafes.id = menu_items.cafe_id
         WHERE cafe_id IN (${placeholders}) AND cafes.status = 'live'
         ORDER BY cafe_id, position`,
      )
      .all(...ids) as MenuItemRow[];
    return c.json(rows.map((row) => toMenuItem(row, originOf(c))));
  });

  /** 2.6: which spot a scanned QR code belongs to. 404 means E5 "This code doesn't work here". */
  app.get('/cafes/:id/spot', (c) => {
    const spot = db
      .prepare(
        'SELECT id, cafe_id AS cafeId, label, code FROM spots WHERE cafe_id = ? AND code = ?',
      )
      .get(c.req.param('id'), c.req.query('code') ?? '');
    if (!spot) {
      throw new HttpError(404, 'not_a_spot', 'This code isn’t a spot of this café.');
    }
    return c.json({ ...spot });
  });

  return app;
}
