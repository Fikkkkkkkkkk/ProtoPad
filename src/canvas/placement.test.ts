import { expect, test } from 'vitest';
import { findFreeSpot } from './placement';

const area = { x: 100, y: 0, width: 400, height: 300 };
const size = { width: 40, height: 20 };

test('a part goes in the middle of an empty area', () => {
  expect(findFreeSpot(size, area, [])).toEqual({ x: 280, y: 140 });
});

test('a part avoids others and stays inside the area', () => {
  const other = { x: 250, y: 100, width: 100, height: 100 };
  const { x, y } = findFreeSpot(size, area, [other]);
  const overlaps =
    x < other.x + other.width && x + 40 > other.x && y < other.y + other.height && y + 20 > other.y;
  expect(overlaps).toBe(false);
  expect(x).toBeGreaterThanOrEqual(area.x);
  expect(x + size.width).toBeLessThanOrEqual(area.x + area.width);
  expect(y).toBeGreaterThanOrEqual(area.y);
  expect(y + size.height).toBeLessThanOrEqual(area.y + area.height);
});

test('a part goes in the middle when there is no room, or it is bigger than the area', () => {
  expect(findFreeSpot(size, area, [area])).toEqual({ x: 280, y: 140 });
  expect(findFreeSpot({ width: 600, height: 20 }, area, [])).toEqual({ x: 0, y: 140 });
});
