import type { DatabaseSync } from 'node:sqlite';

import type { Config } from './config.ts';
import type { Payments } from './payments/types.ts';
import type { Hub } from './realtime/hub.ts';
import type { Tracker } from './realtime/tracker.ts';

/**
 * Everything with a side effect, passed into the app instead of imported. main.ts passes the
 * real ones; tests pass an in-memory database, fakes and a clock they control.
 */
export type Deps = {
  db: DatabaseSync;
  payments: Payments;
  hub: Hub;
  /** The latest positions of orders on their way (memory only). */
  tracker: Tracker;
  /** The current time in ms. Always use this, never Date.now(), so tests can move time. */
  now: () => number;
  /** Customers' photos: private to their orders, deleted when the order ends. */
  uploadsDir: string;
  /** Sellers' café and menu photos: public, and kept, because past orders show them. */
  mediaDir: string;
  publicDir: string;
  config: Config;
};
