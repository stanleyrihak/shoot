import { randomUUID } from 'node:crypto';

import { Hono } from 'hono';

import { requireSeller } from '../auth/sessions.ts';
import type { Deps } from '../deps.ts';
import { checkPaymentsReady, takesPayments } from '../domain/cafe-payments.ts';
import { describeSteps, missingToGoLive } from '../domain/go-live.ts';
import { parseOpeningHours } from '../domain/hours.ts';
import { HttpError } from '../errors.ts';
import { originOf, readJson } from '../request.ts';
import { getCafeRow } from './cafes.ts';
import { photoLimit, readPhoto, saveMedia } from './files.ts';
import {
  asArray,
  asBoolean,
  asCoordinates,
  asInteger,
  asOneOf,
  asPhone,
  asString,
  asText,
} from '../validate.ts';
import { type CafeRow, type MenuItemRow, toCafe, toMenuItem } from '../views.ts';

/** The filters on the customer's Home screen a café can appear under. */
const CATEGORIES = ['coffee', 'pastry', 'lunch'] as const;
/** The furthest a café may deliver: the seller walks there and back with the order. */
const MAX_RADIUS_M = 500;
/** The tabs of a café's menu (MenuSection in @shoot/shared). */
const SECTIONS = ['coffee', 'tea', 'pastry', 'lunch'] as const;
/** €1000: a typo guard, not a business rule. */
const MAX_PRICE_CENTS = 100_000;
/** €5: a typo guard for the delivery fee. */
const MAX_DELIVERY_FEE_CENTS = 500;

