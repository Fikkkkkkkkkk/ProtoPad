import { create } from 'zustand';
import { type Diagnostic, localCompiler } from '../compiler/compiler';
import { boardInputs, type Controls, deviceWiring, type RunningBoard } from '../parts/electrical';
import { type PartState, partDef } from '../parts/registry';
import type { BoardKind } from '../sim/board';
import type { DeviceStates } from '../sim/devices';
import type { FromWorker, ToWorker } from '../sim/messages';
import { useCircuit } from './circuit';

interface SimulationState {
  /** Id of the board that a sketch is being compiled for. */
  compilingFor: string | null;
  running: RunningBoard | null;
  /** What signal-driven parts, such as displays, are doing. Empty while nothing runs. */
  devices: DeviceStates;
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
  /** Sends text to the running program. */
  sendSerial: (text: string) => void;
  clearSerial: () => void;
}

const SERIAL_LIMIT = 50_000;

const STOPPED = { compilingFor: null, running: null, speed: null, devices: {} };

let worker: Worker | null = null;
let sentInputs = '';
let sentDevices = '';
let compiling: AbortController | null = null;

/** Live simulation state. It is separate from the circuit so that it is never saved or undone. */
export const useSimulation = create<SimulationState>()((set, get) => {
  const fail = (error: string) => {
    get().stop();
    set({ error });
  };

  const start = (boardId: string, board: BoardKind, program: string) => {
    worker = new Worker(new URL('../sim/worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }: MessageEvent<FromWorker>) => {
      if (data.type === 'pins') set({ running: { id: boardId, levels: data.levels } });
      else if (data.type === 'devices') set({ devices: data.states });
      else if (data.type === 'serial') {
        const text = data.text.replaceAll('\r', '');
        set((s) => ({ serial: (s.serial + text).slice(-SERIAL_LIMIT) }));
      } else if (data.type === 'speed') set({ speed: data.ratio });
      else fail(data.message);
    };
    worker.onerror = (e) => fail(e.message || 'The simulator could not start');
    const running = { id: boardId, levels: {} };
    const devices = deviceWiring(useCircuit.getState(), running, get().controls);
    worker.postMessage({ type: 'start', board, program, devices } satisfies ToWorker);
    sentInputs = '';
    sentDevices = JSON.stringify(devices);
    set({ compilingFor: null, running });
  };

  return {
    ...STOPPED,
    diagnostics: [],
    error: null,
    serial: '',
    controls: {},

    run: async (boardId, sketch) => {
      get().stop();
      const part = useCircuit.getState().parts.find((p) => p.id === boardId);
      const board = part && partDef(part.type).board;
      if (!board) throw new Error(`Part ${boardId} is not a board`);
      const attempt = new AbortController();
      compiling = attempt;
      set({ compilingFor: boardId, diagnostics: [], error: null, serial: '' });
      try {
        const result = await localCompiler.compile(sketch, board.kind, attempt.signal);
        if (attempt.signal.aborted) return;
        if (result.ok) start(boardId, board.kind, result.program);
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

    sendSerial: (text) => worker?.postMessage({ type: 'serial', text } satisfies ToWorker),

    clearSerial: () => set({ serial: '' }),
  };
});

/** Tells the worker what the circuit applies to input pins, and how devices are connected. */
function sendCircuit() {
  const { running, controls } = useSimulation.getState();
  if (!worker || !running) return;
  const circuit = useCircuit.getState();
  const inputs = boardInputs(circuit, running, controls);
  const inputsKey = JSON.stringify(inputs);
  if (inputsKey !== sentInputs) {
    sentInputs = inputsKey;
    worker.postMessage({ type: 'inputs', inputs } satisfies ToWorker);
  }
  const devices = deviceWiring(circuit, running, controls);
  const devicesKey = JSON.stringify(devices);
  if (devicesKey !== sentDevices) {
    sentDevices = devicesKey;
    worker.postMessage({ type: 'devices', devices } satisfies ToWorker);
  }
}

useSimulation.subscribe((state, previous) => {
  if (state.running !== previous.running || state.controls !== previous.controls) sendCircuit();
});

useCircuit.subscribe(({ parts, wires }, previous) => {
  if (parts === previous.parts && wires === previous.wires) return;
  const exists = (id: string) => parts.some((p) => p.id === id);
  const { compilingFor, running, controls, setControl, stop } = useSimulation.getState();
  const boardId = running?.id ?? compilingFor;
  if (boardId !== null && !exists(boardId)) stop();
  // If undo brings a deleted part back, it is drawn untouched again.
  for (const id of Object.keys(controls)) if (!exists(id)) setControl(id, null);
  sendCircuit();
});
