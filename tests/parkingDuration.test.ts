import assert from 'node:assert/strict';
import test from 'node:test';
import {
  formatEntryDateTimeFull,
  formatEntryDateTimeShort,
  formatParkedDuration,
  isOvernightParked,
  OVERNIGHT_THRESHOLD_MS,
} from '../src/utils/parkingDuration';

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

test('OVERNIGHT_THRESHOLD_MS is exactly 24 hours in milliseconds', () => {
  assert.equal(OVERNIGHT_THRESHOLD_MS, 24 * 60 * 60 * 1000);
});

test('isOvernightParked handles boundary around 24 hours and invalid dates', () => {
  const nowMs = Date.parse('2026-12-05T10:00:00.000Z');

  const almost24h = new Date(nowMs - (23 * HOUR_MS + 59 * MINUTE_MS)).toISOString();
  assert.equal(isOvernightParked(almost24h, nowMs), false);
  assert.equal(formatParkedDuration(almost24h, nowMs), '23 jam 59 mnt');

  const exact24h = new Date(nowMs - 24 * HOUR_MS).toISOString();
  assert.equal(isOvernightParked(exact24h, nowMs), true);
  assert.equal(formatParkedDuration(exact24h, nowMs), '1 hr');

  const over24hByOneMinute = new Date(nowMs - (24 * HOUR_MS + MINUTE_MS)).toISOString();
  assert.equal(isOvernightParked(over24hByOneMinute, nowMs), true);
  assert.equal(formatParkedDuration(over24hByOneMinute, nowMs), '1 hr');

  const fiftyHours = new Date(nowMs - 50 * HOUR_MS).toISOString();
  assert.equal(isOvernightParked(fiftyHours, nowMs), true);
  assert.equal(formatParkedDuration(fiftyHours, nowMs), '2 hr 2 jam');

  assert.equal(isOvernightParked('invalid-date', nowMs), false);
  assert.equal(formatParkedDuration('invalid-date', nowMs), '-');
});

test('formatParkedDuration handles under 1 hour, exact hours, and negative diffs safely', () => {
  const nowMs = Date.parse('2026-12-05T10:00:00.000Z');

  const fortyFiveMins = new Date(nowMs - 45 * MINUTE_MS).toISOString();
  assert.equal(formatParkedDuration(fortyFiveMins, nowMs), '45 mnt');

  const fiveHoursTwenty = new Date(nowMs - (5 * HOUR_MS + 20 * MINUTE_MS)).toISOString();
  assert.equal(formatParkedDuration(fiveHoursTwenty, nowMs), '5 jam 20 mnt');

  const futureEntry = new Date(nowMs + 5 * MINUTE_MS).toISOString();
  assert.equal(formatParkedDuration(futureEntry, nowMs), '0 mnt');
});

test('formatEntryDateTimeShort and formatEntryDateTimeFull format same-day vs cross-day entries', () => {
  const nowDate = new Date(2026, 11, 5, 14, 30, 0);
  const sameDayEntry = new Date(2026, 11, 5, 8, 48, 0).toISOString();
  const prevDayEntry = new Date(2026, 11, 4, 8, 48, 0).toISOString();

  assert.equal(formatEntryDateTimeShort(sameDayEntry, nowDate.getTime()), '08.48');
  assert.equal(formatEntryDateTimeShort(prevDayEntry, nowDate.getTime()), '04/12 08.48');
  assert.equal(formatEntryDateTimeFull(prevDayEntry), '04/12 08:48');
  assert.equal(formatEntryDateTimeShort('invalid-date', nowDate.getTime()), 'invalid-date');
});
