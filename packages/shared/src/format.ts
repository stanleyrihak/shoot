// How both apps and the server write money, distances and times. Slovak style: a decimal
// comma and the unit right after the number ("4,20€", "500m", "1,3km").

/** 420 → "4,20€". Prices are stored in cents. */
export function formatPrice(cents: number) {
  return `${(cents / 100).toFixed(2).replace('.', ',')}€`;
}

/** 45.3 → "45m", 1250 → "1,3km", 2000 → "2km". */
export function formatDistance(metres: number) {
  if (metres < 1000) return `${Math.round(metres)}m`;
  const km = (metres / 1000).toFixed(1).replace(/\.0$/, '').replace('.', ',');
  return `${km}km`;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "9:05", like the clock on the phone. */
function clock(date: Date) {
  return `${date.getHours()}:${String(date.getMinutes()).padStart(2, '0')}`;
}

/** Midnight before `time`, in the phone's time zone. */
function startOfDay(time: number) {
  const day = new Date(time);
  day.setHours(0, 0, 0, 0);
  return day.getTime();
}

/**
 * When something happened, as short as still makes sense: "just now", "12 min ago" in the
 * last hour, then "14:32" today, "Yesterday 14:32", "Mon 14:32" within a week, "8 Dec 14:32".
 */
export function formatWhen(iso: string, now: number) {
  const time = Date.parse(iso);
  const minutes = Math.floor((now - time) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;

  const date = new Date(time);
  // Whole days between the two midnights. Math.round absorbs a summer-time hour.
  const days = Math.round((startOfDay(now) - startOfDay(time)) / 86_400_000);
  if (days === 0) return clock(date);
  if (days === 1) return `Yesterday ${clock(date)}`;
  if (days < 7) return `${WEEKDAYS[date.getDay()]} ${clock(date)}`;
  return `${date.getDate()} ${MONTHS[date.getMonth()]} ${clock(date)}`;
}
