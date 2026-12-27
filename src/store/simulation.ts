import { create } from 'zustand';
import { type Diagnostic, localCompiler } from '../compiler/compiler';
import { boardInputs, type RunningBoard } from '../parts/electrical';
import type { FromWorker, ToWorker } from '../sim/messages';
import { useCircuit } from './circuit';

interface SimulationState {
  /** Id of the board that a sketch is being compiled for. */
  compilingFor: string | null;
  running: RunningBoard | null;
  /** 1 is real time. Null until it has been measured. */
  speed: number | null;
  /** Problems in the sketch that was last compiled. */
  diagnostics: Diagnostic[];
  error: string | null;
  /** What the program has printed, up to a limit. It stays readable after stopping. */
  serial: string;
  /** Ids of the parts that the user is pressing. */
  pressed: string[];
  /** Compiles the sketch and starts it on the board. */
  run: (boardId: string, sketch: string) => Promise<void>;
  /** Stops the program, or cancels compiling. */
  stop: () => void;
  setPressed: (partId: string, isPressed: boolean) => void;
  clearSerial: () => void;
}

const SERIAL_LIMIT = 50_000;

const STOPPED = { compilingFor: null, running: null, speed: null };

let worker: Worker | null = null;
let sentInputs = '';
let compiling: AbortController | null = null;

/** Live simulation state. It is separate from the circuit so that it is never saved or undone. */
export const useSimulation = create<SimulationState>()((set, get) => {
  const fail = (error: string) => {
    get().stop();
    set({ error });
  };

  const start = (boardId: string, hex: string) => {
    worker = new Worker(new URL('../sim/worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }: MessageEvent<FromWorker>) => {
      if (data.type === 'pins') set({ running: { id: boardId, levels: data.levels } });
      else if (data.type === 'serial') {
        const text = data.text.replaceAll('\r', '');
        set((s) => ({ serial: (s.serial + text).slice(-SERIAL_LIMIT) }));
      } else if (data.type === 'speed') set({ speed: data.ratio });
      else fail(data.message);
    };
    worker.onerror = (e) => fail(e.message || 'The simulator could not start');
    worker.postMessage({ type: 'start', hex } satisfies ToWorker);
    sentInputs = '';
    set({ compilingFor: null, running: { id: boardId, levels: {} } });
  };

  return {
    ...STOPPED,
    diagnostics: [],
    error: null,
    serial: '',
    pressed: [],

    run: async (boardId, sketch) => {
      get().stop();
      const attempt = new AbortController();
      compiling = attempt;
      set({ compilingFor: boardId, diagnostics: [], error: null, serial: '' });
      try {
        const result = await localCompiler.compile(sketch, attempt.signal);
        if (attempt.signal.aborted) return;
        if (result.ok) start(boardId, result.hex);
        else set({ compilingFor: null, diagnostics: result.diagnostics });
      } catch (error) {
        if (!attempt.signal.aborted) fail(error instanceof Error ? error.message : String(error));
      }
    },

    stop: () => {
      compiling?.abort();
      compiling = null;
      worker?.terminate();
      worker = null;
      set(STOPPED);
    },

    setPressed: (partId, isPressed) =>
      set(({ pressed }) => {
        const others = pressed.filter((id) => id !== partId);
        return { pressed: isPressed ? [...others, partId] : others };
      }),

    clearSerial: () => set({ serial: '' }),
  };
});

/** Tells the running program what the circuit applies to its input pins. */
function sendInputs() {
  const { running, pressed } = useSimulation.getState();
  if (!worker || !running) return;
  const inputs = boardInputs(useCircuit.getState(), running, pressed);
  const key = JSON.stringify(inputs);
  if (key === sentInputs) return;
  sentInputs = key;
  worker.postMessage({ type: 'inputs', inputs } satisfies ToWorker);
}

useSimulation.subscribe((state, previous) => {
  if (state.running !== previous.running || state.pressed !== previous.pressed) sendInputs();
});

useCircuit.subscribe(({ parts, wires }, previous) => {
  if (parts === previous.parts && wires === previous.wires) return;
  const exists = (id: string) => parts.some((p) => p.id === id);
  const { compilingFor, running, pressed, setPressed, stop } = useSimulation.getState();
  const boardId = running?.id ?? compilingFor;
  if (boardId !== null && !exists(boardId)) stop();
  // A part that is deleted while pressed never reports its release.
  for (const id of pressed) if (!exists(id)) setPressed(id, false);
  sendInputs();
});
