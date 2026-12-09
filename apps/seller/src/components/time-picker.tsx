import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { ThemedText, useTheme } from '@shoot/ui';
import { Platform, Pressable } from 'react-native';

type Props = {
  /** "18:00" */
  value: string;
  onChange: (value: string) => void;
  /** What the time is, for screen readers: "Opens at". */
  label: string;
  disabled?: boolean;
};

/** "18:00" as today's date at that time, which is what the native picker works with. */
function toDate(value: string) {
  const [hours, minutes] = value.split(':').map(Number);
  const date = new Date();
  date.setHours(hours, minutes, 0, 0);
  return date;
}

function toText(date: Date) {
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

/**
 * A time of day, like the opening or closing time. iOS shows its own compact time button, which opens the wheel; Android
 * has no inline picker, so a button opens the system's clock dialog.
 */
export function TimePicker({ value, onChange, label, disabled }: Props) {
  const theme = useTheme();

  if (Platform.OS === 'ios') {
    return (
      <DateTimePicker
        value={toDate(value)}
        mode="time"
        display="compact"
        // 24-hour like the rest of the app, whatever the phone's own setting.
        locale="en_GB"
        disabled={disabled}
        accessibilityLabel={label}
        accentColor={theme.accent}
        onChange={(event, date) => {
          if (event.type === 'set' && date) onChange(toText(date));
        }}
      />
    );
  }

  return (
    <Pressable
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={`${label} ${value}, change`}
      onPress={() =>
        DateTimePickerAndroid.open({
          value: toDate(value),
          mode: 'time',
          is24Hour: true,
          onChange: (event, date) => {
            if (event.type === 'set' && date) onChange(toText(date));
          },
        })
      }
      style={{
        minHeight: 44,
        paddingHorizontal: 14,
        justifyContent: 'center',
        borderRadius: 10,
        backgroundColor: theme.surface2,
      }}
    >
      <ThemedText weight="semibold" style={{ fontVariant: ['tabular-nums'] }}>
        {value}
      </ThemedText>
    </Pressable>
  );
}
