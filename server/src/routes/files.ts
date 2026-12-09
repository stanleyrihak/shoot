import { randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { type Context, Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';

import { requireUser } from '../auth/sessions.ts';
import type { Deps } from '../deps.ts';
import { recordUpload } from '../domain/photos.ts';
import { HttpError } from '../errors.ts';
import { originOf } from '../request.ts';

// No SVG: an SVG file can carry scripts, which a browser would run when someone opens it.
const TYPES: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
};

const MAX_UPLOAD_BYTES = 10_000_000;

/** The size limit for a photo sent as the request body: 413 too_large past 10 MB. */
export const photoLimit = bodyLimit({
  maxSize: MAX_UPLOAD_BYTES,
  onError: () => {
    throw new HttpError(413, 'too_large', 'The photo is larger than 10 MB.');
  },
});

export type Photo = { bytes: Uint8Array; extension: string };

/** A photo sent as the raw request body, with Content-Type image/jpeg or image/png. */
export async function readPhoto(c: Context): Promise<Photo> {
  const type = c.req.header('content-type') ?? '';
  const extensions: Record<string, string> = { 'image/jpeg': '.jpg', 'image/png': '.png' };
  const extension = extensions[type];
  if (!extension) {
    throw new HttpError(415, 'unsupported_type', 'Send a JPEG or PNG photo.');
  }
  const bytes = new Uint8Array(await c.req.arrayBuffer());
  if (bytes.length === 0) {
    throw new HttpError(400, 'empty_upload', 'The photo is empty.');
  }
  return { bytes, extension };
}

/** Saves a seller's café or menu photo and returns its path: "/media/<uuid>.jpg". */
export async function saveMedia(deps: Deps, { bytes, extension }: Photo): Promise<string> {
  const name = `${randomUUID()}${extension}`;
  await writeFile(path.join(deps.mediaDir, name), bytes);
  return `/media/${name}`;
}

/**
 * Reads a file from `dir`, but only from inside it: path.resolve plus the prefix check stops
 * a request like /static/../../secret from reading files elsewhere on the computer.
 */
async function serveFrom(dir: string, relative: string) {
  const root = path.resolve(dir);
  const file = path.resolve(root, relative);
  const type = TYPES[path.extname(file).toLowerCase()];
  if (!file.startsWith(root + path.sep) || !type) {
    throw new HttpError(404, 'not_found', 'No such file.');
  }
  try {
    return { body: await readFile(file), type };
  } catch {
    throw new HttpError(404, 'not_found', 'No such file.');
  }
}

/**
 * Photos: the test cafés' pictures that ship with the server (/static), sellers' café and
 * menu photos (/media), and customers' uploads (/uploads).
 */
export function fileRoutes(deps: Deps) {
  const app = new Hono();

  app.get('/static/*', async (c) => {
    const relative = decodeURIComponent(new URL(c.req.url).pathname.slice('/static/'.length));
    const { body, type } = await serveFrom(deps.publicDir, relative);
    return c.body(new Uint8Array(body), 200, {
      'Content-Type': type,
      'Cache-Control': 'public, max-age=3600',
    });
  });

  /**
   * Uploads one photo (the 2.4 selfie or spot photo), sent as the raw request body with
   * Content-Type image/jpeg. Returns its URL and path; the app puts the path in the order.
   *
   * The file name is a random UUID, so nobody can guess another user's photo address. The
   * upload is recorded as this customer's: only their own orders can use it. The order
   * deletes its photos when it ends; a photo no order takes is deleted after 30 minutes.
   */
  app.post('/uploads', photoLimit, async (c) => {
    const user = requireUser(c, deps);
    const { bytes, extension } = await readPhoto(c);
    const name = `${randomUUID()}${extension}`;
    await writeFile(path.join(deps.uploadsDir, name), bytes);
    recordUpload(deps, user.id, `/uploads/${name}`);
    return c.json({ url: `${originOf(c)}/uploads/${name}`, path: `/uploads/${name}` }, 201);
  });

  app.get('/uploads/:name', async (c) => {
    const { body, type } = await serveFrom(deps.uploadsDir, c.req.param('name'));
    return c.body(new Uint8Array(body), 200, { 'Content-Type': type });
  });

  /** Café and menu photos. A photo's name never changes content, so phones may keep it. */
  app.get('/media/:name', async (c) => {
    const { body, type } = await serveFrom(deps.mediaDir, c.req.param('name'));
    return c.body(new Uint8Array(body), 200, {
      'Content-Type': type,
      'Cache-Control': 'public, max-age=31536000, immutable',
    });
  });

  return app;
}
