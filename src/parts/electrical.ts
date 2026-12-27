import type { PinInputs, PinLevels } from '../sim/board';
import type { DeviceWiring, PinSource } from '../sim/devices';
import { connect, type Divider, type Level, type Pin, solve } from '../sim/netlist';
import type { Circuit } from '../store/circuit';
import { plugsOf } from './plugging';
import { type PartState, partDef, settingsOf } from './registry';

export interface RunningBoard {
  id: string;
  levels: PinLevels;
}

type PinPair = [Pin, Pin];

/** How the user has set each part, by part id. Parts that were never touched are left out. */
export type Controls = Record<string, PartState>;

/** Everything that joins pins, given how the user has set the parts. */
function connectionsOf({ parts, wires }: Circuit, controls: Controls) {
  const wirePairs = [
    ...wires.map((w): PinPair => [w.from, w.to]),
    ...plugsOf(parts).map(({ leg, hole }): PinPair => [leg, hole]),
  ];
  const resistors: PinPair[] = [];
  const dividers: Divider[] = [];
  for (const { id: partId, type } of parts) {
    const { resistance, contacts, dividers: dividersOf } = partDef(type);
    const state = controls[partId] ?? {};
    const pair = ([a, b]: [string, string]): PinPair => [
      { partId, pin: a },
      { partId, pin: b },
    ];
    if (resistance) resistors.push(pair(resistance));
    wirePairs.push(...(contacts?.(state) ?? []).map(pair));
    for (const { ends, tap, position } of dividersOf?.(state) ?? []) {
      dividers.push({ ends: pair(ends), tap: { partId, pin: tap }, position });
    }
  }
  return { wires: wirePairs, resistors, dividers };
}

/** Works out the level at every pin, given what the running board outputs. */
export function solveCircuit(
  { parts, wires }: Circuit,
  running: RunningBoard | null,
  controls: Controls,
): (pin: Pin) => Level {
  const board = parts.find((p) => p.id === running?.id);
  if (!running || !board) return () => null;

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
  const levelAt = solveCircuit(circuit, running, controls);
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
  const { wires, resistors } = connectionsOf(circuit, controls);
  const { netOf, reach } = connect(wires, resistors);
  const levelAt = solveCircuit(circuit, running, controls);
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
  return circuit.parts.flatMap(({ id, type }) => {
    const { device, settings, controls: operated } = partDef(type);
    if (!device) return [];
    const pins = device.pins.map((pin) => [pin, sourceOf({ partId: id, pin })]);
    const wiring = { id, kind: device.kind, pins: Object.fromEntries(pins) };
    if (!settings && !operated) return wiring;
    return { ...wiring, settings: { ...controls[id], ...settingsOf(type, controls[id]) } };
  });
}
