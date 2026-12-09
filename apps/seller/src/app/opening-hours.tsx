import { ApiError, type OpeningHours, type Weekday } from '@shoot/shared';
import { Button, TextField, ThemedText, useTheme } from '@shoot/ui';
import { router } from 'expo-router';
import { useState } from 'react';
import { Switch, View } from 'react-native';

import { FormPage } from '@/components/form-page';
import { useUpdateCafe } from '@/data/use-update-cafe';
import { useSession } from '@/providers/session-provider';

const DAYS: { day: Weekday; label: string }[] = [
  { day: 'mon', label: 'Monday' },
  { day: 'tue', label: 'Tuesday' },
  { day: 'wed', label: 'Wednesday' },
  { day: 'thu', label: 'Thursday' },
  { day: 'fri', label: 'Friday' },
  { day: 'sat', label: 'Saturday' },
  { day: 'sun', label: 'Sunday' },
];

type DayForm = { open: boolean; opens: string; closes: string };

/** Where a café without hours starts: weekdays 8 to 17, Saturday 10 to 16, Sunday closed. */
const STARTING_HOURS: OpeningHours = {
  mon: { opens: '08:00', closes: '17:00' },
  tue: { opens: '08:00', closes: '17:00' },
  wed: { opens: '08:00', closes: '17:00' },
  thu: { opens: '08:00', closes: '17:00' },
  fri: { opens: '08:00', closes: '17:00' },
  sat: { opens: '10:00', closes: '16:00' },
  sun: null,
};

/**
 * "7:30", "07.30" (a Finnish phone types a point) → "07:30", the way the server stores times;
 * null when it isn't a time. Closing may be "24:00": open until midnight.
 */
function parseTime(text: string, closing: boolean) {
  const match = /^(\d{1,2})[:.](\d{2})$/.exec(text.trim());
  if (!match) return null;
  const time = `${match[1].padStart(2, '0')}:${match[2]}`;
  if (closing && time === '24:00') return time;
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(time) ? time : null;
}

/**
 * The café's week. The server decides from it, in the café's time zone, whether customers can
 * order right now: the phone's clock doesn't matter.
 */
export default function OpeningHoursScreen() {
  const cafe = useSession().seller?.cafe;
  if (!cafe) return null;
  return <HoursForm key={cafe.id} hours={cafe.openingHours ?? STARTING_HOURS} />;
}

function HoursForm({ hours }: { hours: OpeningHours }) {
  const update = useUpdateCafe();
  const [week, setWeek] = useState<Record<Weekday, DayForm>>(() => {
    const start = {} as Record<Weekday, DayForm>;
    for (const { day } of DAYS) {
      const span = hours[day];
      start[day] = span
        ? { open: true, opens: span.opens, closes: span.closes }
        : { open: false, opens: '08:00', closes: '17:00' };
    }
    return start;
  });

  /** The week as the server takes it, or null while a day's times aren't right. */
  const parsed = (() => {
    const result = {} as OpeningHours;
    for (const { day } of DAYS) {
      const { open, opens, closes } = week[day];
      if (!open) {
        result[day] = null;
        continue;
      }
      const from = parseTime(opens, false);
      const to = parseTime(closes, true);
      if (!from || !to || from >= to) return null;
      result[day] = { opens: from, closes: to };
    }
    return result;
  })();

  function change(day: Weekday, changes: Partial<DayForm>) {
    setWeek((current) => ({ ...current, [day]: { ...current[day], ...changes } }));
  }

  return (
    <FormPage
      title="Opening hours"
      lede="Customers can only order while you’re open. Close at 24:00 for midnight."
      backLabel="Back to the stand"
      busy={update.isPending}
      footer={
        <Button
          onPress={() =>
            parsed && update.mutate({ openingHours: parsed }, { onSuccess: () => router.back() })
          }
          disabled={!parsed}
          loading={update.isPending}
        >
          {'Save'}
        </Button>
      }
    >
      {DAYS.map(({ day, label }) => (
        <DayRow key={day} label={label} value={week[day]} onChange={(c) => change(day, c)} />
      ))}

      {update.isError && (
        <ThemedText color="error" accessibilityRole="alert">
          {update.error instanceof ApiError && update.error.status === 400
            ? update.error.message
            : 'It didn’t save. Check the connection and try again.'}
        </ThemedText>
      )}
    </FormPage>
  );
}

function DayRow(props: { label: string; value: DayForm; onChange: (c: Partial<DayForm>) => void }) {
  const theme = useTheme();
  const { open, opens, closes } = props.value;
  const from = parseTime(opens, false);
  const to = parseTime(closes, true);
  const problem = !open
    ? null
    : !from || !to
      ? 'Type times like 7:30 or 17:00.'
      : from >= to
        ? 'Closing must come after opening.'
        : null;

  return (
    <View
      style={{ gap: 8, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: theme.line }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44 }}>
        <ThemedText weight="semibold" style={{ flex: 1 }}>
          {props.label}
        </ThemedText>
        <ThemedText type="subhead" color="ink2">
          {open ? 'Open' : 'Closed'}
        </ThemedText>
        <Switch
          value={open}
          onValueChange={(next) => props.onChange({ open: next })}
          accessibilityLabel={`Open on ${props.label}`}
          trackColor={{ true: theme.success, false: theme.lineStrong }}
        />
      </View>
      {open && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <TextField
            value={opens}
            onChangeText={(text) => props.onChange({ opens: text })}
            keyboardType="numbers-and-punctuation"
            accessibilityLabel={`${props.label} opens at`}
            style={{ flex: 1 }}
          />
          <ThemedText color="ink2">{'to'}</ThemedText>
          <TextField
            value={closes}
            onChangeText={(text) => props.onChange({ closes: text })}
            keyboardType="numbers-and-punctuation"
            accessibilityLabel={`${props.label} closes at`}
            style={{ flex: 1 }}
          />
        </View>
      )}
      {problem && (
        <ThemedText type="caption" color="error">
          {problem}
        </ThemedText>
      )}
    </View>
  );
}
