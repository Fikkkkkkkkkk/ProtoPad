import { type Divider, type Level, type Pin, solve } from '../sim/netlist';
import type { PinInputs, PinLevels } from '../sim/uno';
import type { Circuit } from '../store/circuit';
import { type PartState, partDef } from './registry';

export interface RunningBoard {
  id: string;
  levels: PinLevels;
}

type PinPair = [Pin, Pin];

/** How the user has set each part, by part id. Parts that were never touched are left out. */
export type Controls = Record<string, PartState>;

/** Works out the level at every pin, given what the running board outputs. */
export function solveCircuit(
  { parts, wires }: Circuit,
  running: RunningBoard | null,
  controls: Controls,
): (pin: Pin) => Level {
  const board = parts.find((p) => p.id === running?.id);
  if (!running || !board) return () => null;

  const outputs = { ...partDef(board.type).supplies, ...running.levels };
  const wirePairs = wires.map((w): PinPair => [w.from, w.to]);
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

  return solve({
    wires: wirePairs,
    resistors,
    dividers,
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
  for (const pin of partDef(board.type).programPins ?? []) {
    if (pin in running.levels) continue;
    const level = levelAt({ partId: board.id, pin });
    if (level !== null) inputs[pin] = level;
  }
  return inputs;
}
