import { ART_SCALE } from '../parts/grid';
import { toWorldPoint } from '../parts/plugging';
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

const KEY = 'protopad.circuit';
const VERSION = 2;
const ROTATIONS: Rotation[] = [0, 90, 180, 270];

export const serializeCircuit = ({ parts, wires, sketch, python }: Project) =>
  JSON.stringify({ version: VERSION, parts, wires, sketch, python });

/** Parses a saved circuit, throwing if any of it is malformed. */
export function parseCircuit(json: string): Project {
  const doc = record(JSON.parse(json));
  if (doc.version !== VERSION && doc.version !== 1) {
    throw new Error(`Unsupported circuit version: ${doc.version}`);
  }
  let parts = array(doc.parts).map(part);
  let wires: Wire[] = [];
  for (const value of array(doc.wires)) wires.push(wire(value, parts, wires));
  if (doc.version === 1) {
    parts = parts.map(fromVersion1);
    wires = wires.map((w) => ({ ...w, points: w.points.map(enlarge) }));
  }

  const partIds = new Set(parts.map((p) => p.id));
  const ids = new Set([...partIds, ...wires.map((w) => w.id)]);
  if (ids.size !== parts.length + wires.length) throw new Error('Duplicate id');
  for (const { from, to } of wires) {
    if (!partIds.has(from.partId) || !partIds.has(to.partId)) {
      throw new Error('Wire is attached to a missing part');
    }
  }
  return {
    parts,
    wires,
    // Circuits saved before the editor or the Raspberry Pi existed have no such program.
    sketch: doc.sketch === undefined ? STARTER_SKETCH : text(doc.sketch),
    python: doc.python === undefined ? STARTER_PYTHON : text(doc.python),
  };
}

const enlarge = ({ x, y }: Point): Point => ({ x: x * ART_SCALE, y: y * ART_SCALE });

/** Parts that got another drawing after version 1: where one of their pins was, and where it is now. */
const LED_PIN = { before: { x: 15, y: 42 }, now: { x: 10, y: 50 } };
const REDRAWN: Partial<Record<PartType, { before: Point; now: Point }>> = {
  uno: { before: { x: 255.5, y: 9 }, now: { x: 280, y: 10 } },
  led: LED_PIN,
  ledYellow: LED_PIN,
  ledGreen: LED_PIN,
  ledBlue: LED_PIN,
  ledWhite: LED_PIN,
  smallButton: { before: { x: 0, y: 2.2 }, now: { x: 10, y: 10 } },
};

/** Version 1 had 9.6 pixels per 2.54 mm. Pins stay where they were, so that nothing gets unplugged. */
function fromVersion1(old: Part): Part {
  const scaled = { ...old, ...enlarge(old) };
  const pin = REDRAWN[old.type];
  if (!pin) return scaled;
  const before = toWorldPoint(scaled, enlarge(pin.before));
  const now = toWorldPoint(scaled, pin.now);
  return { ...scaled, x: scaled.x + before.x - now.x, y: scaled.y + before.y - now.y };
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

function part(value: unknown): Part {
  const { id, type, rotation } = record(value);
  if (!Object.hasOwn(PARTS, text(type))) throw new Error(`Unknown part type: ${type}`);
  const placed = { id: text(id), type: type as PartType, ...point(value) };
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
