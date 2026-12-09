import { Radius, ThemedText, useTheme } from '@shoot/ui';
import { Pressable } from 'react-native';

type Props = {
  label: string;
  selected: boolean;
  onPress: () => void;
};

/** A choice chip, the same as the customer app's filters: selected is the inverse of normal. */
export function Chip({ label, selected, onPress }: Props) {
  const theme = useTheme();

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      style={({ pressed }) => [
        {
          minHeight: 44,
          paddingHorizontal: 16,
          borderRadius: Radius.pill,
          borderWidth: 1.5,
          justifyContent: 'center',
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
