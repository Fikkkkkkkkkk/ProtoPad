import { create } from 'zustand';
import { type Diagnostic, localCompiler } from '../compiler/compiler';
import type { RunningBoard } from '../parts/electrical';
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
  /** Compiles the sketch and starts it on the board. */
  run: (boardId: string, sketch: string) => Promise<void>;
  /** Stops the program, or cancels compiling. */
  stop: () => void;
}

const STOPPED = { compilingFor: null, running: null, speed: null };

let worker: Worker | null = null;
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
      else if (data.type === 'speed') set({ speed: data.ratio });
      else fail(data.message);
    };
    worker.onerror = (e) => fail(e.message || 'The simulator could not start');
    worker.postMessage({ type: 'start', hex } satisfies ToWorker);
    set({ compilingFor: null, running: { id: boardId, levels: {} } });
  };

  return {
    ...STOPPED,
    diagnostics: [],
    error: null,

    run: async (boardId, sketch) => {
      get().stop();
      const attempt = new AbortController();
      compiling = attempt;
      set({ compilingFor: boardId, diagnostics: [], error: null });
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
  };
});

useCircuit.subscribe(({ parts }) => {
  const { compilingFor, running, stop } = useSimulation.getState();
  const boardId = running?.id ?? compilingFor;
  if (boardId !== null && !parts.some((p) => p.id === boardId)) stop();
});