/** The seller's own café and menu: profile, pause orders, sell from here, sold out, prices. */
export function sellerCafeRoutes(deps: Deps) {
  const { db } = deps;
  const app = new Hono();

  /**
   * The Stand tab. Every field is optional; only the ones sent change.
   *
   * - `name`, `phone` (for the customer's Call button), `readyInMin` (minutes from accept to
   *   ready), `radiusM` (how far it delivers), `deliveryFeeCents` (what the café charges for
   *   bringing the order, its own money), `categories` (Home's filters): the profile.
   *   Orders keep the name, phone and delivery fee they were placed with.
   * - `openingHours` ({ mon: { opens, closes } | null, …, sun }): the server decides from them
   *   whether the café is open (domain/hours.ts).
   * - `isPaused` ("Pause orders"): the café stays visible, but new orders get 409 cafe_paused.
   * - `coordinates` ("Sell from here"): the selling point, which the delivery range is measured
   *   from. It can't move while an order is unfinished: the customer chose the café by its
   *   distance, and the seller is walking from it.
   */
  app.patch('/seller/cafe', async (c) => {
    const { cafeId } = requireSeller(c, deps);
    const body = await readJson(c);
    // Check every field first, then write them all, so a bad field changes nothing.
    const isPaused = body.isPaused === undefined ? undefined : asBoolean(body.isPaused, 'isPaused');
    const coordinates =
      body.coordinates === undefined ? undefined : asCoordinates(body.coordinates, 'coordinates');
    // The profile's columns and their new values.
    const profile: Record<string, string | number> = {};
    if (body.name !== undefined) profile.name = asText(body.name, 'name', 1, 60);
    if (body.phone !== undefined) profile.phone = asPhone(body.phone);
    if (body.readyInMin !== undefined) {
      profile.ready_in_min = asInteger(body.readyInMin, 'readyInMin', 1, 60);
    }
    if (body.radiusM !== undefined) {
      profile.radius_m = asInteger(body.radiusM, 'radiusM', 20, MAX_RADIUS_M);
    }
    if (body.deliveryFeeCents !== undefined) {
      profile.delivery_fee_cents = asInteger(
        body.deliveryFeeCents,
        'deliveryFeeCents',
        0,
        MAX_DELIVERY_FEE_CENTS,
      );
    }
    if (body.categories !== undefined) {
      const categories = asArray(body.categories, 'categories', CATEGORIES.length).map(
        (value, index) => asOneOf(value, `categories[${index}]`, CATEGORIES),
      );
      profile.categories = JSON.stringify([...new Set(categories)]);
    }
    if (body.openingHours !== undefined) {
      profile.opening_hours = JSON.stringify(parseOpeningHours(body.openingHours));
    }

    if (coordinates) {
      const busy = db
        .prepare(
          `SELECT 1 FROM orders
           WHERE cafe_id = ? AND status IN ('received', 'preparing', 'on-the-way') LIMIT 1`,
        )
        .get(cafeId);
      if (busy) {
        throw new HttpError(409, 'cafe_busy', 'Finish your open orders before moving the stand.');
      }
      db.prepare('UPDATE cafes SET latitude = ?, longitude = ? WHERE id = ?').run(
        coordinates.latitude,
        coordinates.longitude,
        cafeId,
      );
    }
    if (isPaused !== undefined) {
      db.prepare('UPDATE cafes SET is_paused = ? WHERE id = ?').run(isPaused ? 1 : 0, cafeId);
    }
    const columns = Object.keys(profile);
    if (columns.length > 0) {
      // The column names come from the code above, never from the request.
      db.prepare(
        `UPDATE cafes SET ${columns.map((column) => `${column} = ?`).join(', ')} WHERE id = ?`,
      ).run(...Object.values(profile), cafeId);
    }
    const cafe = db.prepare('SELECT * FROM cafes WHERE id = ?').get(cafeId) as CafeRow;
    return c.json(toCafe(cafe, originOf(c), deps.now(), takesPayments(deps, cafe)));
  });

  /**
   * A new café photo, sent as the raw body like POST /uploads: `image` (the café list and the
   * order screens) or `cover` (the wide photo at the top of the menu). The old photo stays on
   * the server, because past orders still show it.
   */
  app.post('/seller/cafe/photos/:kind', photoLimit, async (c) => {
    const { cafeId } = requireSeller(c, deps);
    const kind = asOneOf(c.req.param('kind'), 'kind', ['image', 'cover'] as const);
    const stored = await saveMedia(deps, await readPhoto(c));
    const column = kind === 'image' ? 'image' : 'cover_image';
    db.prepare(`UPDATE cafes SET ${column} = ? WHERE id = ?`).run(stored, cafeId);
    const cafe = db.prepare('SELECT * FROM cafes WHERE id = ?').get(cafeId) as CafeRow;
    return c.json(toCafe(cafe, originOf(c), deps.now(), takesPayments(deps, cafe)));
  });

  /**
   * "Go live": the café appears for customers and takes orders. Only once it has everything
   * they need (domain/go-live.ts); otherwise 409 not_ready with `missing`, the steps left.
   * A café that is already live answers as it is.
   */
  app.post('/seller/cafe/publish', async (c) => {
    const { cafeId } = requireSeller(c, deps);
    const cafe = getCafeRow(db, cafeId);
    if (cafe.status !== 'live') {
      // Stripe may have finished (or found a problem) since the seller last looked.
      await checkPaymentsReady(deps, cafe);
      const missing = missingToGoLive(db, getCafeRow(db, cafeId));
      if (missing.length > 0) {
        throw new HttpError(409, 'not_ready', `Add ${describeSteps(missing)} first.`, {
          missing,
        });
      }
      db.prepare("UPDATE cafes SET status = 'live' WHERE id = ?").run(cafeId);
    }
    const published = getCafeRow(db, cafeId);
    return c.json(toCafe(published, originOf(c), deps.now(), takesPayments(deps, published)));
  });

  /** One of this café's menu items, or 404: another café's item can't be changed. */
  function ownItem(cafeId: string, id: string): MenuItemRow {
    const item = db
      .prepare('SELECT * FROM menu_items WHERE id = ? AND cafe_id = ?')
      .get(id, cafeId) as MenuItemRow | undefined;
    if (!item) {
      throw new HttpError(404, 'item_not_found', 'There is no such item on your menu.');
    }
    return item;
  }

  /** A new photo for a menu item, like the café's photos. Past orders keep the old one. */
  app.post('/seller/menu-items/:id/photo', photoLimit, async (c) => {
    const { cafeId } = requireSeller(c, deps);
    const { id } = ownItem(cafeId, c.req.param('id'));
    const stored = await saveMedia(deps, await readPhoto(c));
    db.prepare('UPDATE menu_items SET image = ? WHERE id = ?').run(stored, id);
    const updated = db.prepare('SELECT * FROM menu_items WHERE id = ?').get(id) as MenuItemRow;
    return c.json(toMenuItem(updated, originOf(c)));
  });

  /** The Menu tab: every item of the café in menu order, sold-out ones too. */
  app.get('/seller/menu', (c) => {
    const { cafeId } = requireSeller(c, deps);
    const rows = db
      .prepare('SELECT * FROM menu_items WHERE cafe_id = ? ORDER BY position')
      .all(cafeId) as MenuItemRow[];
    return c.json(rows.map((row) => toMenuItem(row, originOf(c))));
  });

  /**
   * A new item at the end of the menu: `name`, `priceCents`, `section`, and optionally a
   * `description`. Its photo comes after, with POST /seller/menu-items/:id/photo.
   */
  app.post('/seller/menu-items', async (c) => {
    const { cafeId } = requireSeller(c, deps);
    const body = await readJson(c);
    const name = asText(body.name, 'name', 1, 60);
    const priceCents = asInteger(body.priceCents, 'priceCents', 0, MAX_PRICE_CENTS);
    const section = asOneOf(body.section, 'section', SECTIONS);
    const description =
      body.description === undefined ? '' : asString(body.description, 'description', 200).trim();

    const { last } = db
      .prepare('SELECT MAX(position) AS last FROM menu_items WHERE cafe_id = ?')
      .get(cafeId) as { last: number | null };
    const id = randomUUID();
    db.prepare(
      `INSERT INTO menu_items (id, cafe_id, position, name, description, price_cents, image,
         section, sold_out)
       VALUES (?, ?, ?, ?, ?, ?, NULL, ?, 0)`,
    ).run(id, cafeId, (last ?? -1) + 1, name, description, priceCents, section);
    const item = db.prepare('SELECT * FROM menu_items WHERE id = ?').get(id) as MenuItemRow;
    return c.json(toMenuItem(item, originOf(c)), 201);
  });

  /**
   * Changes an item: sold out or back in stock, its name, price, description or section. Own
   * café's items only. Orders already placed keep the name and price they were placed with.
   */
  app.patch('/seller/menu-items/:id', async (c) => {
    const { cafeId } = requireSeller(c, deps);
    const { id } = ownItem(cafeId, c.req.param('id'));

    const body = await readJson(c);
    // Check every field first, then write them all, so a bad field changes nothing.
    const changes: Record<string, string | number> = {};
    if (body.soldOut !== undefined) changes.sold_out = asBoolean(body.soldOut, 'soldOut') ? 1 : 0;
    if (body.name !== undefined) changes.name = asText(body.name, 'name', 1, 60);
    if (body.priceCents !== undefined) {
      changes.price_cents = asInteger(body.priceCents, 'priceCents', 0, MAX_PRICE_CENTS);
    }
    if (body.description !== undefined) {
      changes.description = asString(body.description, 'description', 200).trim();
    }
    if (body.section !== undefined) changes.section = asOneOf(body.section, 'section', SECTIONS);

    const columns = Object.keys(changes);
    if (columns.length > 0) {
      // The column names come from the code above, never from the request.
      db.prepare(
        `UPDATE menu_items SET ${columns.map((column) => `${column} = ?`).join(', ')} WHERE id = ?`,
      ).run(...Object.values(changes), id);
    }
    const updated = db.prepare('SELECT * FROM menu_items WHERE id = ?').get(id) as MenuItemRow;
    return c.json(toMenuItem(updated, originOf(c)));
  });

  /**
   * Takes an item off the menu for good ("Sold out" is for today only). Past orders keep their
   * copy of it; a cart that still has it gets 409 sold_out when ordering.
   */
  app.delete('/seller/menu-items/:id', (c) => {
    const { cafeId } = requireSeller(c, deps);
    const { id } = ownItem(cafeId, c.req.param('id'));
    db.prepare('DELETE FROM menu_items WHERE id = ?').run(id);
    return c.body(null, 204);
  });

  return app;
}
