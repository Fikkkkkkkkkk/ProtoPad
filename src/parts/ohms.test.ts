import { expect, test } from 'vitest';
import { formatOhms, parseOhms } from './ohms';

test.each([
  ['220', 220],
  [' 330 Ω ', 330],
  ['330 ohm', 330],
  ['47R', 47],
  ['4.7k', 4700],
  ['4,7K', 4700],
  ['4k7', 4700],
  ['10 kΩ', 10_000],
  ['1M', 1_000_000],
  ['2m2', 2_200_000],
])('%s is a resistance', (text, ohms) => {
  expect(parseOhms(text)).toBe(ohms);
});

test.each(['', 'k', 'abc', '-5', '0', '1.5k3', '11M', '1e3'])('%j is no resistance', (text) => {
  expect(parseOhms(text)).toBeNull();
});

test('a resistance is written with its unit', () => {
  expect([1, 220, 4700, 10_000, 2_200_000].map(formatOhms)).toEqual([
    ...['1 Ω', '220 Ω', '4.7 kΩ', '10 kΩ', '2.2 MΩ'],
  ]);
});
