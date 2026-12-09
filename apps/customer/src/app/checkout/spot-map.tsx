import { Button, DeliveryMap, type MapPlace, SheetContent, ThemedText } from '@shoot/ui';
import { router } from 'expo-router';

import { PrivacyNote } from '@/components/privacy-note';
import { useNearbyCafe } from '@/data/queries';
import { useUserLocation } from '@/hooks/use-user-location';
import { useCart } from '@/providers/cart-provider';
import { formatDistance } from '@/utils/format';

/**
 * 2.3b Your spot, as a native form sheet over 2.3 (set up in checkout/_layout.tsx): a real
 * map with the café, its delivery area and you.
 * The sheet sizes itself to this content ('fitToContents'), so nothing here uses flex: 1.
 */
export default function SpotMapSheet() {
  const cart = useCart();
  const { cafe } = useNearbyCafe(cart.cafeId ?? '');
  // Same query as on Home, so this is read from the cache, not fetched again.
  const location = useUserLocation();

  if (!cafe) {
    return null;
  }

  // The café, and you once your position is known. Your marker is where the order would come.
  const places: MapPlace[] = [
    { id: 'cafe', kind: 'cafe', coordinates: cafe.coordinates, title: cafe.name },
  ];
  if (location.data) {
    places.push({ id: 'you', kind: 'spot', coordinates: location.data, title: 'You' });
  }

  const distance = formatDistance(cafe.distanceM);
  const radius = formatDistance(cafe.radiusM);
  const summary = cafe.inRange
    ? `${distance} from ${cafe.name}, inside its ${radius} delivery area.`
    : `${distance} from ${cafe.name}, outside its ${radius} delivery area.`;

  return (
    <SheetContent style={{ paddingHorizontal: 20, gap: 14 }}>
      <ThemedText type="title" weight="bold" accessibilityRole="header">
        {'Your spot'}
      </ThemedText>
      <ThemedText color="ink2" style={{ fontVariant: ['tabular-nums'] }}>
        {summary}
      </ThemedText>
      <DeliveryMap
        places={places}
        dots={[]}
        showMyLocation={false}
        area={{ center: cafe.coordinates, radiusM: cafe.radiusM }}
        style={{ height: 260 }}
        accessibilityLabel={`Map: ${summary}`}
      />
      <PrivacyNote lead={`Only ${cafe.name} sees your location,`} text="and only until delivery." />
      <Button onPress={() => router.back()} style={{ marginTop: 4 }}>
        {'Done'}
      </Button>
    </SheetContent>
  );
}
