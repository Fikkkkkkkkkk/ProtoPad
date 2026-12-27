export interface Pin {
  partId: string;
  pin: string;
}

/**
 * Share of the 5V supply: 0 is ground and 1 is 5V. Values between are a voltage or a duty cycle.
 * Null is unknown or floating.
 */
export type Level = number | null;

export interface Netlist {
  wires: [Pin, Pin][];
  /** Pins joined through a resistance: they pass a level on, but never override a direct connection. */
  resistors: [Pin, Pin][];
  drivers: { at: Pin; level: number }[];
  dividers: Divider[];
}

/** A resistance between two ends with a tap along it, such as a potentiometer. */
export interface Divider {
  ends: [Pin, Pin];
  tap: Pin;
  /** Where the tap is: 0 is at the first end, 1 at the second. */
  position: number;
}

/**
 * Pins that share a prefix before the dot, such as GND.1 and GND.2, are joined inside the part.
 * The dot in a voltage is no such separator: 3.3V has nothing to do with pin 3.
 */
export const pinGroup = (pin: string) => pin.replace(/\.(?!\d+V$)\w+$/, '');

const nodeOf = ({ partId, pin }: Pin) => JSON.stringify([partId, pinGroup(pin)]);

/** Works out the level at every pin of the circuit. */
export function solve({ wires, resistors, drivers, dividers }: Netlist): (pin: Pin) => Level {
  const parent = new Map<string, string>();
  const find = (node: string): string => {
    let root = node;
    for (let next = parent.get(root); next !== undefined; next = parent.get(root)) root = next;
    return root;
  };
  for (const [a, b] of wires) {
    const [rootA, rootB] = [find(nodeOf(a)), find(nodeOf(b))];
    if (rootA !== rootB) parent.set(rootA, rootB);
  }
  const netOf = (pin: Pin) => find(nodeOf(pin));

  const driven = new Map<string, Level>();
  for (const { at, level } of drivers) {
    const net = netOf(at);
    // Two outputs that disagree are a short circuit, which has no meaningful level.
    driven.set(net, driven.has(net) && driven.get(net) !== level ? null : level);
  }

  const neighbours = new Map<string, string[]>();
  const resistances = [
    ...resistors,
    ...dividers.flatMap(({ ends, tap }): [Pin, Pin][] => ends.map((end) => [end, tap])),
  ];
  for (const [a, b] of resistances) {
    const [netA, netB] = [netOf(a), netOf(b)];
    neighbours.set(netA, [...(neighbours.get(netA) ?? []), netB]);
    neighbours.set(netB, [...(neighbours.get(netB) ?? []), netA]);
  }

  /** Levels at the taps of dividers. Like resistors, they give way to a direct connection. */
  const tapped = new Map<string, number>();

  const levelOf = (start: string): Level => {
    const visited = new Set([start]);
    const queue = [start];
    const found = new Set<Level>();
    for (const net of queue) {
      const level = driven.get(net) ?? (driven.has(net) ? null : tapped.get(net));
      if (level !== undefined) {
        found.add(level);
        continue;
      }
      for (const next of neighbours.get(net) ?? []) {
        if (!visited.has(next)) {
          visited.add(next);
          queue.push(next);
        }
      }
    }
    // Resistors to different levels form a divider, whose voltage this model cannot give.
    const [level = null] = found;
    return found.size === 1 ? level : null;
  };

  // One pass per divider, because the ends of one can hang on the tap of another.
  for (let pass = 0; pass < dividers.length; pass++) {
    for (const { ends, tap, position } of dividers) {
      const net = netOf(tap);
      tapped.delete(net);
      const [from, to] = [levelOf(netOf(ends[0])), levelOf(netOf(ends[1]))];
      if (from !== null && to !== null) tapped.set(net, from + (to - from) * position);
    }
  }

  return (pin) => levelOf(netOf(pin));
}
