import { create } from 'zustand';
import type { PartType } from '../parts/registry';

export interface Point {
  x: number;
  y: number;
}

export interface Part extends Point {
  id: string;
  type: PartType;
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
}

export interface Circuit {
  parts: Part[];
  wires: Wire[];
}

/** Everything that is saved. The sketch has its own undo history, in the editor. */
export interface Project extends Circuit {
  sketch: string;
}

interface CircuitState extends Project {
  past: Circuit[];
  future: Circuit[];
  addPart: (type: PartType) => void;
  movePart: (id: string, x: number, y: number) => void;
  addWire: (from: PinRef, to: PinRef, points: Point[]) => void;
  /** Removes a wire, or a part together with the wires attached to it. */
  remove: (id: string) => void;
  setSketch: (sketch: string) => void;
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

const STARTER: Project = {
  sketch: STARTER_SKETCH,
  parts: [
    { id: 'uno-1', type: 'uno', x: 80, y: 220 },
    { id: 'led-1', type: 'led', x: 180, y: 90 },
    { id: 'button-1', type: 'button', x: 460, y: 110 },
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
  past: [],
  future: [],

  addPart: (type) =>
    set((s) => {
      // Offset each new part so it does not land exactly on the previous one.
      const offset = (s.parts.length % 10) * 24;
      const part = { id: crypto.randomUUID(), type, x: 40 + offset, y: 40 + offset };
      return edit(s, { parts: [...s.parts, part] });
    }),

  movePart: (id, x, y) =>
    set((s) => {
      if (!s.parts.some((p) => p.id === id)) return s;
      return edit(s, { parts: s.parts.map((p) => (p.id === id ? { ...p, x, y } : p)) });
    }),

  addWire: (from, to, points) =>
    set((s) => {
      const exists = s.wires.some(
        (w) =>
          (samePin(w.from, from) && samePin(w.to, to)) ||
          (samePin(w.from, to) && samePin(w.to, from)),
      );
      if (exists || samePin(from, to)) return s;
      return edit(s, { wires: [...s.wires, { id: crypto.randomUUID(), from, to, points }] });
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

  setSketch: (sketch) => set({ sketch }),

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
