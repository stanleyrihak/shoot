// The database tables. `CREATE … IF NOT EXISTS` makes this safe to run on every start.
// A changed table needs a reset in development (`npm run reset`); there are no migrations yet.
export const SCHEMA = `
PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;

CREATE TABLE IF NOT EXISTS users (
  id          TEXT PRIMARY KEY,
  phone       TEXT NOT NULL UNIQUE,
  created_at  TEXT NOT NULL
);

-- A café's seller. Accounts are created by a script, not by signing up in the app.
CREATE TABLE IF NOT EXISTS staff (
  id             TEXT PRIMARY KEY,
  cafe_id        TEXT NOT NULL REFERENCES cafes(id),
  email          TEXT NOT NULL UNIQUE,
  name           TEXT NOT NULL,
  password_hash  TEXT NOT NULL,
  created_at     TEXT NOT NULL
);

-- A signed-in phone: a customer (user_id) or a seller (staff_id), never both.
-- The token is the password for every request after sign-in.
CREATE TABLE IF NOT EXISTS sessions (
  token       TEXT PRIMARY KEY,
  user_id     TEXT REFERENCES users(id) ON DELETE CASCADE,
  staff_id    TEXT REFERENCES staff(id) ON DELETE CASCADE,
  created_at  TEXT NOT NULL,
  CHECK ((user_id IS NULL) != (staff_id IS NULL))
);

-- The last SMS code sent to each number. attempts: wrong guesses for this code.
CREATE TABLE IF NOT EXISTS login_codes (
  phone       TEXT PRIMARY KEY,
  code        TEXT NOT NULL,
  expires_at  INTEGER NOT NULL,
  attempts    INTEGER NOT NULL DEFAULT 0
);

-- Codes sent and wrong guesses per number until window_ends_at (routes/auth.ts). A new code
-- doesn't reset these, so nobody can guess all million codes by asking for new ones.
CREATE TABLE IF NOT EXISTS sms_limits (
  phone           TEXT PRIMARY KEY,
  window_ends_at  INTEGER NOT NULL,
  codes_sent      INTEGER NOT NULL DEFAULT 0,
  wrong_guesses   INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS cafes (
  id                  TEXT PRIMARY KEY,
  name                TEXT NOT NULL,
  image               TEXT NOT NULL,
  cover_image         TEXT NOT NULL,
  -- Test data: where the café sits relative to the first user, in metres.
  north_m             REAL NOT NULL,
  east_m              REAL NOT NULL,
  latitude            REAL,
  longitude           REAL,
  radius_m            INTEGER NOT NULL,
  open_until          TEXT NOT NULL,
  is_open             INTEGER NOT NULL DEFAULT 1,
  -- "Pause orders": open, but not taking new orders right now.
  is_paused           INTEGER NOT NULL DEFAULT 0,
  ready_in_min        INTEGER NOT NULL,
  delivery_fee_cents  INTEGER NOT NULL,
  categories          TEXT NOT NULL,  -- JSON list
  -- For the customer's Call button.
  phone               TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS menu_items (
  id           TEXT PRIMARY KEY,
  cafe_id      TEXT NOT NULL REFERENCES cafes(id),
  position     INTEGER NOT NULL,
  name         TEXT NOT NULL,
  description  TEXT NOT NULL,
  price_cents  INTEGER NOT NULL,
  image        TEXT,
  section      TEXT NOT NULL,
  sold_out     INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS spots (
  id       TEXT PRIMARY KEY,
  cafe_id  TEXT NOT NULL REFERENCES cafes(id),
  label    TEXT NOT NULL,
  code     TEXT NOT NULL UNIQUE
);

-- Lines and delivery are stored as JSON copies, as they were when the order was placed.
-- A bigger system would give the lines their own table, for reports like "cappuccinos sold".
-- status: pending-payment → received → preparing → on-the-way → delivered, or it ends early
-- as declined, expired, cancelled (all after payment) or abandoned (never paid).
CREATE TABLE IF NOT EXISTS orders (
  id                  TEXT PRIMARY KEY,
  number              INTEGER NOT NULL UNIQUE,
  user_id             TEXT REFERENCES users(id) ON DELETE SET NULL,
  cafe_id             TEXT NOT NULL REFERENCES cafes(id),
  cafe_name           TEXT NOT NULL,
  cafe_image          TEXT NOT NULL,
  lines               TEXT NOT NULL,
  note                TEXT NOT NULL,
  subtotal_cents      INTEGER NOT NULL,
  delivery_fee_cents  INTEGER NOT NULL,
  total_cents         INTEGER NOT NULL,
  -- JSON. Always has the delivery spot's coordinates (the position when paying).
  delivery            TEXT NOT NULL,
  -- Copied when the order is placed, for the Call buttons on both sides.
  cafe_phone          TEXT NOT NULL DEFAULT '',
  customer_phone      TEXT NOT NULL DEFAULT '',
  payment_id          TEXT NOT NULL,
  payment_method_id   TEXT NOT NULL,
  payment_label       TEXT NOT NULL,
  status              TEXT NOT NULL,
  created_at          TEXT NOT NULL,
  -- The café must accept before this (received only).
  accept_by           TEXT,
  accepted_at         TEXT,
  -- Accept time + the café's minutes; null until accepted.
  ready_at            TEXT,
  decline_reason      TEXT,
  ended_at            TEXT,
  updated_at          TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS orders_by_user ON orders(user_id, created_at);
CREATE INDEX IF NOT EXISTS orders_by_cafe ON orders(cafe_id, status);

-- Customers' photos (domain/photos.ts): who uploaded each one, and which order uses it. An
-- order may only use its customer's own photos. Photos no order uses are deleted after 30 min.
CREATE TABLE IF NOT EXISTS uploads (
  path        TEXT PRIMARY KEY,  -- "/uploads/<uuid>.jpg"
  user_id     TEXT REFERENCES users(id) ON DELETE SET NULL,
  -- Set when an order takes the photo. No foreign key: createOrder takes the photos just
  -- before the order row exists.
  order_id    TEXT,
  created_at  TEXT NOT NULL
);

-- Invites for new cafés (domain/invites.ts). A café signs up with a code, which works once.
CREATE TABLE IF NOT EXISTS invites (
  code        TEXT PRIMARY KEY,  -- "ABCD-EFGH"
  created_at  TEXT NOT NULL,
  expires_at  TEXT NOT NULL,
  used_at     TEXT,
  cafe_id     TEXT REFERENCES cafes(id)
);

CREATE TABLE IF NOT EXISTS settings (
  key    TEXT PRIMARY KEY,
  value  TEXT NOT NULL
);
`;

