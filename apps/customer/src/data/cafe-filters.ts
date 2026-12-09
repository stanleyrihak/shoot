import type { Cafe, CafeCategory, MenuItem } from '@shoot/shared';

import type { NearbyCafe } from '@/data/queries';

export type CafeFilterId = 'all' | CafeCategory | 'open';

/** The chips on the home screen, in display order. Add a filter here, not in the JSX. */
export const CAFE_FILTERS: { id: CafeFilterId; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'coffee', label: 'Coffee' },
  { id: 'pastry', label: 'Pastry' },
  { id: 'lunch', label: 'Lunch' },
  { id: 'open', label: 'Open now' },
];

/** The cafés that match a filter. Generic so a list of NearbyCafe stays NearbyCafe. */
export function filterCafes<T extends Cafe>(cafes: T[], filter: CafeFilterId): T[] {
  switch (filter) {
    case 'all':
      return cafes;
    case 'open':
      // The server knows: the seller opens the café, and it closes at its closing time.
      return cafes.filter((cafe) => cafe.isOpen);
    default:
      return cafes.filter((cafe) => cafe.categories.includes(filter));
  }
}

/** Why you can't order from a café right now. */
export type Unavailable = 'closed' | 'paused' | 'out-of-range';

/**
 * Null when you can order from the café now. Otherwise the one reason to show: closed
 * first (nothing else matters then), then paused, then too far away.
 */
export function unavailableReason(cafe: NearbyCafe): Unavailable | null {
  if (!cafe.isOpen) return 'closed';
  if (cafe.isPaused) return 'paused';
  if (!cafe.inRange) return 'out-of-range';
  return null;
}

/**
 * The cafés whose name, or one of whose products, contains `query`.
 * Ignores case and accents, so "cafe" finds "Café". An empty query keeps every café.
 */
export function searchCafes<T extends Cafe>(cafes: T[], query: string, items: MenuItem[]): T[] {
  const needle = normalize(query.trim());
  if (needle === '') {
    return cafes;
  }
  const cafeIdsWithMatch = new Set(
    items.filter((item) => normalize(item.name).includes(needle)).map((item) => item.cafeId),
  );
  return cafes.filter(
    (cafe) => normalize(cafe.name).includes(needle) || cafeIdsWithMatch.has(cafe.id),
  );
}

/** "Café" → "cafe": lower case, accents removed (NFD splits é into e and a combining mark). */
function normalize(text: string) {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}
