import type { MenuItem } from '@shoot/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';

import {
  createMenuItem,
  deleteMenuItem,
  type MenuItemChanges,
  type NewMenuItem,
  updateMenuItem,
  uploadMenuItemPhoto,
} from '@/data/api';
import { MENU_KEY } from '@/data/queries';
import { pickPhoto } from '@/photos/pick-photo';

/**
 * A new item at the end of the menu. The seller's details load again afterwards: a draft café's
 * go-live checklist needs a menu item.
 */
export function useCreateMenuItem() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (item: NewMenuItem) => createMenuItem(item),
    onSuccess: (item) => {
      queryClient.setQueryData<MenuItem[]>(MENU_KEY, (items) => (items ? [...items, item] : items));
      void queryClient.invalidateQueries({ queryKey: ['seller-me'] });
    },
  });
}

/** Takes an item off the menu for good. Past orders keep their copy. */
export function useDeleteMenuItem() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => deleteMenuItem(id),
    onSuccess: (_nothing, id) => {
      queryClient.setQueryData<MenuItem[]>(MENU_KEY, (items) =>
        items?.filter((item) => item.id !== id),
      );
      void queryClient.invalidateQueries({ queryKey: ['seller-me'] });
    },
  });
}

/** Picks a photo for the item and uploads it. Null when the seller cancels the picker. */
export function useMenuItemPhoto(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const photo = await pickPhoto([4, 3]);
      return photo ? uploadMenuItemPhoto(id, photo) : null;
    },
    onSuccess: (item: MenuItem | null) => {
      if (item) queryClient.setQueryData<MenuItem[]>(MENU_KEY, (items) => replaceItem(items, item));
    },
  });
}

function replaceItem(items: MenuItem[] | undefined, item: MenuItem) {
  return items?.map((candidate) => (candidate.id === item.id ? item : candidate));
}

/**
 * Changes one menu item. The list changes at once (the switch moves under the finger).
 * Changes to one item go to the server one after another (`scope`), in the order tapped, so
 * the server ends up with the last tap. Only when none are left does the list take the
 * server's answer (a refetch): an earlier answer arriving mid-way must not flip the switch back.
 */
export function useUpdateMenuItem(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (changes: MenuItemChanges) => updateMenuItem(id, changes),
    onMutate: async (changes) => {
      await queryClient.cancelQueries({ queryKey: MENU_KEY });
      const before = queryClient.getQueryData<MenuItem[]>(MENU_KEY);
      const item = before?.find((candidate) => candidate.id === id);
      if (item) {
        queryClient.setQueryData<MenuItem[]>(
          MENU_KEY,
          replaceItem(before, { ...item, ...changes }),
        );
      }
      return { item };
    },
    onError: (_error, _changes, context) => {
      if (context?.item) {
        const item = context.item;
        queryClient.setQueryData<MenuItem[]>(MENU_KEY, (items) => replaceItem(items, item));
      }
    },
    onSuccess: (item) => {
      queryClient.setQueryData<MenuItem[]>(MENU_KEY, (items) => replaceItem(items, item));
    },
  });
}
