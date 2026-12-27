import { expect, test } from 'vitest';
import { BLINK_HEX } from './blink.fixture';
import { parseHex } from './hex';
import { CLOCK_HZ, createUno } from './uno';

test('Blink toggles pin 13 every second', () => {
  const uno = createUno(BLINK_HEX);
  const levelAfter = (seconds: number) => {
    uno.run(seconds * CLOCK_HZ);
    uno.readLevels();
    uno.run(1000);
    return uno.readLevels();
  };
  expect(levelAfter(0.9)).toEqual({ '13': 1 });
  expect(levelAfter(0.2)).toEqual({ '13': 0 });
  expect(levelAfter(0.8)).toEqual({ '13': 0 });
  expect(levelAfter(0.2)).toEqual({ '13': 1 });
});

test('readLevels averages the level since the previous read', () => {
  const uno = createUno(BLINK_HEX);
  uno.run(2.001 * CLOCK_HZ);
  expect(uno.readLevels()['13']).toBeCloseTo(0.5, 2);
});

test('parseHex places bytes at their address, low byte first', () => {
  const words = parseHex(':0400020034127856E6\r\n:00000001FF\r\n', 16);
  expect([...words]).toEqual([0, 0x1234, 0x5678, 0, 0, 0, 0, 0]);
});

test.each([
  ['an empty program', '', 'no end record'],
  ['text that is not HEX', 'hello', 'Invalid HEX line'],
  ['a wrong checksum', ':0400020034127856E7\n:00000001FF', 'checksum'],
  ['a wrong length', ':0500020034127856E5\n:00000001FF', 'length'],
  ['a program that is too big', ':0400020034127856E6\n:00000001FF', 'does not fit'],
])('parseHex rejects %s', (_, hex, message) => {
  expect(() => parseHex(hex, 4)).toThrow(message);
});
