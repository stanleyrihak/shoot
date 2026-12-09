// Turns database rows into the JSON the API sends. Rows use snake_case and store lists as
// JSON text; the API uses camelCase, real lists, and full image URLs.

import { type OpeningHours, openState } from './domain/hours.ts';

export type CafeRow = {
  id: string;
  name: string;
  image: string;
  cover_image: string;
  latitude: number | null;
  longitude: number | null;
  radius_m: number;
  open_until: string;
  is_open: number;
  is_paused: number;
  ready_in_min: number;
  delivery_fee_cents: number;
  categories: string;
  phone: string;
  /** 'draft' or 'live' (schema.ts, ADDED_COLUMNS). */
  status: string;
  /** JSON OpeningHours (domain/hours.ts), or null for a café without hours. */
  opening_hours: string | null;
  time_zone: string;
  /** The café's own Stripe account, or null (the test cafés use Shoot's). */
  stripe_account: string | null;
  payments_ready: number;
};

export type MenuItemRow = {
  id: string;
  cafe_id: string;
  name: string;
  description: string;
  price_cents: number;
  image: string | null;
  section: string;
  sold_out: number;
};

export type OrderRow = {
  id: string;
  number: number;
  user_id: string | null;
  cafe_id: string;
  cafe_name: string;
  cafe_image: string;
  lines: string;
  note: string;
  subtotal_cents: number;
  delivery_fee_cents: number;
  total_cents: number;
  delivery: string;
  payment_id: string;
  payment_method_id: string;
  payment_label: string;
  status: string;
  created_at: string;
  accept_by: string | null;
  accepted_at: string | null;
  ready_at: string | null;
  decline_reason: string | null;
  cafe_phone: string;
  customer_phone: string;
  ended_at: string | null;
  updated_at: string;
  /** The café's Stripe account the payment is on, or null for Shoot's. */
  payment_account: string | null;
  service_fee_cents: number;
};

/** "/static/x.jpg" becomes "http://192.168.1.20:4000/static/x.jpg", the address the phone used. */
export function absolute(origin: string, path: string): string {
  return path.startsWith('http') ? path : `${origin}${path}`;
}

/** `now` decides isOpen and openUntil, from the café's opening hours. */
export function toCafe(row: CafeRow, origin: string, now: number) {
  const { isOpen, openUntil } = openState(row, now);
  return {
    id: row.id,
    name: row.name,
    // Empty for a café that hasn't added its photos yet (only its seller sees it then).
    image: row.image ? absolute(origin, row.image) : '',
    coverImage: row.cover_image ? absolute(origin, row.cover_image) : '',
    coordinates: { latitude: row.latitude, longitude: row.longitude },
    radiusM: row.radius_m,
    openUntil,
    isOpen,
    openingHours: row.opening_hours ? (JSON.parse(row.opening_hours) as OpeningHours) : null,
    isPaused: row.is_paused === 1,
    readyInMin: row.ready_in_min,
    deliveryFeeCents: row.delivery_fee_cents,
    categories: JSON.parse(row.categories) as string[],
    phone: row.phone,
    status: row.status,
    // Orders from this café add the service fee (serviceFeeCents in @shoot/shared): the café
    // takes its own payments. False for the test cafés, which use Shoot's account.
    hasServiceFee: takesOwnPayments(row),
  };
}

/** The café's own Stripe account, when it may take payments on it; otherwise null. */
export function ownPaymentAccount(row: CafeRow): string | null {
  return row.stripe_account && row.payments_ready === 1 ? row.stripe_account : null;
}

function takesOwnPayments(row: CafeRow) {
  return ownPaymentAccount(row) !== null;
}

export function toMenuItem(row: MenuItemRow, origin: string) {
  return {
    id: row.id,
    cafeId: row.cafe_id,
    name: row.name,
    description: row.description,
    priceCents: row.price_cents,
    ...(row.image ? { image: absolute(origin, row.image) } : {}),
    section: row.section,
    soldOut: row.sold_out === 1,
  };
}

type StoredLine = {
  itemId: string;
  name: string;
  priceCents: number;
  quantity: number;
  image?: string;
  section: string;
};

type StoredCoordinates = { latitude: number; longitude: number };

// `coordinates` is the delivery spot: the customer's position when they paid.
type StoredDelivery =
  | { kind: 'spot'; spotLabel: string; coordinates: StoredCoordinates }
  | { kind: 'photos'; selfie: string; spot: string; coordinates: StoredCoordinates };

export function toOrder(row: OrderRow, origin: string) {
  const lines = (JSON.parse(row.lines) as StoredLine[]).map((line) => ({
    ...line,
    ...(line.image ? { image: absolute(origin, line.image) } : {}),
  }));
  const { coordinates: deliverTo, ...stored } = JSON.parse(row.delivery) as StoredDelivery;
  const delivery =
    stored.kind === 'photos'
      ? {
          ...stored,
          selfie: absolute(origin, stored.selfie),
          spot: absolute(origin, stored.spot),
        }
      : stored;

  return {
    id: row.id,
    number: row.number,
    cafeId: row.cafe_id,
    cafeName: row.cafe_name,
    cafeImage: absolute(origin, row.cafe_image),
    lines,
    note: row.note,
    subtotalCents: row.subtotal_cents,
    deliveryFeeCents: row.delivery_fee_cents,
    serviceFeeCents: row.service_fee_cents,
    totalCents: row.total_cents,
    delivery,
    deliverTo,
    cafePhone: row.cafe_phone,
    customerPhone: row.customer_phone,
    paymentLabel: row.payment_label,
    status: row.status,
    createdAt: row.created_at,
    acceptBy: row.accept_by,
    acceptedAt: row.accepted_at,
    readyAt: row.ready_at,
    declineReason: row.decline_reason,
    updatedAt: row.updated_at,
  };
}
