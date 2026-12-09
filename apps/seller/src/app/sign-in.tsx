import { Button, FormScreen, TextField, ThemedText, Wordmark } from '@shoot/ui';
import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { useSession } from '@/providers/session-provider';

/**
 * Sellers sign in with their email and password. A new café signs up first, with the invite
 * code from Shoot (sign-up.tsx).
 */
export default function SignInScreen() {
  const { signIn } = useSession();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canSubmit = email.trim().length > 3 && password.length > 0;

  async function submit() {
    if (!canSubmit || busy) return;
    setBusy(true);
    setError(null);
    try {
      await signIn(email.trim(), password);
      // No navigation here: signing in flips the session, and the layout shows the tabs.
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'We couldn’t sign you in.');
      setBusy(false);
    }
  }

  return (
    <FormScreen
      title="Sign in to your café"
      lede="Use the email and password your café was given."
      footer={
        <>
          <Button onPress={submit} disabled={!canSubmit} loading={busy}>
            {'Sign in'}
          </Button>
          <Button variant="text" onPress={() => router.push('/sign-up')} disabled={busy}>
            {'New café? Sign up with an invite code'}
          </Button>
        </>
      }
    >
      <View style={{ marginTop: 24, gap: 16 }}>
        <View style={{ alignSelf: 'flex-start' }}>
          <Wordmark width={120} />
        </View>
        <View style={{ gap: 8 }}>
          <ThemedText type="subhead" weight="semibold">
            {'Email'}
          </ThemedText>
          <TextField
            value={email}
            onChangeText={(text) => {
              setEmail(text);
              setError(null);
            }}
            placeholder="cafe@example.com"
            keyboardType="email-address"
            autoCapitalize="none"
            autoComplete="email"
            textContentType="username"
            accessibilityLabel="Email"
            autoFocus
          />
        </View>
        <View style={{ gap: 8 }}>
          <ThemedText type="subhead" weight="semibold">
            {'Password'}
          </ThemedText>
          <TextField
            value={password}
            onChangeText={(text) => {
              setPassword(text);
              setError(null);
            }}
            onSubmitEditing={submit}
            secureTextEntry
            autoComplete="current-password"
            textContentType="password"
            accessibilityLabel="Password"
          />
        </View>
        {error && (
          <ThemedText type="subhead" color="error" accessibilityRole="alert">
            {error}
          </ThemedText>
        )}
      </View>
    </FormScreen>
  );
}
