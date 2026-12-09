import { Button, PageHeader, ThemedText, ThemedView } from '@shoot/ui';
import { useState } from 'react';
import { KeyboardAvoidingView, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BackButton } from '@/components/back-button';
import { LabeledField } from '@/components/labeled-field';
import type { SignUpInput } from '@/data/api';
import { useSession } from '@/providers/session-provider';

const GUTTER = 24;

/**
 * A new café signs up with the invite code Shoot sent it. That creates the café, not yet shown
 * to customers, and signs its owner in: the Stand tab then shows what's left before going live.
 */
export default function SignUpScreen() {
  const insets = useSafeAreaInsets();
  const { signUp } = useSession();
  const [form, setForm] = useState<SignUpInput>({
    code: '',
    cafeName: '',
    name: '',
    email: '',
    password: '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function field(key: keyof SignUpInput) {
    return {
      value: form[key],
      onChangeText: (text: string) => {
        setForm((current) => ({ ...current, [key]: text }));
        setError(null);
      },
    };
  }

  const canSubmit =
    form.code.trim().length >= 8 &&
    form.cafeName.trim().length > 0 &&
    form.name.trim().length > 0 &&
    form.email.trim().length > 3 &&
    form.password.length >= 8;

  async function submit() {
    if (!canSubmit || busy) return;
    setBusy(true);
    setError(null);
    try {
      await signUp({
        code: form.code.trim(),
        cafeName: form.cafeName.trim(),
        name: form.name.trim(),
        email: form.email.trim(),
        password: form.password,
      });
      // No navigation here: signing up signs in, and the layout shows the tabs.
    } catch (caught) {
      // The server says what's wrong: a used code, a taken email.
      setError(caught instanceof Error ? caught.message : 'We couldn’t sign you up.');
      setBusy(false);
    }
  }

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
          <BackButton label="Back to sign-in" disabled={busy} />
          <PageHeader
            title="Sign up your café"
            lede="Use the invite code from Shoot. Customers see your café once you’ve set it up and gone live."
          />
          <LabeledField
            label="Invite code"
            placeholder="ABCD-EFGH"
            autoCapitalize="characters"
            autoCorrect={false}
            {...field('code')}
          />
          <LabeledField label="Café name" autoCapitalize="words" {...field('cafeName')} />
          <LabeledField
            label="Your name"
            autoCapitalize="words"
            autoComplete="name"
            textContentType="name"
            {...field('name')}
          />
          <LabeledField
            label="Email"
            placeholder="cafe@example.com"
            keyboardType="email-address"
            autoCapitalize="none"
            autoComplete="email"
            textContentType="username"
            {...field('email')}
          />
          <LabeledField
            label="Password"
            hint="At least 8 characters. You sign in with this email and password."
            secureTextEntry
            autoComplete="new-password"
            textContentType="newPassword"
            onSubmitEditing={submit}
            {...field('password')}
          />
          {error && (
            <ThemedText type="subhead" color="error" accessibilityRole="alert">
              {error}
            </ThemedText>
          )}
        </ScrollView>
        <View
          style={{ paddingHorizontal: GUTTER, paddingTop: 12, paddingBottom: insets.bottom + 16 }}
        >
          <Button onPress={submit} disabled={!canSubmit} loading={busy}>
            {'Sign up'}
          </Button>
        </View>
      </KeyboardAvoidingView>
    </ThemedView>
  );
}
