import { create } from 'zustand';
import { type PartType, partDef } from '../parts/registry';
import { pickWireColor, type WireColor } from '../parts/wireColors';

export interface Point {
  x: number;
  y: number;
}

/** Clockwise, in degrees. */
export type Rotation = 0 | 90 | 180 | 270;

export interface Placement extends Point {
  /** Around the part's top left corner. Left out if the part was never turned. */
  rotation?: Rotation;
}

export interface Part extends Placement {
  id: string;
  type: PartType;
  /** Resistance that the user has set. Left out while it is the usual one of its type. */
  ohms?: number;
}

export interface PinRef {
  partId: string;
  pin: string;
}

export interface Wire {
  id: string;
  from: PinRef;
  to: PinRef;
  /** Bend points between the two pins. */
  points: Point[];
  color: WireColor;
}

export interface Circuit {
  parts: Part[];
  wires: Wire[];
}

/** Everything that is saved. The sketch has its own undo history, in the editor. */
export interface Project extends Circuit {
  /** Empty until the user names it. */
  name: string;
  sketch: string;
  /** The program for boards that run Python. It is separate, so that changing boards loses nothing. */
  python: string;
}

interface CircuitState extends Project {
  /** Changes when another project is loaded, so that views start anew. */
  revision: number;
  past: Circuit[];
  future: Circuit[];
  addPart: (type: PartType, x: number, y: number) => void;
  /** Moves or turns parts, by id, as one step. */
  placeParts: (placements: Record<string, Placement>) => void;
  addWire: (from: PinRef, to: PinRef, points: Point[]) => void;
  setOhms: (id: string, ohms: number) => void;
  setWireColor: (id: string, color: WireColor) => void;
  /** Replaces the bends of a wire. */
  bendWire: (id: string, points: Point[]) => void;
  /** Removes a wire, or a part together with the wires attached to it. */
  remove: (id: string) => void;
  setName: (name: string) => void;
  setSketch: (sketch: string) => void;
  setPython: (python: string) => void;
  /** Replaces everything, which cannot be undone. */
  loadProject: (project: Project) => void;
  undo: () => void;
  redo: () => void;
}

const HISTORY_LIMIT = 100;

export const STARTER_SKETCH = `// Blinks an LED on pin 13
void setup() {
  pinMode(13, OUTPUT);
}

void loop() {
  digitalWrite(13, HIGH);
  delay(1000);
  digitalWrite(13, LOW);
  delay(1000);
}
`;

export const STARTER_PYTHON = `# Blinks an LED on GPIO 17
from gpiozero import LED
from time import sleep

led = LED(17)

while True:
    led.on()
    sleep(1)
    led.off()
    sleep(1)
`;

const STARTER: Project = {
  name: '',
  sketch: STARTER_SKETCH,
  python: STARTER_PYTHON,
  parts: [
    { id: 'uno-1', type: 'uno', x: 80, y: 220 },
    { id: 'led-1', type: 'led', x: 180, y: 90 },
    { id: 'button-1', type: 'smallButton', x: 460, y: 110 },
  ],
  wires: [],
};

export const samePin = (a: PinRef, b: PinRef) => a.partId === b.partId && a.pin === b.pin;

const circuitOf = ({ parts, wires }: Circuit): Circuit => ({ parts, wires });

/** Applies a change as one undoable step. */
const edit = (state: CircuitState, change: Partial<Circuit>) => ({
  ...change,
  past: [...state.past, circuitOf(state)].slice(-HISTORY_LIMIT),
  future: [],
});

export const useCircuit = create<CircuitState>()((set) => ({
  ...STARTER,
  revision: 0,
  past: [],
  future: [],

  addPart: (type, x, y) =>
    set((s) => edit(s, { parts: [...s.parts, { id: crypto.randomUUID(), type, x, y }] })),

  placeParts: (placements) =>
    set((s) => {
      if (!s.parts.some((p) => p.id in placements)) return s;
      return edit(s, { parts: s.parts.map((p) => ({ ...p, ...placements[p.id] })) });
    }),

  addWire: (from, to, points) =>
    set((s) => {
      const exists = s.wires.some(
        (w) =>
          (samePin(w.from, from) && samePin(w.to, to)) ||
          (samePin(w.from, to) && samePin(w.to, from)),
      );
      if (exists || samePin(from, to)) return s;
      const color = pickWireColor({ from, to }, s.parts, s.wires);
      return edit(s, { wires: [...s.wires, { id: crypto.randomUUID(), from, to, points, color }] });
    }),

  setOhms: (id, ohms) =>
    set((s) => {
      const part = s.parts.find((p) => p.id === id);
      if (!part || (part.ohms ?? partDef(part.type).resistance?.ohms) === ohms) return s;
      return edit(s, { parts: s.parts.map((p) => (p.id === id ? { ...p, ohms } : p)) });
    }),

  setWireColor: (id, color) =>
    set((s) => {
      if (!s.wires.some((w) => w.id === id && w.color !== color)) return s;
      return edit(s, { wires: s.wires.map((w) => (w.id === id ? { ...w, color } : w)) });
    }),

  bendWire: (id, points) =>
    set((s) => {
      if (!s.wires.some((w) => w.id === id)) return s;
      return edit(s, { wires: s.wires.map((w) => (w.id === id ? { ...w, points } : w)) });
    }),

  remove: (id) =>
    set((s) => {
      const parts = s.parts.filter((p) => p.id !== id);
      const wires = s.wires.filter(
        (w) => w.id !== id && w.from.partId !== id && w.to.partId !== id,
      );
      if (parts.length === s.parts.length && wires.length === s.wires.length) return s;
      return edit(s, { parts, wires });
    }),

  setName: (name) => set({ name }),

  setSketch: (sketch) => set({ sketch }),

  setPython: (python) => set({ python }),

  loadProject: ({ name, parts, wires, sketch, python }) =>
    set((s) => ({
      ...{ name, parts, wires, sketch, python },
      past: [],
      future: [],
      revision: s.revision + 1,
    })),

  undo: () =>
    set((s) => {
      const previous = s.past.at(-1);
      if (!previous) return s;
      return { ...previous, past: s.past.slice(0, -1), future: [circuitOf(s), ...s.future] };
    }),

  redo: () =>
    set((s) => {
      const [next, ...future] = s.future;
      if (!next) return s;
      return { ...next, past: [...s.past, circuitOf(s)], future };
    }),
}));
