import { randomUUID } from 'node:crypto';

import { isClockTime, isPastClosing, MENU_SECTIONS, RADIUS_CHOICES_M } from '@shoot/shared';
import { Hono } from 'hono';

import { requireSeller } from '../auth/sessions.ts';
import type { Deps } from '../deps.ts';
import { HttpError } from '../errors.ts';
import { originOf, readJson } from '../request.ts';
import { asBoolean, asCoordinates, asInteger, asOneOf, asString } from '../validate.ts';
import { type CafeRow, type MenuItemRow, toCafe, toMenuItem } from '../views.ts';

/** A menu photo the seller uploaded: a path from POST /seller/uploads. */
function menuImagePath(value: unknown) {
  const image = asString(value, 'image', 200);
  if (!/^\/uploads\/[\w-]+\.(jpg|png)$/.test(image)) {
    throw new HttpError(
      400,
      'invalid_field',
      '"image" must be a photo from POST /seller/uploads.',
      {
        field: 'image',
      },
    );
  }
  return image;
}

/** The seller's own café and menu: open, pause orders, sell from here, range, the menu. */
export function sellerCafeRoutes(deps: Deps) {
  const { db } = deps;
  const app = new Hono();

  /**
   * The Stand tab. `isPaused` ("Pause orders"): the café stays visible, but new orders get 409
   * cafe_paused. `coordinates` ("Sell from here"): the selling point, which the delivery range
   * is measured from. It can't move while an order is unfinished: the customer chose the café
   * by its distance, and the seller is walking from it. `radiusM`: how far the café delivers,
   * one of RADIUS_CHOICES_M; orders already placed keep going. `isOpen` and `openUntil`
   * ("18:00"): open or closed; at `openUntil` the server closes the café by itself.
   */
  app.patch('/seller/cafe', async (c) => {
    const { cafeId } = requireSeller(c, deps);
    const body = await readJson(c);
    // Check every field first, then write them all, so a bad field changes nothing.
    const isPaused = body.isPaused === undefined ? undefined : asBoolean(body.isPaused, 'isPaused');
    const coordinates =
      body.coordinates === undefined ? undefined : asCoordinates(body.coordinates, 'coordinates');
    const radiusM =
      body.radiusM === undefined
        ? undefined
        : Number(asOneOf(String(body.radiusM), 'radiusM', RADIUS_CHOICES_M.map(String)));
    const isOpen = body.isOpen === undefined ? undefined : asBoolean(body.isOpen, 'isOpen');
    const openUntil =
      body.openUntil === undefined ? undefined : asString(body.openUntil, 'openUntil', 5);
    if (openUntil !== undefined && !isClockTime(openUntil)) {
      throw new HttpError(400, 'invalid_field', '"openUntil" must be a time like 18:00.', {
        field: 'openUntil',
      });
    }
    const current = db.prepare('SELECT * FROM cafes WHERE id = ?').get(cafeId) as CafeRow;
    const willBeOpen = isOpen ?? current.is_open === 1;
    const opening = isOpen !== undefined || openUntil !== undefined;
    if (
      opening &&
      willBeOpen &&
      isPastClosing(openUntil ?? current.open_until, new Date(deps.now()))
    ) {
      throw new HttpError(422, 'closing_time_passed', 'Pick a closing time later than now.');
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
    if (radiusM !== undefined) {
      db.prepare('UPDATE cafes SET radius_m = ? WHERE id = ?').run(radiusM, cafeId);
    }
    if (isOpen !== undefined) {
      db.prepare('UPDATE cafes SET is_open = ? WHERE id = ?').run(isOpen ? 1 : 0, cafeId);
    }
    if (openUntil !== undefined) {
      db.prepare('UPDATE cafes SET open_until = ? WHERE id = ?').run(openUntil, cafeId);
    }
    if (isPaused !== undefined) {
      db.prepare('UPDATE cafes SET is_paused = ? WHERE id = ?').run(isPaused ? 1 : 0, cafeId);
    }
    const cafe = db.prepare('SELECT * FROM cafes WHERE id = ?').get(cafeId) as CafeRow;
    return c.json(toCafe(cafe, originOf(c)));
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
   * A new item, at the end of its section. `image` is optional: a path from
   * POST /seller/uploads.
   */
  app.post('/seller/menu-items', async (c) => {
    const { cafeId } = requireSeller(c, deps);
    const body = await readJson(c);
    const name = asString(body.name, 'name', 40).trim();
    if (name === '') {
      throw new HttpError(400, 'invalid_field', '"name" must not be empty.', { field: 'name' });
    }
    const priceCents = asInteger(body.priceCents, 'priceCents', 0, 100_000);
    const description =
      body.description === undefined ? '' : asString(body.description, 'description', 200).trim();
    const section = asOneOf(body.section, 'section', MENU_SECTIONS);
    const image =
      body.image === undefined || body.image === null ? null : menuImagePath(body.image);

    const { last } = db
      .prepare('SELECT COALESCE(MAX(position), 0) AS last FROM menu_items WHERE cafe_id = ?')
      .get(cafeId) as { last: number };
    const id = randomUUID();
    db.prepare(
      `INSERT INTO menu_items (id, cafe_id, position, name, description, price_cents, image,
         section, sold_out)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)`,
    ).run(id, cafeId, last + 1, name, description, priceCents, image, section);
    const created = db.prepare('SELECT * FROM menu_items WHERE id = ?').get(id) as MenuItemRow;
    return c.json(toMenuItem(created, originOf(c)), 201);
  });

  /**
   * Takes an item off the menu for good. Orders that had it keep their own copy of it, so
   * nothing else changes. Its photo is left to deleteOrphanPhotos: old orders may show it.
   */
  app.delete('/seller/menu-items/:id', (c) => {
    const { cafeId } = requireSeller(c, deps);
    const item = db
      .prepare('SELECT * FROM menu_items WHERE id = ? AND cafe_id = ?')
      .get(c.req.param('id'), cafeId) as MenuItemRow | undefined;
    if (!item) {
      throw new HttpError(404, 'item_not_found', 'There is no such item on your menu.');
    }
    db.prepare('DELETE FROM menu_items WHERE id = ?').run(item.id);
    return c.body(null, 204);
  });

  /** Sold out or back in stock, its name, price, description, section or photo. Own café's items only. */
  app.patch('/seller/menu-items/:id', async (c) => {
    const { cafeId } = requireSeller(c, deps);
    const id = c.req.param('id');
    const item = db
      .prepare('SELECT * FROM menu_items WHERE id = ? AND cafe_id = ?')
      .get(id, cafeId) as MenuItemRow | undefined;
    if (!item) {
      throw new HttpError(404, 'item_not_found', 'There is no such item on your menu.');
    }

    const body = await readJson(c);
    // Check every field first, then write them all, so a bad field changes nothing.
    const soldOut = body.soldOut === undefined ? undefined : asBoolean(body.soldOut, 'soldOut');
    const price =
      body.priceCents === undefined
        ? undefined
        : asInteger(body.priceCents, 'priceCents', 0, 100_000);
    const description =
      body.description === undefined
        ? undefined
        : asString(body.description, 'description', 200).trim();
    const name = body.name === undefined ? undefined : asString(body.name, 'name', 40).trim();
    if (name === '') {
      throw new HttpError(400, 'invalid_field', '"name" must not be empty.', { field: 'name' });
    }
    const section =
      body.section === undefined ? undefined : asOneOf(body.section, 'section', MENU_SECTIONS);
    // null removes the photo.
    const image =
      body.image === undefined ? undefined : body.image === null ? null : menuImagePath(body.image);

    if (soldOut !== undefined) {
      db.prepare('UPDATE menu_items SET sold_out = ? WHERE id = ?').run(soldOut ? 1 : 0, id);
    }
    if (price !== undefined) {
      db.prepare('UPDATE menu_items SET price_cents = ? WHERE id = ?').run(price, id);
    }
    if (description !== undefined) {
      db.prepare('UPDATE menu_items SET description = ? WHERE id = ?').run(description, id);
    }
    if (name !== undefined) {
      db.prepare('UPDATE menu_items SET name = ? WHERE id = ?').run(name, id);
    }
    if (section !== undefined) {
      db.prepare('UPDATE menu_items SET section = ? WHERE id = ?').run(section, id);
    }
    if (image !== undefined) {
      db.prepare('UPDATE menu_items SET image = ? WHERE id = ?').run(image, id);
    }
    const updated = db.prepare('SELECT * FROM menu_items WHERE id = ?').get(id) as MenuItemRow;
    return c.json(toMenuItem(updated, originOf(c)));
  });

  return app;
}
