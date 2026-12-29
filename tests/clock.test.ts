import { expect, test } from 'vitest';
import { Clock, DEFAULT_TIME_CONTROL, formatClock, timeControlName } from '../src/chess/clock.ts';

test('starts after the first move, adds the increment, pauses and flags', () => {
  let now = 0;
  const clock = new Clock({ minutes: 5, increment: 3 }, () => now);
  now = 60_000;
  expect(clock.remaining('white')).toBe(300_000);
  clock.moved('white'); // the first move is free, with no increment
  expect(clock.remaining('white')).toBe(300_000);
  now += 10_000;
  expect(clock.remaining('black')).toBe(290_000);
  clock.moved('black');
  expect(clock.remaining('black')).toBe(293_000);
  now += 5_000;
  clock.stop();
  now += 99_000;
  expect(clock.remaining('white')).toBe(295_000);
  expect(clock.flagged()).toBeUndefined();
  clock.resume('white');
  now += 295_000;
  expect(clock.flagged()).toBe('white');
});

test('holding stops the clock without changing whose it is', () => {
  let now = 0;
  const clock = new Clock({ minutes: 5, increment: 3 }, () => now);
  clock.moved('white');
  now += 1_000;
  clock.hold();
  now += 60_000;
  expect(clock.remaining('black')).toBe(299_000);
  expect(clock.active).toBe('black');
  clock.release();
  now += 1_000;
  expect(clock.remaining('black')).toBe(298_000);
});

test('no clock is the default, and never runs out', () => {
  let now = 0;
  const clock = new Clock(DEFAULT_TIME_CONTROL, () => now);
  clock.moved('white');
  clock.hold();
  now += 5_000;
  clock.release();
  now += 1e12;
  clock.moved('black');
  now += 1e12;
  expect([clock.remaining('white'), clock.remaining('black')]).toEqual([Infinity, Infinity]);
  expect(clock.flagged()).toBeUndefined();
  expect(timeControlName(DEFAULT_TIME_CONTROL)).toBe('None');
});

test('clock text', () => {
  expect(formatClock(600_000)).toBe('10:00');
  expect(formatClock(59_001)).toBe('1:00');
  expect(formatClock(10_000)).toBe('0:10');
  expect(formatClock(9_990)).toBe('0:09.9');
  expect(formatClock(0)).toBe('0:00.0');
});
