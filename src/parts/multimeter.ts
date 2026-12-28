import type { PinSources } from '../sim/board';
import { connect, dividerResistors, eliminate, type Pin } from '../sim/netlist';
import type { Circuit } from '../store/circuit';
import {
  type Controls,
  connectionsOf,
  drivenByParts,
  operateParts,
  type RunningBoard,
} from './electrical';
import { partDef } from './registry';

/** What an LED takes for itself. A real one takes 1.8 to 3 V, depending on its colour. */
export const LED_VOLTS = 2;
/** What a silicon diode takes. */
const DIODE_VOLTS = 0.7;
/** Resistance of either beyond that. */
const LED_OHMS = 1;
/** What an LED lets through while it is dark, in siemens. It divides the voltage of several in a row. */
const LEAK = 1e-9;
/** Keeps nets without any connection solvable. */
const TINY = 1e-12;
/** Of a board's own pull-up or pull-down. Real ones differ, from 20 to 100 kΩ. */
const PULL_OHMS = 40_000;
/** Of a sensor's output. */
const SIGNAL_OHMS = 100;
/** Which LEDs are lit is found by trying. This many times is far more than it needs. */
const MOST_ROUNDS = 40;

export type Measurement = { volts: number } | { problem: string };

interface Network {
  /** Nets with a fixed voltage. */
  driven: Map<string, number>;
  resistors: { ends: [string, string]; ohms: number }[];
  /** LEDs and other diodes, with the voltage they take. */
  diodes: { ends: [anode: string, cathode: string]; drop: number }[];
}

/** Finds the voltage at every net that something gives one. */
function solveNetwork({ driven, resistors, diodes }: Network): Map<string, number> {
  const all = new Set([...resistors.flatMap((r) => r.ends), ...diodes.flatMap((d) => d.ends)]);
  const unknown = [...all].filter((net) => !driven.has(net));
  const indexOf = new Map(unknown.map((net, i) => [net, i]));
  const size = unknown.length;

  let lit = diodes.map(() => false);
  let volts = driven;
  let joints: { ends: [string, string]; conductance: number; drop: number }[] = [];
  for (let round = 0; round < MOST_ROUNDS; round++) {
    joints = [
      ...resistors.map(({ ends, ohms }) => ({ ends, conductance: 1 / ohms, drop: 0 })),
      ...diodes.map(({ ends, drop }, i) =>
        lit[i] ? { ends, conductance: 1 / LED_OHMS, drop } : { ends, conductance: LEAK, drop: 0 },
      ),
    ];
    // The currents into each net add up to zero.
    const rows = unknown.map((net, i) => {
      const row = Array<number>(size + 1).fill(0);
      const add = (column: number, value: number) => {
        row[column] = (row[column] ?? 0) + value;
      };
      add(i, TINY);
      const join = (other: string, conductance: number, drop: number) => {
        add(i, conductance);
        add(size, conductance * (drop + (driven.get(other) ?? 0)));
        const column = indexOf.get(other);
        if (column !== undefined) add(column, -conductance);
      };
      for (const { ends, conductance, drop } of joints) {
        if (ends[0] === net) join(ends[1], conductance, drop);
        if (ends[1] === net) join(ends[0], conductance, -drop);
      }
      return row;
    });
    const solved = eliminate(rows);
    volts = new Map([...driven, ...unknown.map((net, i) => [net, solved[i]?.[0] ?? 0] as const)]);

    const next = diodes.map(
      ({ ends: [anode, cathode], drop }) =>
        (volts.get(anode) ?? 0) - (volts.get(cathode) ?? 0) > drop,
    );
    const isSettled = next.every((isLit, i) => isLit === lit[i]);
    lit = next;
    if (isSettled) break;
  }

  // What only a dark LED connects has no voltage of its own.
  const paths = joints.filter(({ conductance }) => conductance !== LEAK);
  const reached = new Set(driven.keys());
  for (let before = -1; before !== reached.size; ) {
    before = reached.size;
    for (const {
      ends: [a, b],
    } of paths) {
      if (reached.has(a)) reached.add(b);
      else if (reached.has(b)) reached.add(a);
    }
  }
  return new Map([...volts].filter(([net]) => reached.has(net)));
}

