import { ApiError, type Cafe } from '@shoot/shared';
import { Button, Icon, Radius, Shadow, ThemedText, useTheme } from '@shoot/ui';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { type Href, router } from 'expo-router';
import { Pressable, View } from 'react-native';

import { type GoLiveStep, publishCafe, type Seller } from '@/data/api';

/** Each step, in the server's order, and where the seller does it (null: on this tab). */
const STEPS: { step: GoLiveStep; label: string; href: Href | null }[] = [
  { step: 'phone', label: 'A phone number', href: '/cafe-details' },
  { step: 'location', label: 'Your selling point (Sell from here)', href: '/stand-location' },
  { step: 'openingHours', label: 'Opening hours', href: '/opening-hours' },
  { step: 'menu', label: 'At least one menu item', href: '/menu' },
  { step: 'image', label: 'A café photo (Photos, below)', href: null },
  { step: 'cover', label: 'A cover photo (Photos, below)', href: null },
  { step: 'payments', label: 'Payments set up with Stripe (below)', href: null },
];

/**
 * A café that signed up is a draft: customers don't see it yet. This card lists what it still
 * needs (the server's missingToGoLive) and goes live once nothing is missing. Shown only while
 * the café is a draft.
 */
export function GoLiveCard({ seller }: { seller: Seller }) {
  const theme = useTheme();
  const queryClient = useQueryClient();
  const missing = new Set(seller.missingToGoLive);

  const publish = useMutation({
    mutationFn: publishCafe,
    onSuccess: (cafe: Cafe) => {
      queryClient.setQueryData<Seller>(['seller-me'], (current) =>
        current ? { ...current, cafe, missingToGoLive: [] } : current,
      );
    },
    // Refused or not, the checklist loads again: Stripe may have changed its answer.
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['seller-me'] }),
  });

  return (
    <View
      style={{
        gap: 12,
        padding: 16,
        borderRadius: Radius.card,
        backgroundColor: theme.surface,
        boxShadow: Shadow.card,
      }}
    >
      <View style={{ gap: 2 }}>
        <ThemedText weight="semibold">{'Not live yet'}</ThemedText>
        <ThemedText type="subhead" color="ink2">
          {missing.size > 0
            ? 'Customers see your café once all of this is done.'
            : 'All done. Go live, and customers nearby can order.'}
        </ThemedText>
      </View>

      <View style={{ gap: 4 }}>
        {STEPS.map(({ step, label, href }) => {
          const done = !missing.has(step);
          const row = (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 36 }}>
              <View
                style={{
                  width: 22,
                  height: 22,
                  borderRadius: 11,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: done ? theme.success : 'transparent',
                  borderWidth: done ? 0 : 1.5,
                  borderColor: theme.lineStrong,
                }}
              >
                {done && <Icon name="check" size="sm" color="onSuccess" bold />}
              </View>
              <ThemedText type="subhead" color={done ? 'ink2' : 'ink'} style={{ flex: 1 }}>
                {label}
              </ThemedText>
              {!done && href && <Icon name="arrow" size="sm" color="ink2" />}
            </View>
          );
          return !done && href ? (
            <Pressable
              key={step}
              onPress={() => router.push(href)}
              accessibilityRole="button"
              accessibilityLabel={`${label}: still to do`}
            >
              {row}
            </Pressable>
          ) : (
            <View key={step} accessibilityLabel={`${label}: ${done ? 'done' : 'still to do'}`}>
              {row}
            </View>
          );
        })}
      </View>

      {publish.isError && (
        <ThemedText type="caption" color="error" accessibilityRole="alert">
          {publish.error instanceof ApiError && publish.error.code === 'not_ready'
            ? publish.error.message
            : 'That didn’t work. Check the connection and try again.'}
        </ThemedText>
      )}
      <Button
        onPress={() => publish.mutate()}
        disabled={missing.size > 0}
        loading={publish.isPending}
      >
        {'Go live'}
      </Button>
    </View>
  );
}
