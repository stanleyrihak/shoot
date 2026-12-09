import { rm } from 'node:fs/promises';
import path from 'node:path';

import type { Deps } from '../deps.ts';
import { HttpError } from '../errors.ts';

// Customers' photos: the 2.4 selfie and spot photo, and E10's new spot photo. Each upload is
// recorded with the customer who sent it, and with its order once one takes it (table
// `uploads`). The design promises photos aren't kept: an order deletes its photos when it
// ends, and a photo no order takes is deleted after UNUSED_LIFETIME_MS. That covers an
// upload whose order was then refused (sold out, price changed, out of range).

/** How long an upload may wait for its order: enough to finish checkout and pay. */
export const UNUSED_LIFETIME_MS = 30 * 60_000;

function iso(ms: number) {
  return new Date(ms).toISOString();
}

/** A new upload ("/uploads/<uuid>.jpg") belongs to the customer who sent it. */
export function recordUpload(deps: Deps, userId: string, photo: string) {
  deps.db
    .prepare('INSERT INTO uploads (path, user_id, created_at) VALUES (?, ?, ?)')
    .run(photo, userId, iso(deps.now()));
}

/**
 * Gives the photos to the order `orderId`. Each must be the customer's own upload, and not
 * taken by another order: otherwise someone could put another customer's photo in their
 * order, and its deletion would later remove the other customer's photo too. Throws 400 and
 * changes nothing when a photo doesn't qualify.
 */
export function claimPhotos(
  deps: Deps,
  userId: string,
  orderId: string,
  photos: { field: string; path: string }[],
) {
  const find = deps.db.prepare(
    'SELECT 1 FROM uploads WHERE path = ? AND user_id = ? AND (order_id IS NULL OR order_id = ?)',
  );
  const seen = new Set<string>();
  for (const { field, path: photo } of photos) {
    if (seen.has(photo) || !find.get(photo, userId, orderId)) {
      throw new HttpError(400, 'invalid_field', `"${field}" must be a new photo you uploaded.`, {
        field,
      });
    }
    seen.add(photo);
  }
  const claim = deps.db.prepare('UPDATE uploads SET order_id = ? WHERE path = ?');
  for (const { path: photo } of photos) claim.run(orderId, photo);
}

/** Undoes claimPhotos for one photo, when its order didn't go ahead after all. */
export function unclaimPhoto(deps: Deps, orderId: string, photo: string) {
  deps.db
    .prepare('UPDATE uploads SET order_id = NULL WHERE path = ? AND order_id = ?')
    .run(photo, orderId);
}

/** Deletes one uploaded photo, for example a spot photo the customer replaced. */
export async function deletePhoto(deps: Deps, photo: string | undefined) {
  if (!photo?.startsWith('/uploads/')) return;
  // basename: only ever a file directly in the uploads folder, never a path elsewhere.
  // A photo that's already gone is fine: `force` ignores missing files.
  await rm(path.join(deps.uploadsDir, path.basename(photo)), { force: true });
  deps.db.prepare('DELETE FROM uploads WHERE path = ?').run(photo);
}

/**
 * Deletes an order's two photos once the order has ended. The design promises customers
 * their photo is deleted after delivery; it goes too when an order is declined or expires.
 */
export async function deletePhotos(deps: Deps, deliveryJson: string) {
  const delivery = JSON.parse(deliveryJson) as { kind: string; selfie?: string; spot?: string };
  if (delivery.kind !== 'photos') return;

  for (const photo of [delivery.selfie, delivery.spot]) {
    await deletePhoto(deps, photo);
  }
}

/** The timer: deletes photos no order took within UNUSED_LIFETIME_MS. Returns how many. */
export async function deleteUnusedUploads(deps: Deps): Promise<number> {
  const rows = deps.db
    .prepare('SELECT path FROM uploads WHERE order_id IS NULL AND created_at <= ?')
    .all(iso(deps.now() - UNUSED_LIFETIME_MS)) as { path: string }[];
  for (const { path: photo } of rows) {
    await deletePhoto(deps, photo);
  }
  return rows.length;
}
