import assert from 'node:assert/strict';
import { test } from 'node:test';

import { customerCanCall, isClockTime, openingChange } from '../src/cafe.ts';

test('isClockTime takes 24-hour times only', () => {
  assert.equal(isClockTime('18:00'), true);
  assert.equal(isClockTime('07:30'), true);
  assert.equal(isClockTime('7:30'), false);
  assert.equal(isClockTime('24:00'), false);
  assert.equal(isClockTime('18:60'), false);
});

test('openingChange reports the opening or closing time that came since the last check', () => {
  const at = (day: number, h: number, m: number) => new Date(2026, 11, day, h, m);
  const hours = { opensAt: '08:00', closesAt: '18:00' };
  assert.equal(openingChange(hours, at(9, 7, 59), at(9, 8, 0)), 'open');
  assert.equal(openingChange(hours, at(9, 8, 0), at(9, 8, 1)), null);
  assert.equal(openingChange(hours, at(9, 17, 59), at(9, 18, 0)), 'close');
  assert.equal(openingChange(hours, at(9, 12, 0), at(9, 12, 1)), null);
  // The server was off overnight: the latest change wins.
  assert.equal(openingChange(hours, at(8, 17, 0), at(9, 9, 0)), 'open');
  assert.equal(openingChange(hours, at(8, 7, 0), at(8, 19, 0)), 'close');
  // Open past midnight: 20:00 to 02:00.
  const night = { opensAt: '20:00', closesAt: '02:00' };
  assert.equal(openingChange(night, at(9, 1, 59), at(9, 2, 0)), 'close');
  assert.equal(openingChange(night, at(9, 19, 59), at(9, 20, 0)), 'open');
});

test('the customer can call once the café has accepted, until delivery', () => {
  assert.equal(customerCanCall('received'), false);
  assert.equal(customerCanCall('preparing'), true);
  assert.equal(customerCanCall('on-the-way'), true);
  assert.equal(customerCanCall('delivered'), false);
});
