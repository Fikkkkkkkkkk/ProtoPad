import { toWorldPoint, turn } from '../parts/plugging';
import type { Part, Placement, Point, Rotation } from '../store/circuit';

export interface Size {
  width: number;
  height: number;
}

export type Rect = Point & Size;

/** The area that a part covers, taking its rotation into account. */
export function boundsOf(part: Part, { width, height }: Size): Rect {
  const a = toWorldPoint(part, { x: 0, y: 0 });
  const b = toWorldPoint(part, { x: width, y: height });
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(a.x - b.x),
    height: Math.abs(a.y - b.y),
  };
}

/** The smallest area that covers all of the given ones, or null if there are none. */
export function unionOf(areas: Rect[]): Rect | null {
  if (areas.length === 0) return null;
  const x = Math.min(...areas.map((a) => a.x));
  const y = Math.min(...areas.map((a) => a.y));
  const right = Math.max(...areas.map((a) => a.x + a.width));
  const bottom = Math.max(...areas.map((a) => a.y + a.height));
  return { x, y, width: right - x, height: bottom - y };
}

/** Turns a part clockwise around its middle. */
export function quarterTurn({ x, y, rotation = 0 }: Placement, { width, height }: Size): Placement {
  const middle = { x: width / 2, y: height / 2 };
  const next = ((rotation + 90) % 360) as Rotation;
  const [before, after] = [turn(middle, rotation), turn(middle, next)];
  return { x: x + before.x - after.x, y: y + before.y - after.y, rotation: next };
}

const STEP = 20;
const MARGIN = 10;

/**
 * Finds where a new part fits in the visible area without covering others, as close to the middle as
 * possible. If it fits nowhere, it goes in the middle.
 */
export function findFreeSpot({ width, height }: Size, area: Rect, occupied: Rect[]): Point {
  const middle = {
    x: area.x + (area.width - width) / 2,
    y: area.y + (area.height - height) / 2,
  };
  const isFree = ({ x, y }: Point) =>
    occupied.every(
      (o) =>
        x >= o.x + o.width + MARGIN ||
        x + width + MARGIN <= o.x ||
        y >= o.y + o.height + MARGIN ||
        y + height + MARGIN <= o.y,
    );

  let best: Point | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  const [columns, rows] = [
    Math.floor(Math.max(0, middle.x - area.x - MARGIN) / STEP),
    Math.floor(Math.max(0, middle.y - area.y - MARGIN) / STEP),
  ];
  for (let column = -columns; column <= columns; column++) {
    for (let row = -rows; row <= rows; row++) {
      const distance = Math.hypot(column, row);
      const spot = { x: middle.x + column * STEP, y: middle.y + row * STEP };
      if (distance < bestDistance && isFree(spot)) {
        best = spot;
        bestDistance = distance;
      }
    }
  }
  return best ?? middle;
}
