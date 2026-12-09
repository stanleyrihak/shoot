import assert from 'node:assert/strict';
import { test } from 'node:test';

import { formatDistance, formatPrice, formatWhen } from '../src/format.ts';

test('formatPrice writes Slovak euros: comma, sign after, no space', () => {
  assert.equal(formatPrice(420), '4,20€');
  assert.equal(formatPrice(50), '0,50€');
  assert.equal(formatPrice(1310), '13,10€');
});

test('formatDistance writes metres, then kilometres with a comma, no space', () => {
  assert.equal(formatDistance(45.3), '45m');
  assert.equal(formatDistance(999), '999m');
  assert.equal(formatDistance(1000), '1km');
  assert.equal(formatDistance(1250), '1,3km');
  assert.equal(formatDistance(2000), '2km');
});

// Local times, so the test passes in any time zone.
const NOW = new Date(2026, 11, 9, 18, 30).getTime(); // Wednesday 9 Dec 2026, 18:30

test('formatWhen: minutes for the last hour', () => {
  assert.equal(formatWhen(new Date(2026, 11, 9, 18, 29, 40).toISOString(), NOW), 'just now');
  assert.equal(formatWhen(new Date(2026, 11, 9, 18, 18).toISOString(), NOW), '12 min ago');
});

test('formatWhen: clock time today, "Yesterday" and the weekday this week', () => {
  assert.equal(formatWhen(new Date(2026, 11, 9, 9, 5).toISOString(), NOW), '9:05');
  assert.equal(formatWhen(new Date(2026, 11, 8, 14, 32).toISOString(), NOW), 'Yesterday 14:32');
  assert.equal(formatWhen(new Date(2026, 11, 7, 14, 32).toISOString(), NOW), 'Mon 14:32');
});

test('formatWhen: the date for anything a week or more ago', () => {
  assert.equal(formatWhen(new Date(2026, 11, 2, 14, 32).toISOString(), NOW), '2 Dec 14:32');
  assert.equal(formatWhen(new Date(2026, 10, 23, 8, 0).toISOString(), NOW), '23 Nov 8:00');
});
