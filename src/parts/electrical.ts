import { type Level, type Pin, solve } from '../sim/netlist';
import type { PinLevels } from '../sim/uno';
import type { Circuit } from '../store/circuit';
import { partDef } from './registry';

export interface RunningBoard {
  id: string;
  levels: PinLevels;
}

/** Works out the level at every pin, given what the running board outputs. */
export function solveCircuit(
  { parts, wires }: Circuit,
  running: RunningBoard | null,
): (pin: Pin) => Level {
  const board = parts.find((p) => p.id === running?.id);
  if (!running || !board) return () => null;

  const outputs = { ...partDef(board.type).supplies, ...running.levels };
  return solve({
    wires: wires.map((w) => [w.from, w.to]),
    resistors: parts.flatMap(({ id: partId, type }): [Pin, Pin][] => {
      const pins = partDef(type).resistance;
      return pins
        ? [
            [
              { partId, pin: pins[0] },
              { partId, pin: pins[1] },
            ],
          ]
        : [];
    }),
    drivers: Object.entries(outputs).map(([pin, level]) => ({
      at: { partId: board.id, pin },
      level,
    })),
  });
}
