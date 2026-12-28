import { create } from 'zustand';
import { compiler, type Diagnostic } from '../compiler/compiler';
import { boardInputs, type Controls, deviceWiring, type RunningBoard } from '../parts/electrical';
import { boardOf, languageOf, type PartState, partDef } from '../parts/registry';
import { keepEnd } from '../serialNumbers';
import type { BoardKind, PinSources } from '../sim/board';
import type { DeviceStates, Memories } from '../sim/devices';
import type { FromWorker, ToWorker } from '../sim/messages';
import { useCircuit } from './circuit';

interface SimulationState {
  /** Id of the board that a sketch is being compiled for. */
  compilingFor: string | null;
  running: RunningBoard | null;
  /** Whether the running program has begun. Some boards take a while to load. */
  hasStarted: boolean;
  /** Whether the last program ended by itself. */
  hasEnded: boolean;
  /** What signal-driven parts, such as displays, are doing. Empty while nothing runs. */
  devices: DeviceStates;
  /** What else gives the board's pins a voltage. */
  sources: PinSources;
  /** 1 is real time. Null until it has been measured. */
  speed: number | null;
  /** Problems in the program that was last compiled or run. */
  diagnostics: Diagnostic[];
  error: string | null;
  /** What the program has printed, up to a limit. It stays readable after stopping. */
  serial: string;
  controls: Controls;
  /** What parts such as memory cards keep between programs. It is not saved with the project. */
  memories: Memories;
  /** Compiles the sketch and starts it on the board. */
  run: (boardId: string, sketch: string) => Promise<void>;
  /** Stops the program, or cancels compiling. */
  stop: () => void;
  /** Records that the user pressed or turned a part, or with null that it is gone. */
  setControl: (partId: string, state: PartState | null) => void;
  /** Replaces parts of what parts have in their memories. A running program does not notice. */
  changeMemories: (changes: Memories) => void;
  /** Empties the memory of a part. */
  eraseMemory: (partId: string) => void;
  /** Sends text to the running program. */
  sendSerial: (text: string) => void;
  clearSerial: () => void;
}

const SERIAL_LIMIT = 50_000;

const STOPPED = {
  compilingFor: null,
  running: null,
  hasStarted: false,
  speed: null,
  devices: {},
  sources: { pulls: {}, signals: {} },
};

let worker: Worker | null = null;
/** Already loading what a board needs, for the next time that a program runs on it. */
let prepared: { board: BoardKind; worker: Worker } | null = null;
let sentInputs = '';
let sentDevices = '';
let compiling: AbortController | null = null;

const createWorker = () =>
  new Worker(new URL('../sim/worker.ts', import.meta.url), { type: 'module' });

/** Prepares the circuit's board if that is worth it, and drops preparations for any other. */
function prepare() {
  const part = boardOf(useCircuit.getState().parts);
  const board = part && partDef(part.type).board;
  const wanted = board?.isSlowToStart ? board.kind : null;
  if (prepared && prepared.board !== wanted) {
    prepared.worker.terminate();
    prepared = null;
  }
  if (wanted === null || prepared) return;
  prepared = { board: wanted, worker: createWorker() };
  prepared.worker.postMessage({ type: 'prepare', board: wanted } satisfies ToWorker);
}

/** Live simulation state. It is separate from the circuit so that it is never saved or undone. */
export const useSimulation = create<SimulationState>()((set, get) => {
  const fail = (error: string) => {
    get().stop();
    set({ error });
  };

  const start = (boardId: string, board: BoardKind, program: string) => {
    worker = prepared?.board === board ? prepared.worker : createWorker();
    prepared = null;
    worker.onmessage = ({ data }: MessageEvent<FromWorker>) => {
      if (data.type === 'started') {
        set({ hasStarted: true });
        // For the next run, because each program needs a fresh start.
        prepare();
      } else if (data.type === 'pins') set({ running: { id: boardId, levels: data.levels } });
      else if (data.type === 'sources') set({ sources: data.sources });
      else if (data.type === 'devices') {
        set({ devices: data.states });
        for (const [id, state] of Object.entries(data.states)) {
          // The part can be gone since the worker sent this.
          const isGone = !useCircuit.getState().parts.some((p) => p.id === id);
          if (!('switches' in state) || isGone) continue;
          const isSame = JSON.stringify(get().controls[id]) === JSON.stringify(state.switches);
          if (!isSame) get().setControl(id, state.switches);
        }
      } else if (data.type === 'memories') get().changeMemories(data.changes);
      else if (data.type === 'serial') {
        const text = data.text.replaceAll('\r', '');
        set((s) => ({ serial: keepEnd(s.serial + text, SERIAL_LIMIT) }));
      } else if (data.type === 'speed') set({ speed: data.ratio });
      else if (data.type === 'ended') {
        get().stop();
        const { message, line, column } = data.end;
        set({ hasEnded: true, diagnostics: message === null ? [] : [{ message, line, column }] });
      } else fail(data.message);
    };
    worker.onerror = (e) => fail(e.message || 'The simulator could not start');
    const running = { id: boardId, levels: {} };
    const devices = deviceWiring(useCircuit.getState(), running, get().controls);
    const { memories } = get();
    worker.postMessage({ type: 'start', board, program, devices, memories } satisfies ToWorker);
    sentInputs = '';
    sentDevices = JSON.stringify(devices);
    set({ compilingFor: null, running });
  };

  return {
    ...STOPPED,
    hasEnded: false,
    diagnostics: [],
    error: null,
    serial: '',
    controls: {},
    memories: {},

    run: async (boardId, sketch) => {
      get().stop();
      const part = useCircuit.getState().parts.find((p) => p.id === boardId);
      const board = part && partDef(part.type).board;
      if (!board) throw new Error(`Part ${boardId} is not a board`);
      const attempt = new AbortController();
      compiling = attempt;
      set({ compilingFor: boardId, diagnostics: [], error: null, hasEnded: false, serial: '' });
      try {
        const result = await compiler.compile(sketch, board.kind, attempt.signal);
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
      prepare();
    },

    setControl: (partId, state) =>
      set((s) => {
        const { [partId]: _, ...others } = s.controls;
        return { controls: state === null ? others : { ...others, [partId]: state } };
      }),

    changeMemories: (changes) =>
      set((s) => {
        const changed = Object.entries(changes).map(([id, change]) => [
          id,
          { ...s.memories[id], ...change },
        ]);
        return { memories: { ...s.memories, ...Object.fromEntries(changed) } };
      }),

    eraseMemory: (partId) =>
      set((s) => {
        const { [partId]: _, ...memories } = s.memories;
        return { memories };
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
  if (languageOf(parts) !== languageOf(previous.parts)) {
    // They are about a program that the editor no longer shows.
    useSimulation.setState({ diagnostics: [], error: null, hasEnded: false });
  }
  const exists = (id: string) => parts.some((p) => p.id === id);
  const { compilingFor, running, controls, memories, setControl, eraseMemory, stop } =
    useSimulation.getState();
  const boardId = running?.id ?? compilingFor;
  if (boardId !== null && !exists(boardId)) stop();
  // If undo brings a deleted part back, it is drawn untouched again.
  for (const id of Object.keys(controls)) if (!exists(id)) setControl(id, null);
  for (const id of Object.keys(memories)) if (!exists(id)) eraseMemory(id);
  sendCircuit();
  prepare();
});
