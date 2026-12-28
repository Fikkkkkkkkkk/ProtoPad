import type { PinInputs, PinLevels } from '../sim/board';
import type { DeviceWiring, PinSource } from '../sim/devices';
import { connect, type Divider, type Level, type Pin, type Resistor, solve } from '../sim/netlist';
import type { Circuit } from '../store/circuit';
import { plugsOf } from './plugging';
import { boardOf, type PartState, partDef, settingsOf } from './registry';

export interface RunningBoard {
  id: string;
  levels: PinLevels;
}

type PinPair = [Pin, Pin];

/** How the user has set each part, by part id. Parts that were never touched are left out. */
export type Controls = Record<string, PartState>;

/** The voltage of the board's supply that a part's VCC is wired to. */
function supplyVolts(parts: Circuit['parts'], wires: PinPair[], partId: string) {
  const board = boardOf(parts);
  if (!board) return 5;
  const { supplies = {}, board: { volts = 3.3 } = {} } = partDef(board.type);
  const { netOf } = connect(wires, []);
  const net = netOf({ partId, pin: 'VCC' });
  const supply = Object.entries(supplies).find(
    ([pin, level]) => level > 0 && netOf({ partId: board.id, pin }) === net,
  );
  return volts * (supply?.[1] ?? 1);
}

/** Everything that joins pins, given how the user has set the parts. */
export function connectionsOf({ parts, wires }: Circuit, controls: Controls) {
  const wirePairs = [
    ...wires.map((w): PinPair => [w.from, w.to]),
    ...plugsOf(parts).map(({ leg, hole }): PinPair => [leg, hole]),
  ];
  const resistors: Resistor[] = [];
  const dividers: Divider[] = [];
  for (const { id: partId, type, ohms } of parts) {
    const { resistance, contacts } = partDef(type);
    const state = controls[partId] ?? {};
    const pair = ([a, b]: [string, string]): PinPair => [
      { partId, pin: a },
      { partId, pin: b },
    ];
    if (resistance) {
      resistors.push({ ends: pair(resistance.pins), ohms: ohms ?? resistance.ohms });
    }
    wirePairs.push(...(contacts?.(state) ?? []).map(pair));
  }
  for (const { id: partId, type } of parts) {
    const volts = () => supplyVolts(parts, wirePairs, partId);
    for (const { ends, tap, position } of partDef(type).dividers?.(controls[partId] ?? {}, volts) ??
      []) {
      const [from, to] = ends;
      dividers.push({
        ends: [
          { partId, pin: from },
          { partId, pin: to },
        ],
        tap: { partId, pin: tap },
        position,
      });
    }
  }
  return { wires: wirePairs, resistors, dividers };
}

/** Works out what relays, transistors and drivers do, which can depend on each other. */
export function operateParts(
  circuit: Circuit,
  running: RunningBoard,
  controls: Controls,
): Controls {
  const reacting = circuit.parts.flatMap(({ id, type }) => {
    const { reacts, oneWay } = partDef(type);
    return reacts ? [{ id, reacts, oneWay }] : [];
  });
  if (reacting.length === 0) return controls;
  let states = controls;
  // A relay that switches itself off again never settles, so there is a limit.
  for (let round = 0; round <= reacting.length; round++) {
    const { levelAt } = solveLevels(circuit, running, states);
    const next = reacting.map(({ id, reacts, oneWay }) => {
      // Both ends of a diode that conducts have the same level, which would not tell its direction.
      const seen = oneWay
        ? solveLevels(circuit, running, { ...states, [id]: {} }).levelAt
        : levelAt;
      return [id, reacts((pin) => seen({ partId: id, pin }))] as const;
    });
    const isSettled = next.every(([id, state]) =>
      Object.entries(state).every(([name, value]) => (states[id]?.[name] ?? 0) === value),
    );
    states = { ...states, ...Object.fromEntries(next) };
    if (isSettled) break;
  }
  return states;
}

/** Levels that parts other than the board put on their pins. */
export const drivenByParts = (parts: Circuit['parts'], states: Controls) =>
  parts.flatMap(({ id, type }) =>
    Object.entries(partDef(type).drives?.(states[id] ?? {}) ?? {}).map(([pin, level]) => ({
      at: { partId: id, pin },
      level,
    })),
  );

export interface Solution {
  levelAt: (pin: Pin) => Level;
  /** Resistance between a pin and everything that drives it. */
  ohmsAt: (pin: Pin) => number;
}

const UNPOWERED: Solution = { levelAt: () => null, ohmsAt: () => Infinity };

/** Works out the level at every pin, given what the running board outputs. */
export function solveCircuit(
  circuit: Circuit,
  running: RunningBoard | null,
  controls: Controls,
): Solution {
  if (!running) return UNPOWERED;
  return solveLevels(circuit, running, operateParts(circuit, running, controls));
}

