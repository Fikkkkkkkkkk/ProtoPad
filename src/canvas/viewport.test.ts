import { expect, test } from 'vitest';
import { MAX_ZOOM, MIN_ZOOM, zoomAt } from './viewport';

test('zoomAt keeps the point under the cursor fixed', () => {
  const before = { x: 30, y: -20, zoom: 1.5 };
  const after = zoomAt(before, 200, 100, 1.3);
  expect((200 - after.x) / after.zoom).toBeCloseTo((200 - before.x) / before.zoom);
  expect((100 - after.y) / after.zoom).toBeCloseTo((100 - before.y) / before.zoom);
});

test('zoomAt clamps, and does not drift at the limit', () => {
  const max = { x: 10, y: 10, zoom: MAX_ZOOM };
  expect(zoomAt(max, 300, 300, 2)).toEqual(max);
  expect(zoomAt({ x: 0, y: 0, zoom: 1 }, 0, 0, 0.001).zoom).toBe(MIN_ZOOM);
});
