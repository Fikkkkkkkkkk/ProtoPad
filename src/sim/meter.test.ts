import { expect, test } from 'vitest';
import { createMeter } from './meter';

/** Reads a signal every 16 ms, with times in microseconds. */
function readings(period: number, duty: number, count: number) {
  let now = 0;
  const isHigh = () => now % period < period * duty;
  const { update, read } = createMeter(() => now, isHigh);
  return Array.from({ length: count }, () => {
    for (let i = 0; i < 160; i++) {
      now += 100;
      update();
    }
    return read();
  });
}

test('a signal of 100 Hz has a steady level', () => {
  expect(new Set(readings(10_000, 0.25, 50).slice(1))).toEqual(new Set([0.25]));
});

test('a light that blinks slowly is on or off, and never half', () => {
  const levels = readings(960_000, 0.5, 120);
  expect(new Set(levels)).toEqual(new Set([0, 1]));
});
