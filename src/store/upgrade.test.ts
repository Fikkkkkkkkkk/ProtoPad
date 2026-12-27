import { expect, test } from 'vitest';
import { COMPONENTS } from '../parts/components';
import { findPlugs } from '../parts/plugging';
import type { PartType } from '../parts/registry';
import type { Part, Wire } from './circuit';
import { upgrade } from './upgrade';

const holes = COMPONENTS['half-breadboard'].pins.map(({ name, x, y }) => ({
  name,
  x: x * 10,
  y: y * 10,
}));
const legs = [
  { name: 'A', x: 20, y: 50 },
  { name: 'C', x: 10, y: 50 },
];
const pinsOf = (type: PartType) => (type === 'breadboard' ? holes : legs);

const board: Part = { id: 'board', type: 'breadboard', x: 100, y: 100 };
/** An LED with its cathode in a column and row of the old breadboard, which are 10 pixels apart. */
const ledAt = (column: number, row: number): Part => ({
  id: 'led',
  type: 'led',
  x: board.x + column * 10 - 10,
  y: board.y + row * 10 - 50,
});
const wireTo = (pin: string): Wire => ({
  id: 'wire',
  from: { partId: 'led', pin: 'A' },
  to: { partId: 'board', pin },
  points: [],
  color: 'green',
});

/** Where the legs of the LED end up, once the circuit is converted: by plugging in, or by a wire. */
function cathodeAfter(column: number, row: number) {
  const { parts, wires } = upgrade({ parts: [board, ledAt(column, row)], wires: [] }, 2, pinsOf);
  const plugs = findPlugs(parts, pinsOf).map(({ leg, hole }) => [leg.pin, hole.pin]);
  const wired = wires.map(({ from, to }) => [from.pin, to.pin]);
  return Object.fromEntries([...plugs, ...wired]).C;
}

test.each([
  ['the first row, a', 4, '9t.j'],
  ['the row above the gutter, e', 8, '9t.f'],
  ['the row below the gutter, f', 11, '9b.e'],
  ['the last row, j', 15, '9b.a'],
  ['the upper positive rail', 1, 'tp.8'],
  ['the upper negative rail', 2, 'tn.8'],
  ['the lower positive rail', 17, 'bp.8'],
  ['the lower negative rail', 18, 'bn.8'],
])('a leg in %s of the old breadboard stays connected', (_, row, hole) => {
  expect(cathodeAfter(9, row)).toBe(hole);
});

test('wires follow the holes that they were in', () => {
  const after = (pin: string) =>
    upgrade({ parts: [board, ledAt(9, 4)], wires: [wireTo(pin)] }, 2, pinsOf).wires[0]?.to.pin;
  expect(['12t.a', '12t.e', '12b.f', '12b.j', 'tp.3', 'bn.3'].map(after)).toEqual([
    '12t.j',
    '12t.f',
    '12b.e',
    '12b.a',
    'tp.3',
    'bn.3',
  ]);
});

test('a Pico keeps its first pin in place, also when it is turned', () => {
  const pico: Part = { id: 'pico', type: 'pico', x: 300, y: 200, rotation: 90 };
  const [after] = upgrade({ parts: [pico], wires: [] }, 3, pinsOf).parts;
  expect(after?.x).toBeCloseTo(300 - (5.2 * 10) / 9.6 + 20);
  expect(after?.y).toBeCloseTo(200 + (6.1 * 10) / 9.6 - 10);
});

test('the first pin of a Raspberry Pi stays in place', () => {
  const pi: Part = { id: 'pi', type: 'raspberryPi', x: 300, y: 250 };
  const [after] = upgrade({ parts: [pi], wires: [] }, 2, pinsOf).parts;
  expect(after?.x).toBeCloseTo(300 + (27 * 10) / 9.6 - 40);
  expect(after?.y).toBeCloseTo(250 + (33 * 10) / 9.6 - 10);
});
