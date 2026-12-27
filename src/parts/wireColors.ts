import { pinGroup } from '../sim/netlist';
import type { Part, PinRef, Wire } from '../store/circuit';
import { partDef } from './registry';

/** Saved circuits refer to colours by these keys, so do not rename them. */
export const WIRE_COLORS = {
  red: '#d1242f',
  black: '#24292f',
  green: '#1a7f37',
  blue: '#2f81f7',
  orange: '#e8710a',
  purple: '#8250df',
  yellow: '#d4a72c',
  pink: '#e85aad',
};

/** The thin edge that keeps a wire apart from what is behind it, also a black one on the canvas. */
export const wireEdge = (color: WireColor) => (color === 'black' ? '#7b8696' : '#0a0d11');

export type WireColor = keyof typeof WIRE_COLORS;

export const WIRE_COLOR_NAMES = Object.keys(WIRE_COLORS) as WireColor[];

/** By convention, red carries power and black is ground. */
const POWER_COLORS: WireColor[] = ['red', 'black'];
const SIGNAL_COLORS = WIRE_COLOR_NAMES.filter((name) => !POWER_COLORS.includes(name));

const sameNode = (a: PinRef, b: PinRef) =>
  a.partId === b.partId && pinGroup(a.pin) === pinGroup(b.pin);

/** Picks a colour for a new wire: by what it carries if that is power, else the least used one. */
export function pickWireColor(
  { from, to }: Pick<Wire, 'from' | 'to'>,
  parts: Part[],
  wires: Wire[],
): WireColor {
  const ends = [from, to];
  for (const end of ends) {
    const part = parts.find((p) => p.id === end.partId);
    const supply = part && partDef(part.type).supplies?.[pinGroup(end.pin)];
    if (supply !== undefined) return supply > 0 ? 'red' : 'black';
  }
  // A wire that carries power or ground on from another wire looks like it.
  const joined = wires.find(
    (w) =>
      POWER_COLORS.includes(w.color) &&
      ends.some((end) => sameNode(end, w.from) || sameNode(end, w.to)),
  );
  if (joined) return joined.color;

  const uses = (color: WireColor) => wires.filter((w) => w.color === color).length;
  return SIGNAL_COLORS.reduce((best, color) => (uses(color) < uses(best) ? color : best));
}
