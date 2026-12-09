import { readdir, rm, stat } from 'node:fs/promises';
import path from 'node:path';

import type { Deps } from '../deps.ts';

// The customer's photos (a selfie and their spot) exist only while the café needs them to
// find the customer. When the order ends (delivered, declined, expired, cancelled) the files
// go, and so do their addresses in the order: the café's history then has nothing to show.

type PhotoDelivery = { kind: string; selfie?: string; spot?: string };

/** Deletes one uploaded photo, for example a spot photo the customer replaced. */
export async function deletePhoto(deps: Deps, photo: string | undefined) {
  if (!photo?.startsWith('/uploads/')) return;
  // basename: only ever a file directly in the uploads folder, never a path elsewhere.
  // `force`: a photo that's already gone is fine.
  await rm(path.join(deps.uploadsDir, path.basename(photo)), { force: true });
}

/** Deletes an order's two photos. */
export async function deletePhotos(deps: Deps, deliveryJson: string) {
  const delivery = JSON.parse(deliveryJson) as PhotoDelivery;
  if (delivery.kind !== 'photos') return;

  for (const photo of [delivery.selfie, delivery.spot]) {
    await deletePhoto(deps, photo);
  }
}

/** The delivery JSON without the photo addresses, for an order that has ended. */
export function withoutPhotos(deliveryJson: string) {
  const { selfie: _selfie, spot: _spot, ...rest } = JSON.parse(deliveryJson) as PhotoDelivery;
  return JSON.stringify(rest);
}

/**
 * Orders that ended before photos were forgotten still name them. Runs when the server
 * starts; their files are already gone.
 */
export function forgetEndedPhotos(deps: Deps) {
  const rows = deps.db
    .prepare(
      `SELECT id, delivery FROM orders
       WHERE ended_at IS NOT NULL AND delivery LIKE '%"kind":"photos"%' AND delivery LIKE '%/uploads/%'`,
    )
    .all() as { id: string; delivery: string }[];
  const update = deps.db.prepare('UPDATE orders SET delivery = ? WHERE id = ?');
  for (const row of rows) update.run(withoutPhotos(row.delivery), row.id);
}

/** How long an unused upload may wait for its order: paying takes a minute or two. */
const ORPHAN_AFTER_MS = 60 * 60_000;

/**
 * Deletes uploads nothing uses any more and that are older than an hour: photos taken by a
 * customer who then never ordered, left by an order that ended while the server was down,
 * or of a menu item that was deleted or got a new photo. Runs at the start, then hourly.
 */
export async function deleteOrphanPhotos(deps: Deps) {
  const used = new Set<string>();
  // Menu photos live in the same folder. They stay while an item, or an order that had the
  // item (orders keep a copy of their lines), still shows them.
  const menu = deps.db
    .prepare(`SELECT image FROM menu_items WHERE image LIKE '/uploads/%'`)
    .all() as { image: string }[];
  for (const row of menu) used.add(path.basename(row.image));
  const ordered = deps.db
    .prepare(`SELECT lines FROM orders WHERE lines LIKE '%/uploads/%'`)
    .all() as { lines: string }[];
  for (const row of ordered) {
    for (const line of JSON.parse(row.lines) as { image?: string }[]) {
      if (line.image) used.add(path.basename(line.image));
    }
  }
  const rows = deps.db.prepare(`SELECT delivery FROM orders WHERE ended_at IS NULL`).all() as {
    delivery: string;
  }[];
  for (const row of rows) {
    const delivery = JSON.parse(row.delivery) as PhotoDelivery;
    for (const photo of [delivery.selfie, delivery.spot]) {
      if (photo) used.add(path.basename(photo));
    }
  }

  for (const name of await readdir(deps.uploadsDir)) {
    if (used.has(name)) continue;
    const file = path.join(deps.uploadsDir, name);
    const { mtimeMs } = await stat(file);
    if (deps.now() - mtimeMs > ORPHAN_AFTER_MS) await rm(file, { force: true });
  }
}