/**
 * Columns added to a table after it first existed. `CREATE TABLE IF NOT EXISTS` leaves an
 * existing table as it is, so db/open.ts adds each of these to a database that doesn't have
 * it yet: no reset needed. A new column of an existing table goes here, not in SCHEMA.
 */
export const ADDED_COLUMNS: { table: string; column: string; definition: string }[] = [
  // draft: signed up, not shown to customers. live: shown and taking orders. The test cafés
  // and every café from before this column are live; a café that signs up starts as draft.
  { table: 'cafes', column: 'status', definition: "TEXT NOT NULL DEFAULT 'live'" },
  // JSON: { mon: { opens: "07:30", closes: "18:00" } | null, …, sun } (domain/hours.ts).
  // Null for a café without hours, like the test cafés: is_open and open_until apply then.
  { table: 'cafes', column: 'opening_hours', definition: 'TEXT' },
  // Where the opening hours are meant: "18:00" in Helsinki is 16:00 UTC in winter.
  { table: 'cafes', column: 'time_zone', definition: "TEXT NOT NULL DEFAULT 'Europe/Helsinki'" },
  // The café's own Stripe account ("acct_…"), once its owner started setting up payments.
  // Null for the test cafés: their payments go to Shoot's account, as before.
  { table: 'cafes', column: 'stripe_account', definition: 'TEXT' },
  // 1 once Stripe lets that account take card payments. Asked again whenever the seller
  // looks at their payments (routes/seller-payments.ts).
  { table: 'cafes', column: 'payments_ready', definition: 'INTEGER NOT NULL DEFAULT 0' },
  // The Stripe account the order's payment is on: the café's own, or null for Shoot's.
  { table: 'orders', column: 'payment_account', definition: 'TEXT' },
  // Stripe's fee plus Shoot's, paid by the customer on top (serviceFeeCents in @shoot/shared).
  // 0 for orders paid to Shoot's account, like the test cafés' and every order before this.
  { table: 'orders', column: 'service_fee_cents', definition: 'INTEGER NOT NULL DEFAULT 0' },
];
