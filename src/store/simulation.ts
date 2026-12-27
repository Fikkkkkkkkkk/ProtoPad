import { create } from 'zustand';
import { type Diagnostic, localCompiler } from '../compiler/compiler';
import { boardInputs, type Controls, type RunningBoard } from '../parts/electrical';
import type { PartState } from '../parts/registry';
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
  controls: Controls;
  /** Compiles the sketch and starts it on the board. */
  run: (boardId: string, sketch: string) => Promise<void>;
  /** Stops the program, or cancels compiling. */
  stop: () => void;
  /** Records that the user pressed or turned a part, or with null that it is gone. */
  setControl: (partId: string, state: PartState | null) => void;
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
    controls: {},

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

    setControl: (partId, state) =>
      set((s) => {
        const { [partId]: _, ...others } = s.controls;
        return { controls: state === null ? others : { ...others, [partId]: state } };
      }),

    clearSerial: () => set({ serial: '' }),
  };
});

/** Tells the running program what the circuit applies to its input pins. */
function sendInputs() {
  const { running, controls } = useSimulation.getState();
  if (!worker || !running) return;
  const inputs = boardInputs(useCircuit.getState(), running, controls);
  const key = JSON.stringify(inputs);
  if (key === sentInputs) return;
  sentInputs = key;
  worker.postMessage({ type: 'inputs', inputs } satisfies ToWorker);
}

useSimulation.subscribe((state, previous) => {
  if (state.running !== previous.running || state.controls !== previous.controls) sendInputs();
});

useCircuit.subscribe(({ parts, wires }, previous) => {
  if (parts === previous.parts && wires === previous.wires) return;
  const exists = (id: string) => parts.some((p) => p.id === id);
  const { compilingFor, running, controls, setControl, stop } = useSimulation.getState();
  const boardId = running?.id ?? compilingFor;
  if (boardId !== null && !exists(boardId)) stop();
  // If undo brings a deleted part back, it is drawn untouched again.
  for (const id of Object.keys(controls)) if (!exists(id)) setControl(id, null);
  sendInputs();
});
