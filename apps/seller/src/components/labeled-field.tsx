import { TextField, ThemedText } from '@shoot/ui';
import { type ComponentProps } from 'react';
import { View } from 'react-native';

type Props = ComponentProps<typeof TextField> & {
  label: string;
  /** A short line under the field: what to type, or why. */
  hint?: string;
};

/** A text field with its label above it, the way the sign-in screen lays out its fields. */
export function LabeledField({ label, hint, ...field }: Props) {
  return (
    <View style={{ gap: 8 }}>
      <ThemedText type="subhead" weight="semibold">
        {label}
      </ThemedText>
      <TextField accessibilityLabel={label} {...field} />
      {hint && (
        <ThemedText type="caption" color="ink2">
          {hint}
        </ThemedText>
      )}
    </View>
  );
}
