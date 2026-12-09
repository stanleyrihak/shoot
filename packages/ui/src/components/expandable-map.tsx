import type { Coordinates } from '@shoot/shared';
import { type ComponentProps, type ReactNode, useState } from 'react';
import { Linking, Modal, Platform, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Radius, Shadow } from '../constants/theme';
import { useTheme } from '../hooks/use-theme';
import { Button } from './button';
import { DeliveryMap } from './delivery-map';
import { Icon } from './icon';
import { ThemedText } from './themed-text';

type Props = Omit<ComponentProps<typeof DeliveryMap>, 'interactive'> & {
  /** The heading of the full-screen map. */
  title: string;
  /** Shown under the heading on the full-screen map, like the time left to accept. */
  banner?: ReactNode;
  /** Adds "Open in Maps": walking directions there in Apple Maps or Google Maps. */
  directionsTo?: Coordinates;
};

/** Walking directions in the phone's own maps app. */
function openDirections({ latitude, longitude }: Coordinates) {
  const url =
    Platform.OS === 'ios'
      ? `https://maps.apple.com/?daddr=${latitude},${longitude}&dirflg=w`
      : `https://www.google.com/maps/dir/?api=1&destination=${latitude},${longitude}&travelmode=walking`;
  void Linking.openURL(url);
}

/**
 * A map in a page that opens on the whole screen: the ⤢ button, or on Android a tap
 * anywhere on it.
 *
 * Why Android's small map doesn't move: inside a ScrollView, Android hands every vertical
 * drag to the scrolling page (it intercepts the touch), so the map only jerked sideways.
 * There the small map is still, and the full-screen one, outside any ScrollView, moves freely.
 * iOS shares the touch between the two, so its small map stays interactive.
 */
export function ExpandableMap({ title, banner, directionsTo, style, ...map }: Props) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const [open, setOpen] = useState(false);
  const android = Platform.OS === 'android';

  return (
    <View style={style}>
      <DeliveryMap {...map} interactive={!android} style={{ flex: 1 }} />
      {android && (
        <Pressable
          onPress={() => setOpen(true)}
          accessibilityRole="button"
          accessibilityLabel="Open the map on the whole screen"
          style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 }}
        />
      )}
      <Pressable
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel="Open the map on the whole screen"
        hitSlop={8}
        style={{
          position: 'absolute',
          top: 10,
          right: 10,
          width: 40,
          height: 40,
          borderRadius: 20,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: theme.surface,
          boxShadow: Shadow.card,
        }}
      >
        <Icon name="expand" size="sm" />
      </Pressable>

      <Modal
        visible={open}
        animationType="slide"
        presentationStyle="fullScreen"
        statusBarTranslucent
        onRequestClose={() => setOpen(false)}
      >
        <View style={{ flex: 1, backgroundColor: theme.bg }}>
          <DeliveryMap {...map} style={{ flex: 1, borderRadius: 0 }} />
          <View
            style={{
              position: 'absolute',
              top: insets.top + 8,
              left: 16,
              right: 16,
              flexDirection: 'row',
              alignItems: 'flex-start',
              gap: 12,
              padding: 12,
              paddingLeft: 16,
              borderRadius: Radius.card,
              backgroundColor: theme.surface,
              boxShadow: Shadow.card,
            }}
          >
            <View style={{ flex: 1, gap: 2, paddingTop: 2 }}>
              <ThemedText weight="semibold">{title}</ThemedText>
              {banner}
            </View>
            <Pressable
              onPress={() => setOpen(false)}
              accessibilityRole="button"
              accessibilityLabel="Close the map"
              hitSlop={8}
              style={{
                width: 40,
                height: 40,
                borderRadius: 20,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: theme.surface2,
              }}
            >
              <Icon name="x" size="sm" />
            </Pressable>
          </View>
          {directionsTo && (
            <View style={{ position: 'absolute', left: 24, right: 24, bottom: insets.bottom + 16 }}>
              <Button icon="walk" onPress={() => openDirections(directionsTo)}>
                {'Open in Maps'}
              </Button>
            </View>
          )}
        </View>
      </Modal>
    </View>
  );
}
