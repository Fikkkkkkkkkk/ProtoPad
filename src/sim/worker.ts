import { createMega, createNano, createUno } from './avr';
import type { Board, BoardKind, PinLevels } from './board';
import { createDevices } from './devices';
import { loadEsp32, loadFeatherEsp32 } from './esp32';
import type { FromWorker, ToWorker } from './messages';
import { createFeatherRp2040, createNanoRp2040, createPico } from './pico';

type Create = (program: string) => Board | Promise<Board>;

const CREATE: Record<Exclude<BoardKind, 'pi'>, Create> = {
  uno: createUno,
  nano: createNano,
  mega: createMega,
  pico: createPico,
  nanoRp2040: createNanoRp2040,
  featherRp2040: createFeatherRp2040,
  esp32: loadEsp32,
  featherEsp32: loadFeatherEsp32,
};

let pi: Promise<Create> | null = null;

/** Python is large, so only programs that need it load it. */
const preparePi = () => {
  pi ??= import('./pi').then(({ loadPi }) => loadPi());
  return pi;
};

const creatorOf = (kind: BoardKind) => (kind === 'pi' ? preparePi() : CREATE[kind]);

const FRAME_MS = 16;
/** Longest stretch to catch up on. A slower computer runs slow instead of falling ever further behind. */
const MAX_SLICE_MS = 50;
const SPEED_INTERVAL_MS = 1000;

const post = (message: FromWorker) => self.postMessage(message);

const report = (error: unknown) =>
  post({ type: 'error', message: error instanceof Error ? error.message : String(error) });

let board: Board | null = null;
let devices: ReturnType<typeof createDevices> | null = null;

/** Handles messages in order, even while the files of a board are still loading. */
let handled = Promise.resolve();
self.addEventListener('message', ({ data }: MessageEvent<ToWorker>) => {
  handled = handled.then(() => handle(data));
});

async function handle(data: ToWorker) {
  try {
    if (data.type === 'inputs') {
      board?.setInputs(data.inputs);
    } else if (data.type === 'serial') {
      board?.sendSerial(data.text);
    } else if (data.type === 'devices') {
      devices?.setWiring(data.devices);
    } else if (data.type === 'prepare') {
      await creatorOf(data.board);
    } else {
      const create = await creatorOf(data.board);
      board = await create(data.program);
      // Before the first instruction, because a display misses nothing of its setup.
      devices = createDevices(board, data.memories);
      devices.setWiring(data.devices);
      post({ type: 'started' });
      start(board, devices);
    }
  } catch (error) {
    report(error);
  }
}

function start(board: Board, devices: ReturnType<typeof createDevices>) {
  let last = performance.now();
  let sent: PinLevels = {};
  let sentStates = '{}';
  let sentSources = '';
  let speedFrom = last;
  let simulated = 0;

  const tick = async () => {
    try {
      await advance();
    } catch (error) {
      report(error);
    }
  };

  const advance = async () => {
    const now = performance.now();
    const slice = Math.min(now - last, MAX_SLICE_MS);
    last = now;
    simulated += await board.run(slice * 1000);

    const levels = board.readLevels();
    if (!sameLevels(levels, sent)) {
      post({ type: 'pins', levels });
      sent = levels;
    }
    const sources = { pulls: board.readPulls(), signals: devices.readSignals() };
    const sourcesKey = JSON.stringify(sources);
    if (sourcesKey !== sentSources) {
      post({ type: 'sources', sources });
      sentSources = sourcesKey;
    }
    const states = devices.read();
    const key = JSON.stringify(states);
    if (key !== sentStates) {
      post({ type: 'devices', states });
      sentStates = key;
    }
    const changes = devices.takeChanges();
    if (changes) post({ type: 'memories', changes });
    const text = board.readSerial();
    if (text) post({ type: 'serial', text });
    const end = board.end?.();
    if (end) {
      post({ type: 'ended', end });
      return;
    }
    if (now - speedFrom >= SPEED_INTERVAL_MS) {
      post({ type: 'speed', ratio: simulated / 1000 / (now - speedFrom) });
      speedFrom = now;
      simulated = 0;
    }
    setTimeout(tick, Math.max(0, FRAME_MS - (performance.now() - now)));
  };
  void tick();
}

function sameLevels(a: PinLevels, b: PinLevels) {
  const names = Object.keys(a);
  return names.length === Object.keys(b).length && names.every((name) => a[name] === b[name]);
}
