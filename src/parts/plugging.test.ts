import { expect, test } from 'vitest';
import { boundsOf, quarterTurn } from '../canvas/placement';
import type { Part } from '../store/circuit';
import { findPlugs, snap, snapToHoles, turn } from './plugging';
import type { PartType } from './registry';

const pin = (name: string, x: number, y: number) => ({ name, x, y });
/** Three columns of two joined holes, 10 apart, and parts whose pins are slightly off that. */
const PINS: Partial<Record<PartType, ReturnType<typeof pin>[]>> = {
  breadboard: [1, 2, 3].flatMap((c) => [pin(`${c}t.a`, c * 10, 10), pin(`${c}t.b`, c * 10, 20)]),
  led: [pin('A', 25, 42), pin('C', 14, 42)],
  uno: [pin('13', 0, 0)],
};
const pinsOf = (type: PartType) => PINS[type] ?? [];
const board: Part = { id: 'board', type: 'breadboard', x: 100, y: 100 };
const led = (x: number, y: number): Part => ({ id: 'led', type: 'led', x, y });

test('a part near the holes is pulled in, sharing the misfit between its legs', () => {
  const at = snapToHoles(led(100, 80), [board], pinsOf);
  expect(at.x).toBeCloseTo(95.5);
  expect(at.y).toBeCloseTo(78);
  const plugs = findPlugs([board, led(at.x, at.y)], pinsOf);
  expect(plugs.map(({ leg, hole }) => [leg.pin, hole.pin])).toEqual([
    ['A', '2t.b'],
    ['C', '1t.b'],
  ]);
});

test('a part away from the holes stays where it is, unplugged', () => {
  expect(snapToHoles(led(300, 80), [board], pinsOf)).toEqual({ x: 300, y: 80 });
  expect(findPlugs([board, led(300, 80)], pinsOf)).toEqual([]);
});

test('away from the holes, the first pin of a part goes to the nearest point of the grid', () => {
  expect(snap(led(303, 81), [board], pinsOf)).toEqual({ x: 305, y: 78 });
  const plugged = snapToHoles(led(100, 80), [board], pinsOf);
  expect(snap(led(100, 80), [board], pinsOf)).toEqual(plugged);
});

test('an Uno lying on a breadboard does not plug in', () => {
  const uno: Part = { id: 'uno', type: 'uno', x: 110, y: 110 };
  expect(findPlugs([board, uno], pinsOf)).toEqual([]);
  expect(snapToHoles({ ...uno, x: 111 }, [board], pinsOf)).toEqual({ x: 111, y: 110 });
});

test('legs follow the rotation of their part', () => {
  const turned: Part = { ...led(152, 85), rotation: 90 };
  // Turned clockwise, the legs point left: A at (152 - 42, 85 + 25), C 11 above it.
  expect(findPlugs([board, turned], pinsOf).map(({ leg, hole }) => [leg.pin, hole.pin])).toEqual([
    ['A', '1t.a'],
  ]);
  expect(turn({ x: 3, y: 1 }, 270)).toEqual({ x: 1, y: -3 });
});

test('turning keeps the middle in place, and four turns lead back', () => {
  const size = { width: 40, height: 20 };
  let part: Part = led(10, 10);
  for (const [width, height] of [
    [20, 40],
    [40, 20],
    [20, 40],
    [40, 20],
  ]) {
    part = { ...part, ...quarterTurn(part, size) };
    const bounds = boundsOf(part, size);
    expect(bounds).toMatchObject({ width, height });
    expect([bounds.x + bounds.width / 2, bounds.y + bounds.height / 2]).toEqual([30, 20]);
  }
  expect(part).toMatchObject({ x: 10, y: 10, rotation: 0 });
});
