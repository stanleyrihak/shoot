import { Icon, Radius, Shadow, ThemedText, useTheme } from '@shoot/ui';
import { Image } from 'expo-image';
import { Pressable, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';

import { type Unavailable, unavailableReason } from '@/data/cafe-filters';
import type { NearbyCafe } from '@/data/queries';
import { formatDistance, formatPrice } from '@/utils/format';

type Props = {
  cafe: NearbyCafe;
  onPress: () => void;
};

/** What an unavailable card says, for the eye and for VoiceOver/TalkBack. */
function reasonText(cafe: NearbyCafe, reason: Unavailable) {
  switch (reason) {
    case 'closed':
      return 'Closed';
    case 'paused':
      return 'Not taking orders right now';
    case 'out-of-range':
      return `Out of range: delivers within ${formatDistance(cafe.radiusM)}`;
  }
}

/**
 * Café card from the design (`.cafe`). An unavailable café (`.cafe.out`) is outlined
 * instead of raised, and says why you can't order: closed, paused, or out of range.
 */
export function CafeCard({ cafe, onPress }: Props) {
  const theme = useTheme();
  const distance = `${formatDistance(cafe.distanceM)} away`;
  const reason = unavailableReason(cafe);
  const available = reason === null;

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={
        available
          ? `${cafe.name}, ${distance}, ready in about ${cafe.readyInMin} minutes`
          : `${cafe.name}, ${distance}, ${reasonText(cafe, reason)}, browse only`
      }
      style={({ pressed }) => [
        {
          flexDirection: 'row',
          alignItems: 'center',
          gap: 14,
          padding: 12,
          paddingRight: 16,
          borderRadius: Radius.card,
          borderWidth: 1.5,
        },
        available
          ? { backgroundColor: theme.surface, borderColor: 'transparent', boxShadow: Shadow.card }
          : { borderColor: theme.lineStrong },
        pressed && { transform: [{ scale: 0.985 }] },
      ]}
    >
      <View
        style={{
          width: 84,
          height: 84,
          borderRadius: Radius.thumb,
          overflow: 'hidden',
          backgroundColor: available ? theme.surface2 : theme.surfaceMuted,
        }}
      >
        <Image
          source={cafe.image}
          contentFit="cover"
          style={{ flex: 1, opacity: available ? 1 : 0.6 }}
        />
      </View>

      <View style={{ flex: 1, gap: 4 }}>
        <ThemedText weight="bold" style={{ lineHeight: 21 }}>
          {cafe.name}
        </ThemedText>
        <MetaLine strong={distance} rest={available ? `Open until ${cafe.openUntil}` : undefined} />
        {available ? (
          <MetaLine
            strong={`Ready in ~${cafe.readyInMin} min`}
            rest={`Delivery ${formatPrice(cafe.deliveryFeeCents)}`}
          />
        ) : (
          <Reason cafe={cafe} reason={reason} />
        )}
      </View>
    </Pressable>
  );
}

/** One meta row: a bold part, then a lighter part. Wraps between the parts, never inside one. */
function MetaLine({ strong, rest }: { strong: string; rest?: string }) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 12 }}>
      <ThemedText type="subhead" weight="semibold" style={META_TEXT}>
        {strong}
      </ThemedText>
      {rest && (
        <ThemedText type="subhead" color="ink2" style={META_TEXT}>
          {rest}
        </ThemedText>
      )}
    </View>
  );
}

const META_TEXT = { lineHeight: 20, fontVariant: ['tabular-nums'] } as const;

/** Why you can't order: an icon, then the reason in words. */
function Reason({ cafe, reason }: { cafe: NearbyCafe; reason: Unavailable }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      {reason === 'out-of-range' ? <RangeRing /> : <Icon name="clock" size="xs" bold />}
      <ThemedText type="subhead" weight="semibold" style={{ flex: 1 }}>
        {reasonText(cafe, reason)}
      </ThemedText>
    </View>
  );
}

/** The dashed range ring (`.ring.out`). */
function RangeRing() {
  const theme = useTheme();

  return (
    <Svg width={18} height={18} viewBox="0 0 22 22">
      <Circle
        cx={11}
        cy={11}
        r={9}
        fill="none"
        stroke={theme.ink2}
        strokeWidth={2}
        strokeDasharray={[3, 3.2]}
      />
      <Circle cx={11} cy={11} r={3.5} fill="none" stroke={theme.ink2} strokeWidth={2} />
    </Svg>
  );
}
