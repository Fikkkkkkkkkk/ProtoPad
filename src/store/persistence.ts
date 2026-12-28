import { isOhms } from '../parts/ohms';
import { PARTS, type PartType } from '../parts/registry';
import { pickWireColor, WIRE_COLORS, type WireColor } from '../parts/wireColors';
import {
  type Part,
  type PinRef,
  type Point,
  type Project,
  type Rotation,
  STARTER_PYTHON,
  STARTER_SKETCH,
  useCircuit,
  type Wire,
} from './circuit';
import { upgrade } from './upgrade';

const KEY = 'protopad.circuit';
const VERSION = 4;
const ROTATIONS: Rotation[] = [0, 90, 180, 270];

export const serializeCircuit = ({ name, parts, wires, sketch, python }: Project) =>
  JSON.stringify({ version: VERSION, name, parts, wires, sketch, python });

/** Parses a saved circuit, throwing if any of it is malformed. */
export function parseCircuit(json: string): Project {
  const doc = record(JSON.parse(json));
  const { version } = doc;
  if (version !== 1 && version !== 2 && version !== 3 && version !== VERSION) {
    throw new Error(`Unsupported circuit version: ${version}`);
  }
  const parts = array(doc.parts).map(part);
  const wires: Wire[] = [];
  for (const value of array(doc.wires)) wires.push(wire(value, parts, wires));

  const partIds = new Set(parts.map((p) => p.id));
  const ids = new Set([...partIds, ...wires.map((w) => w.id)]);
  if (ids.size !== parts.length + wires.length) throw new Error('Duplicate id');
  for (const { from, to } of wires) {
    if (!partIds.has(from.partId) || !partIds.has(to.partId)) {
      throw new Error('Wire is attached to a missing part');
    }
  }
  return {
    // Circuits saved before there were project files have no name.
    name: doc.name === undefined ? '' : text(doc.name),
    ...(version === VERSION ? { parts, wires } : upgrade({ parts, wires }, version)),
    // Circuits saved before the editor or the Raspberry Pi existed have no such program.
    sketch: doc.sketch === undefined ? STARTER_SKETCH : text(doc.sketch),
    python: doc.python === undefined ? STARTER_PYTHON : text(doc.python),
  };
}

/** Loads the saved circuit, if any, then saves every later change. */
export function startPersistence() {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved !== null) restore(saved);
  } catch (error) {
    console.error('Local storage is unavailable, so the circuit will not be saved', error);
    return;
  }
  useCircuit.subscribe((state, previous) => {
    if (
      state.name === previous.name &&
      state.parts === previous.parts &&
      state.wires === previous.wires &&
      state.sketch === previous.sketch &&
      state.python === previous.python
    ) {
      return;
    }
    try {
      localStorage.setItem(KEY, serializeCircuit(state));
    } catch (error) {
      console.error('Could not save the circuit', error);
    }
  });
}

function restore(saved: string) {
  try {
    useCircuit.setState(parseCircuit(saved));
  } catch (error) {
    // Keep the unreadable copy, because the next edit overwrites the main one.
    localStorage.setItem(`${KEY}.unreadable`, saved);
    console.error('Could not read the saved circuit', error);
  }
}

function record(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null) throw new Error('Expected an object');
  return value as Record<string, unknown>;
}

function array(value: unknown): unknown[] {
  if (!Array.isArray(value)) throw new Error('Expected a list');
  return value;
}

function text(value: unknown): string {
  if (typeof value !== 'string') throw new Error('Expected text');
  return value;
}

function point(value: unknown): Point {
  const { x, y } = record(value);
  if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error('Expected coordinates');
  return { x: x as number, y: y as number };
}

/** Resistors of 10 kΩ were a part of their own before every resistor could have any value. */
const withoutOldResistor = (part: Record<string, unknown>) =>
  part.type === 'resistor10k' ? { ohms: 10_000, ...part, type: 'resistor' } : part;

function part(value: unknown): Part {
  const { id, type, rotation, ohms } = withoutOldResistor(record(value));
  if (!Object.hasOwn(PARTS, text(type))) throw new Error(`Unknown part type: ${type}`);
  if (ohms !== undefined && !isOhms(ohms)) throw new Error(`Unknown resistance: ${ohms}`);
  const placed = {
    id: text(id),
    type: type as PartType,
    ...point(value),
    ...(ohms === undefined ? {} : { ohms }),
  };
  if (rotation === undefined) return placed;
  if (!ROTATIONS.some((r) => r === rotation)) throw new Error(`Unknown rotation: ${rotation}`);
  return { ...placed, rotation: rotation as Rotation };
}

function pinRef(value: unknown): PinRef {
  const { partId, pin } = record(value);
  return { partId: text(partId), pin: text(pin) };
}

function wire(value: unknown, parts: Part[], earlier: Wire[]): Wire {
  const { id, from, to, points, color } = record(value);
  const ends = { from: pinRef(from), to: pinRef(to) };
  return {
    id: text(id),
    ...ends,
    points: array(points).map(point),
    // Circuits saved before wires had colours get the ones that new wires would.
    color: color === undefined ? pickWireColor(ends, parts, earlier) : wireColor(color),
  };
}

function wireColor(value: unknown): WireColor {
  if (!Object.hasOwn(WIRE_COLORS, text(value))) throw new Error(`Unknown wire colour: ${value}`);
  return value as WireColor;
}
