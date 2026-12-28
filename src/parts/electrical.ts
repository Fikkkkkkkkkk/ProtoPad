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

/** Share of the supply at which a relay's coil pulls its contacts over. */
const RELAY_THRESHOLD = 0.6;

/** Switches relays by the levels at their coils, which can depend on the contacts of other relays. */
export function operateRelays(
  circuit: Circuit,
  running: RunningBoard,
  controls: Controls,
): Controls {
  const relays = circuit.parts.flatMap(({ id, type }) => {
    const { coil } = partDef(type);
    return coil ? [{ id, coil }] : [];
  });
  if (relays.length === 0) return controls;
  let states = controls;
  // One that switches itself off again never settles, so there is a limit.
  for (let round = 0; round <= relays.length; round++) {
    const { levelAt } = solveLevels(circuit, running, states);
    const next = relays.map(({ id, coil: [a, b] }) => {
      const across =
        (levelAt({ partId: id, pin: a }) ?? 0) - (levelAt({ partId: id, pin: b }) ?? 0);
      const isJoined = [a, b].every((pin) => levelAt({ partId: id, pin }) !== null);
      return [id, { on: Number(isJoined && Math.abs(across) >= RELAY_THRESHOLD) }] as const;
    });
    const isSettled = next.every(([id, { on }]) => (states[id]?.on ?? 0) === on);
    states = { ...states, ...Object.fromEntries(next) };
    if (isSettled) break;
  }
  return states;
}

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
  return solveLevels(circuit, running, operateRelays(circuit, running, controls));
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
    drivers: Object.entries(outputs).map(([pin, level]) => ({
      at: { partId: board.id, pin },
      level,
    })),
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
  const { wires, resistors } = connectionsOf(circuit, operateRelays(circuit, running, controls));
  const { netOf, reach } = connect(wires, resistors);
  const { levelAt } = solveCircuit(circuit, running, controls);
  const netAt = (pin: string) => netOf({ partId: board.id, pin });
  const fixed = new Set(Object.keys(supplies).map(netAt));
  const programmed = new Map(programmable?.pins.map((pin) => [netAt(pin), pin]));

  const sourceOf = (at: Pin): PinSource => {
    for (const net of reach(netOf(at), (net) => fixed.has(net) || programmed.has(net))) {
      const pin = fixed.has(net) ? undefined : programmed.get(net);
      if (pin !== undefined) return pin;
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
