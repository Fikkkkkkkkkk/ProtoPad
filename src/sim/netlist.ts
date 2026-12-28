export interface Pin {
  partId: string;
  pin: string;
}

/**
 * Share of the running board's supply voltage, 5V for the Uno and 3.3V for the Pico: 0 is ground and 1
 * is the full voltage. Values between are a voltage or a duty cycle.
 * Null is unknown or floating.
 */
export type Level = number | null;

export interface Netlist {
  wires: [Pin, Pin][];
  /** Pins joined through a resistance: they pass a level on, but never override a direct connection. */
  resistors: Resistor[];
  drivers: { at: Pin; level: number }[];
  dividers: Divider[];
}

export interface Resistor {
  ends: [Pin, Pin];
  ohms: number;
}

/** Resistance of every divider from end to end, which is that of common potentiometers. */
const DIVIDER_OHMS = 10_000;
/** Between a divider's tap and the end that it touches. */
const CONTACT_OHMS = 0.01;

/** A resistance between two ends with a tap along it, such as a potentiometer. */
export interface Divider {
  ends: [Pin, Pin];
  tap: Pin;
  /** Where the tap is: 0 is at the first end, 1 at the second. */
  position: number;
}

/** The two resistors that each divider consists of. */
export const dividerResistors = (dividers: Divider[]) =>
  dividers.flatMap(({ ends: [from, to], tap, position }): Resistor[] => [
    { ends: [from, tap], ohms: Math.max(CONTACT_OHMS, DIVIDER_OHMS * position) },
    { ends: [tap, to], ohms: Math.max(CONTACT_OHMS, DIVIDER_OHMS * (1 - position)) },
  ]);

/**
 * Pins that share a prefix before the dot, such as GND.1 and GND.2, are joined inside the part.
 * The dot in a voltage is no such separator: 3.3V has nothing to do with pin 3.
 */
export const pinGroup = (pin: string) => pin.replace(/\.(?!\d+V$)\w+$/, '');

const nodeOf = ({ partId, pin }: Pin) => JSON.stringify([partId, pinGroup(pin)]);

/** Groups pins into nets, which are pins joined by wires, and finds nets through resistors. */
export function connect(wires: [Pin, Pin][], resistors: Resistor[]) {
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

  const neighbours = new Map<string, { net: string; ohms: number }[]>();
  for (const { ends, ohms } of resistors) {
    const [netA, netB] = [netOf(ends[0]), netOf(ends[1])];
    if (netA === netB) continue;
    neighbours.set(netA, [...(neighbours.get(netA) ?? []), { net: netB, ohms }]);
    neighbours.set(netB, [...(neighbours.get(netB) ?? []), { net: netA, ohms }]);
  }

  /** Follows every path of resistors up to the first net that stops it. Both lists have the nearest first. */
  const explore = (start: string, stops: (net: string) => boolean) => {
    const visited = new Set([start]);
    const queue = [start];
    const reached: string[] = [];
    const passed: string[] = [];
    for (const net of queue) {
      if (stops(net)) {
        reached.push(net);
        continue;
      }
      passed.push(net);
      for (const { net: next } of neighbours.get(net) ?? []) {
        if (!visited.has(next)) {
          visited.add(next);
          queue.push(next);
        }
      }
    }
    return { reached, passed };
  };
  /** The first nets that stop the search along every path of resistors. */
  const reach = (start: string, stops: (net: string) => boolean) => explore(start, stops).reached;

  /** Finds the level at a net, and the resistance between it and the nets that are driven. */
  const read = (start: string, driven: Map<string, Level>): Reading => {
    const direct = driven.get(start);
    if (direct !== undefined) return { level: direct, ohms: 0 };
    const { reached, passed } = explore(start, (net) => driven.has(net));
    if (reached.length === 0) return FLOATING;

    // The currents into each net add up to zero. The second right-hand side is for a current of 1 A
    // into the start alone, where the voltage then equals the resistance.
    const size = passed.length;
    const indexOf = new Map(passed.map((net, i) => [net, i]));
    const rows = passed.map((net, i) => {
      const row = Array<number>(size + 2).fill(0);
      const add = (column: number, value: number) => {
        row[column] = (row[column] ?? 0) + value;
      };
      if (i === 0) add(size + 1, 1);
      for (const { net: other, ohms } of neighbours.get(net) ?? []) {
        add(i, 1 / ohms);
        const column = indexOf.get(other);
        if (column === undefined) add(size, (driven.get(other) ?? 0) / ohms);
        else add(column, -1 / ohms);
      }
      return row;
    });
    const [level = 0, ohms = 0] = eliminate(rows)[0] ?? [];
    const levels = new Set(reached.map((net) => driven.get(net) ?? null));
    if (levels.has(null)) return { level: null, ohms };
    const [only = null] = levels;
    // Rounded to a twentieth of a millivolt, far below what any board can measure.
    return { level: levels.size === 1 ? only : Number(level.toFixed(5)), ohms };
  };
  return { netOf, reach, read };
}

/** What resistors make of the levels around a net. */
interface Reading {
  level: Level;
  /** Resistance between the net and everything that drives it, which limits the current. */
  ohms: number;
}

const FLOATING: Reading = { level: null, ohms: Infinity };

/** Works out the level at every pin of the circuit, and the resistance behind it. */
export function solve({ wires, resistors, drivers, dividers }: Netlist) {
  const circuit = connect(wires, [...resistors, ...dividerResistors(dividers)]);

  const driven = new Map<string, Level>();
  for (const { at, level } of drivers) {
    const net = circuit.netOf(at);
    // Two outputs that disagree are a short circuit, which has no meaningful level.
    driven.set(net, driven.has(net) && driven.get(net) !== level ? null : level);
  }

  const readings = new Map<string, Reading>();
  const readingAt = (pin: Pin): Reading => {
    const net = circuit.netOf(pin);
    const reading = readings.get(net) ?? circuit.read(net, driven);
    readings.set(net, reading);
    return reading;
  };
  return {
    levelAt: (pin: Pin) => readingAt(pin).level,
    ohmsAt: (pin: Pin) => readingAt(pin).ohms,
  };
}

/** Solves a system of linear equations, given as rows with the right-hand sides at their ends. */
export function eliminate(rows: number[][]): number[][] {
  const size = rows.length;
  for (let column = 0; column < size; column++) {
    // The largest value first, because very different resistances would lose precision otherwise.
    const pivot = rows
      .slice(column)
      .reduce((best, row) => (at(row, column) > at(best, column) ? row : best));
    rows.splice(rows.indexOf(pivot), 1);
    rows.splice(column, 0, pivot);
    const scale = pivot[column] ?? 1;
    for (let i = 0; i < pivot.length; i++) pivot[i] = (pivot[i] ?? 0) / scale;
    for (const row of rows) {
      const factor = row[column] ?? 0;
      if (row === pivot || factor === 0) continue;
      for (let i = 0; i < row.length; i++) row[i] = (row[i] ?? 0) - factor * (pivot[i] ?? 0);
    }
  }
  return rows.map((row) => row.slice(size));
}

const at = (row: number[], column: number) => Math.abs(row[column] ?? 0);
