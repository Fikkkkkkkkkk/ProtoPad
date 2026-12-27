import type { ElementPin } from '@wokwi/elements';
import type { Part, PinRef, Point, Rotation } from '../store/circuit';
import { GRID, toGrid } from './grid';
import { pinsOf } from './pins';
import { type PartType, partDef } from './registry';

export type PinsOf = (type: PartType) => Pick<ElementPin, 'name' | 'x' | 'y'>[];

/** How far a leg may be off its hole, as the pins of Wokwi's drawings are not exactly on the grid. */
export const TOLERANCE = 0.35 * GRID;
/** How close a leg must come to a hole to be pulled in. */
const REACH = 0.7 * GRID;

/** Turns a point clockwise around the origin. */
export function turn({ x, y }: Point, rotation: Rotation = 0): Point {
  if (rotation === 90) return { x: -y, y: x };
  if (rotation === 180) return { x: -x, y: -y };
  if (rotation === 270) return { x: y, y: -x };
  return { x, y };
}

/** Where a point of the part's own drawing is in the world. */
export function toWorldPoint(part: Omit<Part, 'id'>, point: Point): Point {
  const turned = turn(point, part.rotation);
  return { x: part.x + turned.x, y: part.y + turned.y };
}

export const hasLegs = ({ type }: Omit<Part, 'id'>) =>
  !partDef(type).holes && !partDef(type).sockets;

const place = (part: Omit<Part, 'id'>, pinsOf: PinsOf) =>
  pinsOf(part.type).map((pin) => ({ name: pin.name, ...toWorldPoint(part, pin) }));

function nearest<T extends Point>(points: T[], to: Point, within: number): T | null {
  let best: T | null = null;
  let bestDistance = within;
  for (const point of points) {
    const distance = Math.hypot(point.x - to.x, point.y - to.y);
    if (distance <= bestDistance) {
      best = point;
      bestDistance = distance;
    }
  }
  return best;
}

export interface Plug {
  leg: PinRef;
  hole: PinRef;
}

/** Finds the legs that sit in a hole. Which these are follows from the positions, so it is not saved. */
export function findPlugs(parts: Part[], pins: PinsOf = pinsOf): Plug[] {
  const holes = parts
    .filter((p) => partDef(p.type).holes)
    .flatMap((board) => place(board, pins).map((hole) => ({ ...hole, partId: board.id })));
  if (holes.length === 0) return [];
  return parts.filter(hasLegs).flatMap((part) =>
    place(part, pins).flatMap((leg) => {
      const hole = nearest(holes, leg, TOLERANCE);
      if (!hole) return [];
      return {
        leg: { partId: part.id, pin: leg.name },
        hole: { partId: hole.partId, pin: hole.name },
      };
    }),
  );
}

const cache = new WeakMap<Part[], Plug[]>();

/** Like `findPlugs`, but remembers the answer, because a running circuit asks many times a second. */
export function plugsOf(parts: Part[]): Plug[] {
  const plugs = cache.get(parts) ?? findPlugs(parts);
  cache.set(parts, plugs);
  return plugs;
}

/** Ids of the parts that are plugged into a board. */
export const partsOn = (boardId: string, parts: Part[]) =>
  new Set(plugsOf(parts).flatMap(({ leg, hole }) => (hole.partId === boardId ? leg.partId : [])));

/** Moves a part that is near the holes of a board so that as many legs as possible fit in one. */
export const snapToHoles = (part: Omit<Part, 'id'>, parts: Part[], pins: PinsOf = pinsOf): Point =>
  plugIn(part, parts, pins) ?? { x: part.x, y: part.y };

/** Puts a part in the holes near it, or else on the grid by its first pin. */
export function snap(part: Omit<Part, 'id'>, parts: Part[], pins: PinsOf = pinsOf): Point {
  const plugged = plugIn(part, parts, pins);
  if (plugged) return plugged;
  const [first] = place(part, pins);
  if (!first) return { x: toGrid(part.x), y: toGrid(part.y) };
  return { x: part.x + toGrid(first.x) - first.x, y: part.y + toGrid(first.y) - first.y };
}

function plugIn(part: Omit<Part, 'id'>, parts: Part[], pins: PinsOf): Point | null {
  const holes = parts.filter((p) => partDef(p.type).holes).flatMap((board) => place(board, pins));
  if (holes.length === 0 || !hasLegs(part)) return null;

  const legs = place(part, pins);
  let best = { fitting: 0, distance: 0, dx: 0, dy: 0 };
  for (const leg of legs) {
    const target = nearest(holes, leg, REACH);
    if (!target) continue;
    const [dx, dy] = [target.x - leg.x, target.y - leg.y];
    // Spread the misfit over all legs, instead of leaving it all to the last one.
    const misfits = legs.flatMap((other) => {
      const moved = { x: other.x + dx, y: other.y + dy };
      const hole = nearest(holes, moved, TOLERANCE);
      return hole ? { x: hole.x - moved.x, y: hole.y - moved.y } : [];
    });
    const fitting = misfits.length;
    const distance = Math.hypot(dx, dy);
    if (fitting > best.fitting || (fitting === best.fitting && distance < best.distance)) {
      const mean = (axis: 'x' | 'y') => misfits.reduce((sum, m) => sum + m[axis], 0) / fitting;
      best = { fitting, distance, dx: dx + mean('x'), dy: dy + mean('y') };
    }
  }
  return best.fitting > 0 ? { x: part.x + best.dx, y: part.y + best.dy } : null;
}
