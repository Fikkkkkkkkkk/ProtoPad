import { create } from 'zustand';
import type { PartType } from '../parts/registry';

export interface Part {
  id: string;
  type: PartType;
  x: number;
  y: number;
}

interface CircuitState {
  parts: Part[];
  addPart: (type: PartType) => void;
  movePart: (id: string, x: number, y: number) => void;
}

export const useCircuit = create<CircuitState>()((set) => ({
  parts: [
    { id: 'uno-1', type: 'uno', x: 80, y: 220 },
    { id: 'led-1', type: 'led', x: 180, y: 90 },
    { id: 'button-1', type: 'button', x: 460, y: 110 },
  ],
  addPart: (type) =>
    set(({ parts }) => {
      // Offset each new part so it never lands exactly on the previous one.
      const offset = (parts.length % 10) * 24;
      const part = { id: crypto.randomUUID(), type, x: 40 + offset, y: 40 + offset };
      return { parts: [...parts, part] };
    }),
  movePart: (id, x, y) =>
    set(({ parts }) => ({ parts: parts.map((p) => (p.id === id ? { ...p, x, y } : p)) })),
}));
