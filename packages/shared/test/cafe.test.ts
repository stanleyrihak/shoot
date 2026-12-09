import assert from 'node:assert/strict';
import { test } from 'node:test';

import { customerCanCall, isClockTime, isPastClosing } from '../src/cafe.ts';

test('isClockTime takes 24-hour times only', () => {
  assert.equal(isClockTime('18:00'), true);
  assert.equal(isClockTime('07:30'), true);
  assert.equal(isClockTime('7:30'), false);
  assert.equal(isClockTime('24:00'), false);
  assert.equal(isClockTime('18:60'), false);
});

test('isPastClosing is true from the closing minute on', () => {
  const at = (h: number, m: number) => new Date(2026, 11, 9, h, m);
  assert.equal(isPastClosing('18:00', at(17, 59)), false);
  assert.equal(isPastClosing('18:00', at(18, 0)), true);
  assert.equal(isPastClosing('18:00', at(23, 10)), true);
});

test('the customer can call once the café has accepted, until delivery', () => {
  assert.equal(customerCanCall('received'), false);
  assert.equal(customerCanCall('preparing'), true);
  assert.equal(customerCanCall('on-the-way'), true);
  assert.equal(customerCanCall('delivered'), false);
});
