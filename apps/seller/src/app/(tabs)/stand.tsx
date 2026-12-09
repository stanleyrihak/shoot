import { ApiError, formatDistance, RADIUS_MAX_M, RADIUS_MIN_M } from '@shoot/shared';
import { Button, Radius, Shadow, TextField, ThemedText, ThemedView, useTheme } from '@shoot/ui';
import { useQueryClient } from '@tanstack/react-query';
import { router, useFocusEffect } from 'expo-router';
import { type ReactNode, useCallback, useState } from 'react';
import { ScrollView, Switch, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { TimePicker } from '@/components/time-picker';
import { useUpdateCafe } from '@/data/use-update-cafe';
import { useSession } from '@/providers/session-provider';

const GUTTER = 24;

/** What went wrong with a change on this tab, in words. */
function errorText(error: Error) {
  if (error instanceof ApiError && error.code === 'network') {
    return 'No connection to the server. Try again.';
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
  // The server opens and closes the café at its times: read it again each time the tab shows.
  useFocusEffect(
    useCallback(() => {
      void queryClient.invalidateQueries({ queryKey: ['seller-me'] });
    }, [queryClient]),
  );
  // While saving, the controls show what was asked for; then the server's answer.
  const asked = update.isPending ? update.variables : undefined;
  const paused = asked?.isPaused ?? cafe?.isPaused;
  const open = asked?.isOpen ?? cafe?.isOpen;
  const opensAt = asked?.opensAt ?? cafe?.opensAt ?? '08:00';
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
                  ? `Customers can order. Closes by itself at ${openUntil}.`
                  : `Closed: customers see the café, but can’t order. Opens by itself at ${opensAt}.`}
              </ThemedText>
            </View>
            <Switch
              value={open ?? false}
              disabled={!cafe}
              onValueChange={(isOpen) => update.mutate({ isOpen })}
              accessibilityLabel="Open"
              trackColor={{ true: theme.success, false: theme.lineStrong }}
            />
          </View>
          <TimeRow
            label="Opens at"
            value={opensAt}
            disabled={!cafe}
            onChange={(time) => update.mutate({ opensAt: time })}
          />
          <TimeRow
            label="Closes at"
            value={openUntil}
            disabled={!cafe}
            onChange={(time) => update.mutate({ openUntil: time })}
          />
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

        <DeliveryArea
          radiusM={radiusM}
          saving={update.isPending && asked?.radiusM !== undefined}
          onSave={(metres) => update.mutateAsync({ radiusM: metres })}
        />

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

/** One of the opening hours: its name, and the time to tap and change. */
function TimeRow({
  label,
  value,
  disabled,
  onChange,
}: {
  label: string;
  value: string;
  disabled: boolean;
  onChange: (time: string) => void;
}) {
  const theme = useTheme();
  return (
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
      <ThemedText style={{ flex: 1 }}>{label}</ThemedText>
      <TimePicker label={label} value={value} disabled={disabled} onChange={onChange} />
    </View>
  );
}

/** "350" as whole metres in the allowed range, or null. */
function metresFrom(text: string) {
  if (!/^\d+$/.test(text.trim())) return null;
  const metres = Number(text.trim());
  return metres >= RADIUS_MIN_M && metres <= RADIUS_MAX_M ? metres : null;
}

/** How far the café delivers: typed in metres, saved with the button. */
function DeliveryArea({
  radiusM,
  saving,
  onSave,
}: {
  radiusM: number | undefined;
  saving: boolean;
  onSave: (metres: number) => Promise<unknown>;
}) {
  // Null while not editing: the field shows the saved radius.
  const [draft, setDraft] = useState<string | null>(null);
  const text = draft ?? (radiusM === undefined ? '' : String(radiusM));
  const metres = metresFrom(text);
  const changed = draft !== null && metres !== radiusM;

  return (
    <Card>
      <View style={{ gap: 2 }}>
        <ThemedText weight="semibold">{'Delivery area'}</ThemedText>
        <ThemedText type="subhead" color="ink2">
          {radiusM
            ? `You bring orders up to ${formatDistance(radiusM)} from your stand. Orders already placed keep going.`
            : ' '}
        </ThemedText>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <TextField
            value={text}
            onChangeText={setDraft}
            keyboardType="number-pad"
            maxLength={4}
            accessibilityLabel="Delivery area in metres"
            style={{ flex: 1, fontVariant: ['tabular-nums'] }}
          />
          <ThemedText color="ink2">{'m'}</ThemedText>
        </View>
        <Button
          size="small"
          disabled={!changed || metres === null}
          loading={saving}
          onPress={() => {
            if (metres === null) return;
            onSave(metres).then(
              () => setDraft(null),
              () => {}, // The error shows at the top of the tab; the typed value stays.
            );
          }}
        >
          {'Save'}
        </Button>
      </View>
      {draft !== null && metres === null && (
        <ThemedText type="subhead" color="error" accessibilityRole="alert">
          {`Between ${formatDistance(RADIUS_MIN_M)} and ${formatDistance(RADIUS_MAX_M)}.`}
        </ThemedText>
      )}
    </Card>
  );
}
