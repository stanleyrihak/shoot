import { useQueryClient } from '@tanstack/react-query';

import { getCafes } from '@/data/api';
import { type Unavailable, unavailableReason } from '@/data/cafe-filters';
import { type NearbyCafe, withDistance } from '@/data/queries';
import { useUserLocation } from '@/hooks/use-user-location';

export type Availability = { cafe: NearbyCafe; reason: Unavailable | null };

/**
 * Asks the server how a café is right now: open, paused, in range. Before "Order again" and
 * at "Go to checkout", so a closed café is said early, not when the order is sent.
 *
 * Undefined when it can't tell (no position yet, no connection): then go on, the server
 * checks again when the order arrives.
 */
export function useCafeAvailability() {
  const queryClient = useQueryClient();
  const location = useUserLocation();

  return async (cafeId: string): Promise<Availability | undefined> => {
    const near = location.data;
    if (!near) return undefined;
    try {
      // The same key as useNearbyCafes, so Home and the menu get the news too.
      const cafes = await queryClient.query({
        queryKey: ['cafes', near],
        queryFn: () => getCafes(near),
        staleTime: 0,
      });
      const cafe = withDistance(cafes, near).find((candidate) => candidate.id === cafeId);
      return cafe && { cafe, reason: unavailableReason(cafe) };
    } catch {
      return undefined;
    }
  };
}
