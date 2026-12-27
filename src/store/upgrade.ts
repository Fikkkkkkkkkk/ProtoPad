import { ART_SCALE } from '../parts/grid';
import { pinsOf } from '../parts/pins';
import { hasLegs, type PinsOf, TOLERANCE, toWorldPoint } from '../parts/plugging';
import type { PartType } from '../parts/registry';
import type { Circuit, Part, PinRef, Point, Wire } from './circuit';

/** Parts that got another drawing: where one of their pins was, in Wokwi's scale, and where it is now. */
type Redrawn = Partial<Record<PartType, { before: Point; now: Point }>>;

const LED = { before: { x: 15, y: 42 }, now: { x: 10, y: 50 } };
const SINCE_VERSION_2: Redrawn = {
  uno: { before: { x: 255.5, y: 9 }, now: { x: 280, y: 10 } },
  led: LED,
  ledYellow: LED,
  ledGreen: LED,
  ledBlue: LED,
  ledWhite: LED,
  smallButton: { before: { x: 0, y: 2.2 }, now: { x: 10, y: 10 } },
};
const SINCE_VERSION_3: Redrawn = {
  breadboard: { before: { x: 9.6, y: 38.4 }, now: { x: 20, y: 50 } },
  raspberryPi: { before: { x: 27, y: 33 }, now: { x: 40, y: 10 } },
};
const SINCE_VERSION_4: Redrawn = {
  pico: { before: { x: 6.1, y: 5.2 }, now: { x: 10, y: 20 } },
};

/** Version 1 had 9.6 pixels per 2.54 mm. */
const enlarge = <T extends Point>(point: T): T => ({
  ...point,
  x: point.x * ART_SCALE,
  y: point.y * ART_SCALE,
});

/** Leaves the pins of redrawn parts where they were, so that nothing gets unplugged. */
const redraw =
  (redrawn: Redrawn) =>
  (part: Part): Part => {
    const pin = redrawn[part.type];
    if (!pin) return part;
    const [before, now] = [toWorldPoint(part, enlarge(pin.before)), toWorldPoint(part, pin.now)];
    return { ...part, x: part.x + before.x - now.x, y: part.y + before.y - now.y };
  };

/** The old breadboard had its rows the other way around: from a at the top to j, instead of j to a. */
const OLD_ROWS = 'abcdefghij';
const NEW_ROWS = 'jihgfedcba';

function renameHole(pin: string) {
  const [, strip, row] = /^(\d+[tb]\.)([a-j])$/.exec(pin) ?? [];
  return strip && row ? strip + NEW_ROWS[OLD_ROWS.indexOf(row)] : pin;
}

/**
 * On the new breadboard, two of the rails are further from the strips. Legs in the old ones get a wire
 * to the rail instead.
 */
const MOVED_RAILS = [
  { name: 'tn', y: 20, color: 'black' },
  { name: 'bp', y: 170, color: 'red' },
] as const;

function wiresToRails(parts: Part[], pins: PinsOf): Wire[] {
  const wires: Wire[] = [];
  for (const board of parts.filter((p) => p.type === 'breadboard')) {
    for (const part of parts.filter(hasLegs)) {
      for (const pin of pins(part.type)) {
        const leg = toWorldPoint(part, pin);
        const at = { x: leg.x - board.x, y: leg.y - board.y };
        const column = Math.round(at.x / 10);
        // Rails come in groups of five holes.
        if (column < 1 || column > 29 || column % 6 === 0) continue;
        const rail = MOVED_RAILS.find(
          ({ y }) => Math.hypot(at.x - column * 10, at.y - y) <= TOLERANCE,
        );
        if (!rail) continue;
        const hole = `${rail.name}.${column - Math.floor(column / 6)}`;
        wires.push({
          id: `${part.id} ${pin.name} ${board.id} ${hole}`,
          from: { partId: part.id, pin: pin.name },
          to: { partId: board.id, pin: hole },
          points: [],
          color: rail.color,
        });
      }
    }
  }
  return wires;
}

/** Converts a circuit that an earlier version of ProtoPad saved. */
export function upgrade(circuit: Circuit, version: 1 | 2 | 3, pins: PinsOf = pinsOf): Circuit {
  let { parts, wires } = circuit;
  if (version === 1) {
    parts = parts.map(enlarge).map(redraw(SINCE_VERSION_2));
    wires = wires.map((wire) => ({ ...wire, points: wire.points.map(enlarge) }));
  }
  if (version < 3) {
    const boards = new Set(parts.filter((p) => p.type === 'breadboard').map((p) => p.id));
    const rename = (end: PinRef): PinRef =>
      boards.has(end.partId) ? { ...end, pin: renameHole(end.pin) } : end;
    wires = [
      ...wires.map((wire) => ({ ...wire, from: rename(wire.from), to: rename(wire.to) })),
      ...wiresToRails(parts, pins),
    ];
    parts = parts.map(redraw(SINCE_VERSION_3));
  }
  return { parts: parts.map(redraw(SINCE_VERSION_4)), wires };
}
