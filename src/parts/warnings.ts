import { connect, type Pin } from '../sim/netlist';
import type { Circuit } from '../store/circuit';
import {
  type Controls,
  connectionsOf,
  drivenByParts,
  operateParts,
  type RunningBoard,
} from './electrical';
import { LED_VOLTS } from './multimeter';
import { formatOhms } from './ohms';
import { boardOf, partDef } from './registry';

/** A mistake in the wiring that the simulation forgives, or that keeps a part from working. */
export interface Warning {
  /** The part to look at. */
  partId: string;
  problem: string;
  advice: string;
}

/** What a pin leads to: a fixed level of the board, or a pin that the program controls. */
type Source = number | 'program';

const RESISTOR_ADVICE =
  'Put a 220 Ω resistor in series. Without one, a real LED or pin can burn out.';

const MAX_MILLIAMPS = 20;
const MIN_MILLIAMPS = 0.03;

/** Finds mistakes in the wiring around the board that runs, or would run. Without a board there are none. */
export function findWarnings(
  circuit: Circuit,
  running: RunningBoard | null,
  controls: Controls,
): Warning[] {
  const board = circuit.parts.find((p) => p.id === running?.id) ?? boardOf(circuit.parts);
  if (!board) return [];
  const { board: programmable, supplies = {} } = partDef(board.type);
  const current = running ?? { id: board.id, levels: {} };
  const states = operateParts(circuit, current, controls);
  const joined = connectionsOf(circuit, states);
  const typeOf = new Map(circuit.parts.map(({ id, type }) => [id, type]));
  const defOf = ({ partId }: Pin) => {
    const type = typeOf.get(partId);
    return type && partDef(type);
  };
  // A module's output is joined to its own power pins, but that does not power the module.
  const wires = joined.wires.filter(([a, b]) => a.partId !== b.partId || !defOf(a)?.power);
  const { netOf, reach, read } = connect(wires, joined.resistors);

  /** Names and levels of the board's supplies on each net. */
  const supplied = new Map<string, Map<string, number>>();
  for (const [name, level] of Object.entries(supplies)) {
    const net = netOf({ partId: board.id, pin: name });
    supplied.set(net, (supplied.get(net) ?? new Map()).set(name, level));
  }
  const programmed = new Set(
    programmable?.pins.map((pin) => netOf({ partId: board.id, pin })) ?? [],
  );
  const isSource = (net: string) => supplied.has(net) || programmed.has(net);
  const sourcesOf = (at: Pin): Source[] =>
    reach(netOf(at), isSource).flatMap((net): Source[] => [
      ...(supplied.get(net)?.values() ?? []),
      ...(programmed.has(net) ? (['program'] as const) : []),
    ]);
  const sources = new Map([...supplied.keys(), ...programmed].map((net) => [net, 0]));
  const ohmsTo = (at: Pin) => read(netOf(at), sources).ohms;
  const volts = programmable?.volts ?? 3.3;
  const isLow = (found: Source[]) => found.length > 0 && found.every((s) => s === 0);
  const isHigh = (sources: Source[]) =>
    sources.length > 0 && sources.every((s) => s !== 'program' && s > 0);

  const wired = new Set(
    wires.flatMap(([a, b]) => (a.partId === b.partId ? [] : [a.partId, b.partId])),
  );
  /** Nets with a switch, which can lead to a source once the user or the program operates it. */
  const switched = new Set(
    wires.flat().flatMap((pin) => {
      const { contacts, controls: operated, reacts } = defOf(pin) ?? {};
      return contacts && (operated || reacts) ? [netOf(pin)] : [];
    }),
  );

  const shorts: Warning[] = [];
  for (const [net, found] of supplied) {
    const [first, ...others] = [...found].sort(([, a], [, b]) => b - a);
    const other = others.findLast(([, level]) => level !== first?.[1]);
    if (first && other) {
      shorts.push({
        partId: board.id,
        problem: `${first[0]} is connected straight to ${other[0]}`,
        advice: 'This is a short circuit, which can destroy a real board. Take the wire away.',
      });
      continue;
    }
    const output = programmable?.pins.find(
      (pin) => pin in current.levels && netOf({ partId: board.id, pin }) === net,
    );
    if (first && output) {
      shorts.push({
        partId: board.id,
        problem: `Pin ${output} is an output, but is connected straight to ${first[0]}`,
        advice: 'A real pin can burn out this way. Move the wire, or make the pin an input.',
      });
    }
  }
  for (const { at, level } of drivenByParts(circuit.parts, states)) {
    const other = [...(supplied.get(netOf(at)) ?? [])].find(([, fixed]) => fixed !== level);
    if (other) {
      shorts.push({
        partId: at.partId,
        problem: `${at.pin} of the ${defOf(at)?.label ?? 'part'} is connected straight to ${other[0]}`,
        advice:
          'This is a short circuit. Take the wire away, or turn the diode between them around.',
      });
    }
  }
  const isShorted = shorts.length > 0;

  const plusName = Object.entries(supplies).find(([, level]) => level === 1)?.[0] ?? 'power';
  const parts = circuit.parts.flatMap(({ id, type }): Warning[] => {
    if (!wired.has(id)) return [];
    const { label, lights = [], power, fragile } = partDef(type);
    const at = (pin: string) => ({ partId: id, pin });
    const warnings: Warning[] = [];

    const ends = lights.map(([anode, cathode]) => ({
      anode,
      cathode,
      from: sourcesOf(at(anode)),
      to: sourcesOf(at(cathode)),
      nets: [netOf(at(anode)), netOf(at(cathode))] as const,
    }));
    const isBackwards = ends.find(
      ({ from, to, nets }) =>
        from.length > 0 &&
        to.length > 0 &&
        !nets.some((net) => switched.has(net)) &&
        ((isLow(from) && !isLow(to)) || (isHigh(to) && !isHigh(from))),
    );
    const isBare = ends.some(
      ({ from, to, nets }) =>
        nets[0] !== nets[1] && nets.every(isSource) && !isLow(from) && !isHigh(to),
    );
    const currents = ends
      .filter(({ from, to }) => from.length > 0 && to.length > 0 && !isLow(from) && !isHigh(to))
      .map(({ anode, cathode, from }) => {
        const ohms = ohmsTo(at(anode)) + ohmsTo(at(cathode));
        const highest = Math.max(...from.map((source) => (source === 'program' ? 1 : source)));
        return { ohms, milliamps: ((highest * volts - LED_VOLTS) / ohms) * 1000 };
      });
    const strongest = currents.toSorted((a, b) => b.milliamps - a.milliamps)[0];
    if (isBackwards) {
      const { anode, cathode } = isBackwards;
      warnings.push({
        partId: id,
        problem: `${label} cannot light up this way round`,
        advice: `Current flows from ${anode} to ${cathode}, so ${cathode} belongs on the side of GND.`,
      });
    } else if (isBare) {
      warnings.push({ partId: id, problem: `${label} has no resistor`, advice: RESISTOR_ADVICE });
    } else if (strongest && strongest.milliamps > MAX_MILLIAMPS) {
      const { ohms, milliamps } = strongest;
      warnings.push({
        partId: id,
        problem: `${label} gets too much current`,
        advice: `${formatOhms(Math.round(ohms))} lets about ${Math.round(milliamps)} mA through, and most LEDs take ${MAX_MILLIAMPS} mA at most. Use 220 Ω.`,
      });
    } else if (strongest && strongest.milliamps < MIN_MILLIAMPS) {
      warnings.push({
        partId: id,
        problem: `${label} is too dim to see`,
        advice: `${formatOhms(Math.round(strongest.ohms))} lets hardly any current through. Use 220 Ω to 1 kΩ.`,
      });
    }

    if (fragile?.pins.some((pin) => programmed.has(netOf(at(pin))))) {
      const { problem, advice } = fragile;
      warnings.push({ partId: id, problem: `${label} ${problem}`, advice });
    }

    if (power && !isShorted) {
      const { plus, ground, isReversible } = power;
      const isOpen = (pin: string) =>
        sourcesOf(at(pin)).length === 0 && !switched.has(netOf(at(pin)));
      const main = plus.find((pin) => !isOpen(pin)) ?? plus[0] ?? '';
      const [high, low] = [sourcesOf(at(main)), sourcesOf(at(ground))];
      const warn = (problem: string, advice: string) =>
        warnings.push({ partId: id, problem: `${label} ${problem}`, advice });
      const missing = [
        ...(isOpen(main) ? [`${plus.join(' or ')} to ${plusName}`] : []),
        ...(isOpen(ground) ? [`${ground} to GND`] : []),
      ];
      if (missing.length > 0)
        warn('has no power', `Connect its ${missing.join(' and its ')} on the board.`);
      else if (!isReversible && isLow(high) && isHigh(low)) {
        warn(
          'has its power the wrong way round',
          `Swap the wires of ${main} and ${ground}. A real one can be damaged.`,
        );
      } else if (!isReversible && isLow(high)) {
        warn('has no power', `${main} is connected to GND. Connect it to ${plusName}.`);
      } else if (!isReversible && isHigh(low)) {
        warn('has no power', `${ground} is connected to ${plusName}. Connect it to GND.`);
      }
    }
    return warnings;
  });
  return [...shorts, ...parts];
}
