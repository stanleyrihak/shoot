import { Icon } from '@shoot/ui';
import { router } from 'expo-router';
import { Pressable } from 'react-native';

/** The back arrow at the top of a full screen, like "Sell from here" has. */
export function BackButton({ label = 'Back', disabled }: { label?: string; disabled?: boolean }) {
  return (
    <Pressable
      onPress={() => router.back()}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={12}
      style={{ alignSelf: 'flex-start', paddingVertical: 8 }}
    >
      <Icon name="back" />
    </Pressable>
  );
}
