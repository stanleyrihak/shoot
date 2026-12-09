import type { TabTriggerSlotProps } from 'expo-router/ui';
import type { ComponentRef, Ref } from 'react';
import { Pressable, View } from 'react-native';

import { useTheme } from '../hooks/use-theme';
import { Icon, type IconName } from './icon';
import { ThemedText } from './themed-text';

const PILL_HEIGHT = 32;

type Props = TabTriggerSlotProps & {
  icon: IconName;
  label: string;
  ref?: Ref<ComponentRef<typeof Pressable>>;
};

export function TabButton({ icon, label, isFocused, ...props }: Props) {
  const theme = useTheme();

  return (
    <Pressable
      {...props}
      accessibilityRole="tab"
      accessibilityState={{ selected: isFocused }}
      accessibilityLabel={label}
      style={{ flex: 1, alignItems: 'center', gap: 4, paddingVertical: 4, minHeight: 52 }}
    >
      <View
        style={{
          width: 60,
          height: PILL_HEIGHT,
          // Android drew this pill square. Half the height instead of Radius.pill (999), and
          // overflow hidden, so Android clips the background to the rounded shape.
          borderRadius: PILL_HEIGHT / 2,
          overflow: 'hidden',
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: isFocused ? theme.accent : 'transparent',
        }}
      >
        <Icon name={icon} color={isFocused ? 'onAccent' : 'ink2'} />
      </View>
      <ThemedText
        type="micro"
        weight={isFocused ? 'semibold' : 'medium'}
        color={isFocused ? 'ink' : 'ink2'}
      >
        {label}
      </ThemedText>
    </Pressable>
  );
}
