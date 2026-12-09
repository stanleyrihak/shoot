import { HttpError } from '../errors.ts';
import type { CafeRow } from '../views.ts';

// Opening hours: one opening per day, set by the café in the Stand tab. The server decides
// whether a café is open, in the café's own time zone, so the phone's clock and time zone
// don't matter. A café without hours (the test cafés) uses its is_open and open_until columns.

export const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
export type Day = (typeof DAYS)[number];
/** Per day the opening, or null when closed that day. "HH:MM"; `closes` may be "24:00". */
export type OpeningHours = Record<Day, { opens: string; closes: string } | null>;

/** The weekday and "HH:MM" at `now` where the café is. */
function localTime(now: number, timeZone: string): { day: Day; time: string } {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(now));
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return {
    day: part('weekday').toLowerCase() as Day,
    time: `${part('hour')}:${part('minute')}`,
  };
}

/**
 * Whether the café takes orders at `now`, and until when ("18:00", or "" when it's closed).
 * "HH:MM" strings compare like times because they're zero-padded.
 */
export function openState(cafe: CafeRow, now: number): { isOpen: boolean; openUntil: string } {
  if (!cafe.opening_hours) {
    return { isOpen: cafe.is_open === 1, openUntil: cafe.open_until };
  }
  const hours = JSON.parse(cafe.opening_hours) as OpeningHours;
  const { day, time } = localTime(now, cafe.time_zone);
  const today = hours[day];
  const isOpen = today !== null && today.opens <= time && time < today.closes;
  return { isOpen, openUntil: isOpen ? today.closes : '' };
}

function invalid(field: string, message: string): never {
  throw new HttpError(400, 'invalid_field', `"${field}" ${message}`, { field });
}

function asTime(value: unknown, field: string, allowMidnight: boolean): string {
  const ok =
    typeof value === 'string' &&
    (/^([01]\d|2[0-3]):[0-5]\d$/.test(value) || (allowMidnight && value === '24:00'));
  if (!ok) invalid(field, `must be a time like "07:30"${allowMidnight ? ' (or "24:00")' : ''}.`);
  return value as string;
}

/**
 * Checks opening hours from the app: every day, each an object { opens, closes } or null for
 * closed. An opening that ends after midnight isn't possible: close at "24:00" instead.
 */
export function parseOpeningHours(value: unknown): OpeningHours {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    invalid('openingHours', 'must be an object with a key for every day, mon to sun.');
  }
  const input = value as Record<string, unknown>;
  const hours = {} as OpeningHours;
  for (const day of DAYS) {
    const field = `openingHours.${day}`;
    const span = input[day];
    if (span === null) {
      hours[day] = null;
      continue;
    }
    if (typeof span !== 'object' || span === undefined || Array.isArray(span)) {
      invalid(field, 'must be { opens, closes }, or null when closed.');
    }
    const { opens, closes } = span as Record<string, unknown>;
    const from = asTime(opens, `${field}.opens`, false);
    const to = asTime(closes, `${field}.closes`, true);
    if (from >= to) invalid(field, 'must close after it opens.');
    hours[day] = { opens: from, closes: to };
  }
  return hours;
}
