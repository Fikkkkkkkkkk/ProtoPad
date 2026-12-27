import { type Divider, type Level, type Pin, solve } from '../sim/netlist';
import type { PinInputs, PinLevels } from '../sim/uno';
import type { Circuit } from '../store/circuit';
import { partDef } from './registry';

export interface RunningBoard {
  id: string;
  levels: PinLevels;
}

type PinPair = [Pin, Pin];

/** How the user has set each part: 0 to 1 by part id. Parts that were never touched are left out. */
export type Controls = Record<string, number>;

/** Works out the level at every pin, given what the running board outputs. */
export function solveCircuit(
  { parts, wires }: Circuit,
  running: RunningBoard | null,
  controls: Controls,
): (pin: Pin) => Level {
  const board = parts.find((p) => p.id === running?.id);
  if (!running || !board) return () => null;

  const pairsOf = (key: 'resistance' | 'contacts') =>
    parts.flatMap(({ id: partId, type }): PinPair[] => {
      const pins = partDef(type)[key];
      return pins
        ? [
            [
              { partId, pin: pins[0] },
              { partId, pin: pins[1] },
            ],
          ]
        : [];
    });
  const outputs = { ...partDef(board.type).supplies, ...running.levels };

  return solve({
    wires: [
      ...wires.map((w): PinPair => [w.from, w.to]),
      ...pairsOf('contacts').filter(([{ partId }]) => (controls[partId] ?? 0) > 0),
    ],
    resistors: pairsOf('resistance'),
    dividers: parts.flatMap(({ id: partId, type }): Divider[] => {
      const { divider } = partDef(type);
      if (!divider) return [];
      const [from, to] = divider.ends;
      return [
        {
          ends: [
            { partId, pin: from },
            { partId, pin: to },
          ],
          tap: { partId, pin: divider.tap },
          position: controls[partId] ?? 0,
        },
      ];
    }),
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