/** The moments of a PWM cycle between which nothing changes, if all signals begin together. */
function momentsOf(duties: number[]) {
  const edges = [...new Set([0, 1, ...duties])].sort((a, b) => a - b);
  return edges.slice(1).map((end, i) => {
    const start = edges[i] ?? 0;
    return { at: (start + end) / 2, share: end - start };
  });
}

/**
 * Measures the voltage at one pin against another, as a multimeter does. PWM gives its average. Unlike
 * the levels that the program gets, this knows the voltage that LEDs take, and 5V on boards with 3.3V.
 */
export function measure(
  circuit: Circuit,
  running: RunningBoard,
  controls: Controls,
  { pulls, signals }: PinSources,
  red: Pin,
  black: Pin,
): Measurement {
  const board = circuit.parts.find((p) => p.id === running.id);
  if (!board) return { problem: 'There is no board' };
  const { board: programmable, supplies = {} } = partDef(board.type);
  const full = programmable?.volts ?? 3.3;

  const states = operateParts(circuit, running, controls);
  // Diodes are solved with their voltage here, and not as contacts.
  const isDiode = new Set(circuit.parts.filter((p) => partDef(p.type).oneWay).map((p) => p.id));
  const joined = connectionsOf(
    circuit,
    Object.fromEntries(Object.entries(states).filter(([id]) => !isDiode.has(id))),
  );
  const { netOf } = connect(joined.wires, []);
  const netAt = (pin: string) => netOf({ partId: board.id, pin });
  const network = {
    resistors: [...joined.resistors, ...dividerResistors(joined.dividers)].map(
      ({ ends: [a, b], ohms }) => ({ ends: [netOf(a), netOf(b)] as [string, string], ohms }),
    ),
    diodes: circuit.parts.flatMap(({ id, type }) => {
      const { lights = [], oneWay } = partDef(type);
      const diode = ([anode, cathode]: [string, string], drop: number) => ({
        ends: [netOf({ partId: id, pin: anode }), netOf({ partId: id, pin: cathode })] as [
          string,
          string,
        ],
        drop,
      });
      return [
        ...lights.map((ends) => diode(ends, LED_VOLTS)),
        ...(oneWay ? [diode(oneWay, DIODE_VOLTS)] : []),
      ];
    }),
  };

  const fixed = Object.entries(supplies).map(([pin, level]) => ({
    net: netAt(pin),
    volts: programmable?.fiveVolts?.includes(pin) ? 5 : level * full,
  }));
  // shortcut: a driver with 5V on a board with 3.3V reads as 3.3V. Its state would have to tell its supply.
  for (const { at, level } of drivenByParts(circuit.parts, states)) {
    fixed.push({ net: netOf(at), volts: level * full });
  }
  const through = (levels: Record<string, number>, ohms: number) => {
    for (const [pin, level] of Object.entries(levels)) {
      if (pin in running.levels) continue;
      const source = `inside ${ohms} ${pin}`;
      fixed.push({ net: source, volts: level * full });
      network.resistors.push({ ends: [source, netAt(pin)], ohms });
    }
  };
  through(pulls, PULL_OHMS);
  through(signals, SIGNAL_OHMS);

  const nets = { red: netOf(red), black: netOf(black) };
  let volts = 0;
  for (const { at, share } of momentsOf(Object.values(running.levels))) {
    const outputs = Object.entries(running.levels).map(([pin, duty]) => ({
      net: netAt(pin),
      volts: at < duty ? full : 0,
    }));
    const driven = new Map<string, number>();
    for (const { net, volts: value } of [...fixed, ...outputs]) {
      if (Math.abs((driven.get(net) ?? value) - value) > 0.01) {
        return { problem: 'Short circuit: two different voltages are joined' };
      }
      driven.set(net, value);
    }
    const solved = solveNetwork({ ...network, driven });
    const [atRed, atBlack] = [solved.get(nets.red), solved.get(nets.black)];
    if (atRed === undefined) return { problem: 'Nothing gives the red pin a voltage' };
    if (atBlack === undefined) return { problem: 'Nothing gives the black pin a voltage' };
    volts += share * (atRed - atBlack);
  }
  return { volts };
}