function solveLevels(
  { parts, wires }: Circuit,
  running: RunningBoard,
  controls: Controls,
): Solution {
  const board = parts.find((p) => p.id === running.id);
  if (!board) return UNPOWERED;

  const outputs = { ...partDef(board.type).supplies, ...running.levels };
  return solve({
    ...connectionsOf({ parts, wires }, controls),
    drivers: [
      ...Object.entries(outputs).map(([pin, level]) => ({ at: { partId: board.id, pin }, level })),
      ...drivenByParts(parts, controls),
    ],
  });
}

/** What the circuit applies to the pins that the program is not driving itself. */
export function boardInputs(
  circuit: Circuit,
  running: RunningBoard,
  controls: Controls,
): PinInputs {
  const board = circuit.parts.find((p) => p.id === running.id);
  if (!board) return {};
  const { levelAt } = solveCircuit(circuit, running, controls);
  const inputs: PinInputs = {};
  for (const pin of partDef(board.type).board?.pins ?? []) {
    if (pin in running.levels) continue;
    const level = levelAt({ partId: board.id, pin });
    if (level !== null) inputs[pin] = level;
  }
  return inputs;
}

/** Finds what the pins of signal-driven parts are connected to, directly or through resistors. */
export function deviceWiring(
  circuit: Circuit,
  running: RunningBoard,
  controls: Controls,
): DeviceWiring[] {
  const board = circuit.parts.find((p) => p.id === running.id);
  if (!board) return [];
  const { board: programmable, supplies = {} } = partDef(board.type);
  const states = operateParts(circuit, running, controls);
  const { wires, resistors } = connectionsOf(circuit, states);
  const { netOf, reach } = connect(wires, resistors);
  const { levelAt } = solveCircuit(circuit, running, controls);
  const netAt = (pin: string) => netOf({ partId: board.id, pin });
  const fixed = new Set(Object.keys(supplies).map(netAt));
  const programmed = new Map(programmable?.pins.map((pin) => [netAt(pin), pin]));

  const followed = new Map(
    circuit.parts.flatMap(({ id, type }) =>
      (partDef(type).follows?.(states[id] ?? {}) ?? []).map(
        ([output, input]) =>
          [netOf({ partId: id, pin: output }), { partId: id, pin: input }] as const,
      ),
    ),
  );

  const sourceOf = (at: Pin, passed = new Set<string>()): PinSource => {
    const isSource = (net: string) => fixed.has(net) || programmed.has(net) || followed.has(net);
    for (const net of reach(netOf(at), isSource)) {
      if (fixed.has(net)) continue;
      const pin = programmed.get(net);
      if (pin !== undefined) return pin;
      const input = followed.get(net);
      if (input && !passed.has(net)) return sourceOf(input, passed.add(net));
    }
    return levelAt(at);
  };
  /** Parts that pass on what they receive, by the net of their output. */
  const passing = new Map(
    circuit.parts.flatMap(({ id, type }) => {
      const chain = partDef(type).device?.chain;
      return chain ? [[netOf({ partId: id, pin: chain.output }), { id, ...chain }]] : [];
    }),
  );
  /** Follows a chain back to its start, and counts the lights before this part. */
  const chainOf = (id: string, input: string) => {
    let at: Pin = { partId: id, pin: input };
    let skip = 0;
    for (const seen = new Set([id]); ; ) {
      const isEnd = (net: string) => passing.has(net) || fixed.has(net) || programmed.has(net);
      const net = [...reach(netOf(at), isEnd)].find(isEnd);
      const before = net === undefined || programmed.has(net) ? undefined : passing.get(net);
      if (!before || seen.has(before.id)) return { at, skip };
      seen.add(before.id);
      skip += before.count;
      at = { partId: before.id, pin: before.input };
    }
  };

  const sent = circuit.parts.map(({ id, type }) =>
    partDef(type).isRemote ? (controls[id]?.code ?? 0) : 0,
  );
  const heard = { code: sent.find((code) => code !== 0) ?? 0 };

  return circuit.parts.flatMap(({ id, type }) => {
    const { device, settings, controls: operated } = partDef(type);
    if (!device) return [];
    const pins = device.pins.map((pin) => [pin, sourceOf({ partId: id, pin })]);
    const wiring = { id, kind: device.kind, pins: Object.fromEntries(pins) };
    if (device.chain) {
      const { input, count } = device.chain;
      const { at, skip } = chainOf(id, input);
      const source = { ...wiring.pins, [input]: sourceOf(at) };
      return { ...wiring, pins: source, settings: { count, skip } };
    }
    if (device.hearsRemote) return { ...wiring, settings: heard };
    if (!settings && !operated) return wiring;
    return { ...wiring, settings: { ...controls[id], ...settingsOf(type, controls[id]) } };
  });
}
