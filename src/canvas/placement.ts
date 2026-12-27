import type { Point } from '../store/circuit';

export interface Size {
  width: number;
  height: number;
}

export type Rect = Point & Size;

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
