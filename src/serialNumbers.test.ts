import { expect, test } from 'vitest';
import { keepEnd, MOST_READINGS, readNumbers, ticksFor, valueAt } from './serialNumbers';

const readingOf = (line: string) => readNumbers(`${line}\n`).readings[0];

test('numbers are found with and without names', () => {
  expect(readingOf('512')).toEqual({ 'Value 1': 512 });
  expect(readingOf('1.5, -2\t3e2')).toEqual({ 'Value 1': 1.5, 'Value 2': -2, 'Value 3': 300 });
  expect(readingOf('light:512,sound level = .5')).toEqual({ light: 512, 'sound level': 0.5 });
  expect(readingOf('Temperature: 24.0C')).toEqual({ Temperature: 24 });
  expect(readingOf('75 bpm')).toEqual({ 'Value 1': 75 });
});

test('digits in words and addresses are not numbers', () => {
  expect(readNumbers('LED2 is on\nfound 0x3C\nDial a number\n').readings).toEqual([]);
});

test('a line counts once it is complete', () => {
  expect(readNumbers('10\n20\n3').readings).toEqual([{ 'Value 1': 10 }, { 'Value 1': 20 }]);
});

test('only the last readings are kept, but names stay in their order', () => {
  const text = `first:1\n${'second:2\n'.repeat(MOST_READINGS)}`;
  const { names, readings } = readNumbers(text);
  expect(names).toEqual(['first', 'second']);
  expect(readings).toHaveLength(MOST_READINGS);
  expect(readings[0]).toEqual({ second: 2 });
});

test('a value that a line does not have is the one before it', () => {
  const { readings } = readNumbers('a:1\nb:5\na:2\n');
  expect(valueAt(readings, 'a', 1)).toBe(1);
  expect(valueAt(readings, 'a', 2)).toBe(2);
  expect(valueAt(readings, 'b', 0)).toBeUndefined();
});

test('ticks are round and surround the values', () => {
  expect(ticksFor([0, 1023])).toEqual([0, 200, 400, 600, 800, 1000, 1200]);
  expect(ticksFor([0.1, 0.62])).toEqual([0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7]);
  expect(ticksFor([])).toEqual([]);
  for (const value of [0, 75, -3]) {
    const ticks = ticksFor([value]);
    expect(ticks[0]).toBeLessThan(value);
    expect(ticks.at(-1)).toBeGreaterThan(value);
  }
});

test('long texts lose whole lines at their start', () => {
  expect(keepEnd('1023\n500\n', 100)).toBe('1023\n500\n');
  expect(keepEnd('1023\n500\n', 7)).toBe('500\n');
  expect(keepEnd('1023\n500\n', 4)).toBe('500\n');
  expect(keepEnd('abcdef', 3)).toBe('def');
});
