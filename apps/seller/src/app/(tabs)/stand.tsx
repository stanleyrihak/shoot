import { ApiError, formatDistance, RADIUS_CHOICES_M } from '@shoot/shared';
import { Button, Chip, Radius, Shadow, ThemedText, ThemedView, useTheme } from '@shoot/ui';
import { useQueryClient } from '@tanstack/react-query';
import { router, useFocusEffect } from 'expo-router';
import { type ReactNode, useCallback } from 'react';
import { ScrollView, Switch, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ClosingTimePicker } from '@/components/closing-time-picker';
import { useUpdateCafe } from '@/data/use-update-cafe';
import { useSession } from '@/providers/session-provider';

const GUTTER = 24;

/** What went wrong with a change on this tab, in words. */
function errorText(error: Error) {
  if (error instanceof ApiError && error.code === 'network') {
    return 'No connection to the server. Try again.';
  }
  if (error instanceof ApiError && error.code === 'closing_time_passed') {
    return 'That closing time has passed. Pick a later one.';
  }
  return 'That didn’t save. Try again.';
}

/** A white card with a shadow: one setting of the stand. */
function Card({ children }: { children: ReactNode }) {
  const theme = useTheme();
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
      {children}
    </View>
  );
}

/** The café: open or closed and until when, pause orders, delivery range, the stand's place. */
export default function StandScreen() {
  const insets = useSafeAreaInsets();
  const theme = useTheme();
  const { seller, signOut } = useSession();
  const update = useUpdateCafe();
  const cafe = seller?.cafe;
  const queryClient = useQueryClient();
  // The server closes the café at its closing time: read it again each time the tab shows.
  useFocusEffect(
    useCallback(() => {
      void queryClient.invalidateQueries({ queryKey: ['seller-me'] });
    }, [queryClient]),
  );
  // While saving, the controls show what was asked for; then the server's answer.
  const asked = update.isPending ? update.variables : undefined;
  const paused = asked?.isPaused ?? cafe?.isPaused;
  const open = asked?.isOpen ?? cafe?.isOpen;
  const openUntil = asked?.openUntil ?? cafe?.openUntil ?? '18:00';
  const radiusM = asked?.radiusM ?? cafe?.radiusM;

  return (
    <ThemedView style={{ flex: 1 }}>
      <ScrollView
        contentContainerStyle={{
          paddingTop: insets.top + 16,
          paddingHorizontal: GUTTER,
          paddingBottom: 24,
          gap: 24,
          flexGrow: 1,
        }}
      >
        <ThemedText type="headlineLarge" accessibilityRole="header">
          {'Stand'}
        </ThemedText>

        <View style={{ gap: 4 }}>
          <ThemedText type="title" weight="bold">
            {cafe?.name ?? ' '}
          </ThemedText>
          <ThemedText color="ink2">{cafe?.phone || ' '}</ThemedText>
        </View>

        {update.isError && (
          <ThemedText color="error" accessibilityRole="alert">
            {errorText(update.error)}
          </ThemedText>
        )}

        <Card>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <View style={{ flex: 1, gap: 2 }}>
              <ThemedText weight="semibold">{'Open'}</ThemedText>
              <ThemedText type="subhead" color="ink2">
                {open
                  ? `Open until ${openUntil}. Then the café closes by itself.`
                  : 'Closed: customers see the café, but can’t order.'}
              </ThemedText>
            </View>
            <Switch
              value={open ?? false}
              disabled={!cafe}
              onValueChange={(isOpen) => update.mutate({ isOpen, openUntil })}
              accessibilityLabel="Open"
              trackColor={{ true: theme.success, false: theme.lineStrong }}
            />
          </View>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 12,
              borderTopWidth: 1,
              borderTopColor: theme.line,
              paddingTop: 12,
            }}
          >
            <ThemedText style={{ flex: 1 }}>{'Closes at'}</ThemedText>
            <ClosingTimePicker
              value={openUntil}
              disabled={!cafe}
              onChange={(time) => update.mutate({ openUntil: time })}
            />
          </View>
        </Card>

        <Card>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <View style={{ flex: 1, gap: 2 }}>
              <ThemedText weight="semibold">{'Pause orders'}</ThemedText>
              <ThemedText type="subhead" color="ink2">
                {paused
                  ? 'Paused: customers see the café, but can’t order.'
                  : 'Customers can order now.'}
              </ThemedText>
            </View>
            <Switch
              value={paused ?? false}
              disabled={!cafe || !open}
              onValueChange={(isPaused) => update.mutate({ isPaused })}
              accessibilityLabel="Pause orders"
              trackColor={{ true: theme.accent, false: theme.lineStrong }}
            />
          </View>
        </Card>

        <Card>
          <View style={{ gap: 2 }}>
            <ThemedText weight="semibold">{'Delivery area'}</ThemedText>
            <ThemedText type="subhead" color="ink2">
              {radiusM
                ? `You bring orders up to ${formatDistance(radiusM)} from your stand. Orders already placed keep going.`
                : ' '}
            </ThemedText>
          </View>
          <View
            accessibilityRole="radiogroup"
            style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}
          >
            {RADIUS_CHOICES_M.map((choice) => (
              <Chip
                key={choice}
                role="radio"
                label={formatDistance(choice)}
                selected={choice === radiusM}
                onPress={() => cafe && update.mutate({ radiusM: choice })}
              />
            ))}
          </View>
        </Card>

        <View style={{ gap: 8 }}>
          <Button variant="secondary" icon="pin" onPress={() => router.push('/stand-location')}>
            {'Sell from here'}
          </Button>
          <ThemedText type="subhead" color="ink2">
            {'Moves your stand to where you are. The delivery area is measured from it.'}
          </ThemedText>
        </View>

        <View style={{ marginTop: 'auto', gap: 8 }}>
          <View>
            <ThemedText type="subhead" weight="semibold">
              {seller?.name ?? ' '}
            </ThemedText>
            <ThemedText type="subhead" color="ink2">
              {seller?.email ?? ' '}
            </ThemedText>
          </View>
          <Button variant="secondary" onPress={signOut}>
            {'Sign out'}
          </Button>
        </View>
      </ScrollView>
    </ThemedView>
  );
}
