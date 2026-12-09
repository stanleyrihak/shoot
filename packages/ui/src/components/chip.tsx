import { Pressable } from 'react-native';

import { useTheme } from '../hooks/use-theme';
import { ThemedText } from './themed-text';

type Props = {
  label: string;
  selected: boolean;
  onPress: () => void;
  /** "radio" when the chips pick one option, like a menu section. */
  role?: 'button' | 'radio';
};

/** A chip from the design (`.chip`, and `.chip[aria-pressed="true"]` when selected). */
export function Chip({ label, selected, onPress, role = 'button' }: Props) {
  const theme = useTheme();

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole={role}
      accessibilityState={role === 'radio' ? { checked: selected } : { selected }}
      style={({ pressed }) => [
        {
          minHeight: 44,
          paddingHorizontal: 16,
          // Half the height: Android can draw a far larger radius (Radius.pill) square.
          borderRadius: 22,
          borderWidth: 1.5,
          justifyContent: 'center',
          // Selected is the inverse of normal, so it reads without relying on colour.
          backgroundColor: selected ? theme.ink : theme.surface,
          borderColor: selected ? theme.ink : theme.lineStrong,
        },
        pressed && { transform: [{ scale: 0.97 }] },
      ]}
    >
      <ThemedText
        type="subhead"
        weight={selected ? 'semibold' : 'medium'}
        color={selected ? 'inkInverse' : 'ink'}
      >
        {label}
      </ThemedText>
    </Pressable>
  );
}
