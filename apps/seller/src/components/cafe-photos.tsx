import type { Cafe } from '@shoot/shared';
import { Icon, Radius, ThemedText, useTheme } from '@shoot/ui';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { type Seller, uploadCafePhoto } from '@/data/api';
import { pickPhoto } from '@/photos/pick-photo';

type Kind = 'image' | 'cover';

/**
 * Picks a photo and uploads it as the café's `image` or `cover`. Resolves to null when the
 * seller cancels the picker. The café the server saved goes into the seller's details, which
 * then load again: the go-live checklist may be shorter now.
 */
function useCafePhoto(kind: Kind) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const photo = await pickPhoto(kind === 'image' ? [1, 1] : [16, 9]);
      return photo ? uploadCafePhoto(kind, photo) : null;
    },
    onSuccess: (cafe: Cafe | null) => {
      if (!cafe) return;
      queryClient.setQueryData<Seller>(['seller-me'], (seller) =>
        seller ? { ...seller, cafe } : seller,
      );
      void queryClient.invalidateQueries({ queryKey: ['seller-me'] });
    },
  });
}

/** The café's two photos on the Stand tab: tap one to change it. */
export function CafePhotos({ cafe }: { cafe: Cafe }) {
  return (
    <View style={{ gap: 8 }}>
      <ThemedText type="title" weight="bold" accessibilityRole="header">
        {'Photos'}
      </ThemedText>
      <View style={{ flexDirection: 'row', gap: 12 }}>
        <PhotoTile
          kind="image"
          url={cafe.image}
          label="Café photo"
          hint="On the café list"
          style={{ width: 120 }}
        />
        <PhotoTile
          kind="cover"
          url={cafe.coverImage}
          label="Cover"
          hint="At the top of your menu"
          style={{ flex: 1 }}
        />
      </View>
    </View>
  );
}

function PhotoTile(props: {
  kind: Kind;
  url: string;
  label: string;
  hint: string;
  style: { width?: number; flex?: number };
}) {
  const theme = useTheme();
  const upload = useCafePhoto(props.kind);

  return (
    <View style={[{ gap: 6 }, props.style]}>
      <Pressable
        onPress={() => upload.mutate()}
        disabled={upload.isPending}
        accessibilityRole="button"
        accessibilityLabel={props.url ? `Change the ${props.label}` : `Add a ${props.label}`}
        style={{
          height: 120,
          borderRadius: Radius.card,
          overflow: 'hidden',
          backgroundColor: theme.surfaceMuted,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {props.url ? (
          <Image
            source={{ uri: props.url }}
            contentFit="cover"
            style={{ width: '100%', height: '100%' }}
          />
        ) : (
          <Icon name="camera" color="ink2" />
        )}
        {upload.isPending && (
          <View
            style={[
              StyleSheet.absoluteFill,
              {
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: 'rgba(0, 0, 0, 0.3)',
              },
            ]}
          >
            <ActivityIndicator color="#fff" />
          </View>
        )}
      </Pressable>
      <ThemedText type="subhead" weight="semibold">
        {props.label}
      </ThemedText>
      <ThemedText type="caption" color={upload.isError ? 'error' : 'ink2'}>
        {upload.isError ? 'It didn’t upload. Tap to try again.' : props.hint}
      </ThemedText>
    </View>
  );
}
