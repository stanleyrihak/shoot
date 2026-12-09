import type { Cafe } from '@shoot/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';

import { type CafeChanges, type Seller, updateCafe } from '@/data/api';

/**
 * Changes the café: its details, opening hours, "Pause orders" and "Sell from here". The café
 * the server saved goes into the signed-in seller's details, so every screen shows it at once.
 * Then those details load again: a draft café's checklist (missingToGoLive) may be shorter now.
 */
export function useUpdateCafe() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (changes: CafeChanges) => updateCafe(changes),
    onSuccess: (cafe: Cafe) => {
      queryClient.setQueryData<Seller>(['seller-me'], (seller) =>
        seller ? { ...seller, cafe } : seller,
      );
      void queryClient.invalidateQueries({ queryKey: ['seller-me'] });
    },
  });
}
