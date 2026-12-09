import { Button, Radius, Shadow, ThemedText, useTheme } from '@shoot/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { View } from 'react-native';

import { getPayments, type PaymentsStatus, startPaymentsSetup } from '@/data/api';

export const PAYMENTS_KEY = ['seller-payments'] as const;

const TEXT: Record<PaymentsStatus, { title: string; text: string; button?: string }> = {
  not_started: {
    title: 'Payments',
    text: 'Customers pay your café directly, through Stripe. Stripe asks for your business, ID and bank details; Shoot never sees them.',
    button: 'Set up payments',
  },
  pending: {
    title: 'Payments: Stripe needs more',
    text: 'Stripe still needs some details before customers can pay you. It remembers what you filled in.',
    button: 'Continue with Stripe',
  },
  ready: {
    title: 'Payments: ready',
    text: 'Customers pay you directly. Stripe pays out to your bank; see it all at dashboard.stripe.com.',
  },
};

/**
 * "Set up payments": the café's own Stripe account. The server makes a fresh link to Stripe's
 * form on every tap (a link works once, for a few minutes). It opens in the phone's browser,
 * which comes back to this app's own address when the form is done. Then the status is asked
 * again: Stripe decides whether the café can take payments.
 */
export function PaymentsCard() {
  const theme = useTheme();
  const queryClient = useQueryClient();
  const payments = useQuery({ queryKey: PAYMENTS_KEY, queryFn: getPayments });

  const setUp = useMutation({
    mutationFn: async () => {
      // "shootseller://payments" in a real build, "exp://…/--/payments" in Expo Go.
      const returnTo = Linking.createURL('payments');
      const { url } = await startPaymentsSetup(returnTo);
      // Done, saved for later or closed: either way, the status below asks Stripe again.
      if (url) await WebBrowser.openAuthSessionAsync(url, returnTo);
    },
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: PAYMENTS_KEY }),
        queryClient.invalidateQueries({ queryKey: ['seller-me'] }),
      ]),
  });

  const status = payments.data?.status;
  const copy = status ? TEXT[status] : null;

  return (
    <View
      style={{
        gap: 8,
        padding: 16,
        borderRadius: Radius.card,
        backgroundColor: theme.surface,
        boxShadow: Shadow.card,
      }}
    >
      <ThemedText weight="semibold">{copy?.title ?? 'Payments'}</ThemedText>
      <ThemedText type="subhead" color="ink2">
        {payments.isError
          ? 'We couldn’t ask Stripe about your payments. Try again in a moment.'
          : (copy?.text ?? ' ')}
      </ThemedText>
      {setUp.isError && (
        <ThemedText type="caption" color="error" accessibilityRole="alert">
          {'Stripe didn’t open. Check the connection and try again.'}
        </ThemedText>
      )}
      {copy?.button && (
        <Button onPress={() => setUp.mutate()} loading={setUp.isPending} style={{ marginTop: 4 }}>
          {copy.button}
        </Button>
      )}
    </View>
  );
}
