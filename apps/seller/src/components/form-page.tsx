import { PageHeader, ThemedView } from '@shoot/ui';
import { type ReactNode } from 'react';
import { KeyboardAvoidingView, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BackButton } from '@/components/back-button';

const GUTTER = 24;

type Props = {
  title: string;
  lede?: string;
  backLabel?: string;
  /** While saving: the back arrow waits. */
  busy?: boolean;
  children: ReactNode;
  /** The buttons at the bottom, above the keyboard when it's open. */
  footer: ReactNode;
};

/**
 * A full screen with fields: a back arrow, a title, the fields scrolling under it (a long form
 * still fits a small phone with the keyboard open), and the buttons at the bottom.
 */
export function FormPage({ title, lede, backLabel, busy, children, footer }: Props) {
  const insets = useSafeAreaInsets();
  return (
    <ThemedView style={{ flex: 1 }}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{
            paddingTop: insets.top + 8,
            paddingHorizontal: GUTTER,
            paddingBottom: 24,
            gap: 16,
          }}
        >
          <BackButton label={backLabel} disabled={busy} />
          <PageHeader title={title} lede={lede} />
          {children}
        </ScrollView>
        <View
          style={{
            paddingHorizontal: GUTTER,
            paddingTop: 12,
            paddingBottom: insets.bottom + 16,
            gap: 12,
          }}
        >
          {footer}
        </View>
      </KeyboardAvoidingView>
    </ThemedView>
  );
}
