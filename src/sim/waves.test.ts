import { expect, test } from 'vitest';
import type { DeviceIo } from './devices';
import { createDialer } from './dialer';
import { createTimers } from './timers';
import { createMicrophone, createPulseSensor } from './waves';

function setUp(
  create: (io: DeviceIo) => { onRewire?: () => void },
  settings: Record<string, number>,
) {
  const timers = createTimers();
  let now = 0;
  let isGrounded = true;
  const levels: Record<string, boolean | number | null> = {};
  const values = settings;
  const device = create({
    isLow: () => false,
    isGrounded: () => isGrounded,
    isPowered: () => true,
    setting: (name) => values[name] ?? 0,
    drive: (pin, level) => {
      levels[pin] = level;
    },
    memory: undefined,
    slack: 0,
    now: () => now,
    at: timers.add,
  });
  const wait = (microseconds: number) => {
    const until = now + microseconds;
    for (let timer = timers.take(until); timer; timer = timers.take(until)) {
      now = Math.max(now, timer.at);
      timer.callback();
    }
    now = until;
  };
  return {
    levels,
    wait,
    operate: (next: Record<string, number>) => {
      Object.assign(values, next);
      device.onRewire?.();
    },
    unground: () => {
      isGrounded = false;
      device.onRewire?.();
    },
    /** What a pin does over time, looked at every so many microseconds. */
    record: (pin: string, duration: number, every: number) =>
      Array.from({ length: Math.round(duration / every) }, () => {
        wait(every);
        return levels[pin] ?? null;
      }),
  };
}

const swingOf = (samples: unknown[]) =>
  Math.max(...samples.map(Number)) - Math.min(...samples.map(Number));

test('a microphone swings further for a louder sound, and rests in silence', () => {
  const { record, operate } = setUp(createMicrophone(1), { loudness: 0 });
  const listen = () => swingOf(record('AOUT', 50_000, 100));
  expect(listen()).toBe(0);
  operate({ loudness: 40 });
  expect(listen()).toBeCloseTo(0.4, 2);
  operate({ loudness: 100 });
  expect(listen()).toBeCloseTo(1, 2);
  operate({ loudness: 0 });
  record('AOUT', 1000, 100);
  expect(listen()).toBe(0);
});

test('a larger microphone hears more', () => {
  const { record } = setUp(createMicrophone(2), { loudness: 40 });
  expect(swingOf(record('AOUT', 1000, 100))).toBe(0);
  const loud = setUp(createMicrophone(2), { loudness: 0 });
  loud.operate({ loudness: 40 });
  expect(swingOf(loud.record('AOUT', 50_000, 100))).toBeCloseTo(0.8, 2);
});

/** Counts how often the output rises above a level. */
const risesAbove = (samples: unknown[], level: number) =>
  samples.filter((s, i) => Number(s) >= level && Number(samples[i - 1] ?? 0) < level).length;

test('a pulse sensor rises once with each beat, also for digital inputs', () => {
  const { record, operate } = setUp(createPulseSensor, { rate: 60 });
  const minute = () => record('OUT', 60_000_000, 10_000);
  const calm = minute();
  expect(risesAbove(calm, 0.6)).toBe(60);
  // The Raspberry Pi reads a high level from here on.
  expect(risesAbove(calm, 0.5)).toBe(60);
  expect(Math.max(...calm.map(Number))).toBeGreaterThan(0.8);
  operate({ rate: 180 });
  const fast = risesAbove(minute(), 0.5);
  expect(fast).toBeGreaterThan(178);
  expect(fast).toBeLessThan(182);
});

test('a telephone dial opens its contact once per step on the way back', () => {
  const { record, operate, levels, unground } = setUp(createDialer, {});
  operate({});
  expect(levels).toEqual({ PULSE: false, DIAL: null });
  for (const steps of [3, 10]) {
    operate({ turned: 1 });
    expect(record('PULSE', 500_000, 5000).every((level) => level === false)).toBe(true);
    expect(levels.DIAL).toBe(false);
    operate({ returning: steps });
    // The drawing arrives before a slow program has seen all pulses.
    record('PULSE', 20_000, 5000);
    operate({ turned: 0, returning: 0 });
    const pulses = record('PULSE', steps * 100_000, 5000);
    expect(pulses.filter((level, i) => level === null && pulses[i - 1] !== null)).toHaveLength(
      steps,
    );
    record('PULSE', 200_000, 5000);
    expect(levels).toEqual({ PULSE: false, DIAL: null });
  }
  operate({ turned: 1 });
  unground();
  expect(levels).toEqual({ PULSE: null, DIAL: null });
});
