export interface Pin {
  partId: string;
  pin: string;
}

/** 0 is ground, 1 is the supply, values between are a duty cycle, and null is unknown or floating. */
export type Level = number | null;

export interface Netlist {
  wires: [Pin, Pin][];
  /** Pins joined through a resistance: they pass a level on, but never override a direct connection. */
  resistors: [Pin, Pin][];
  drivers: { at: Pin; level: number }[];
}

/**
 * Pins that share a prefix before the dot, such as GND.1 and GND.2, are joined inside the part.
 * The dot in a voltage is no such separator: 3.3V has nothing to do with pin 3.
 */
const nodeOf = ({ partId, pin }: Pin) =>
  JSON.stringify([partId, pin.replace(/\.(?!\d+V$)\w+$/, '')]);

/** Works out the level at every pin of the circuit. */
export function solve({ wires, resistors, drivers }: Netlist): (pin: Pin) => Level {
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
  for (const [a, b] of resistors) {
    const [netA, netB] = [netOf(a), netOf(b)];
    neighbours.set(netA, [...(neighbours.get(netA) ?? []), netB]);
    neighbours.set(netB, [...(neighbours.get(netB) ?? []), netA]);
  }

  return (pin) => {
    const start = netOf(pin);
    const visited = new Set([start]);
    const queue = [start];
    const found = new Set<Level>();
    for (const net of queue) {
      const level = driven.get(net);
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
}
