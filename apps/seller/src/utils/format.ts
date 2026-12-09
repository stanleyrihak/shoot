import type { Order } from '@shoot/shared';

// Money, distances and times are written the same way in both apps and on the server.
export { formatDistance, formatPrice, formatWhen } from '@shoot/shared';

/** "3 items", counting quantities, not lines. */
export function itemCount(order: Order) {
  const count = order.lines.reduce((sum, line) => sum + line.quantity, 0);
  return count === 1 ? '1 item' : `${count} items`;
}
