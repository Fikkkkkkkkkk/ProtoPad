import type { Board, BoardKind, PinLevels } from './board';
import { createDevices } from './devices';
import type { FromWorker, ToWorker } from './messages';
import { createPico } from './pico';
import { createUno } from './uno';

const CREATE: Record<BoardKind, (program: string) => Board> = {
  uno: createUno,
  pico: createPico,
};

const FRAME_MS = 16;
/** Longest stretch to catch up on. A slower computer runs slow instead of falling ever further behind. */
const MAX_SLICE_MS = 50;
const SPEED_INTERVAL_MS = 1000;

const post = (message: FromWorker) => self.postMessage(message);

const report = (error: unknown) =>
  post({ type: 'error', message: error instanceof Error ? error.message : String(error) });

let board: Board | null = null;
let devices: ReturnType<typeof createDevices> | null = null;

self.addEventListener('message', ({ data }: MessageEvent<ToWorker>) => {
  try {
    if (data.type === 'inputs') {
      board?.setInputs(data.inputs);
    } else if (data.type === 'serial') {
      board?.sendSerial(data.text);
    } else if (data.type === 'devices') {
      devices?.setWiring(data.devices);
    } else {
      board = CREATE[data.board](data.program);
      // Before the first instruction, because a display misses nothing of its setup.
      devices = createDevices(board);
      devices.setWiring(data.devices);
      start(board, devices);
    }
  } catch (error) {
    report(error);
  }
});

function start(board: Board, devices: ReturnType<typeof createDevices>) {
  let last = performance.now();
  let sent: PinLevels = {};
  let sentStates = '{}';
  let speedFrom = last;
  let simulated = 0;

  const tick = () => {
    try {
      advance();
    } catch (error) {
      report(error);
    }
  };

  const advance = () => {
    const now = performance.now();
    const slice = Math.min(now - last, MAX_SLICE_MS);
    last = now;
    simulated += board.run(slice * 1000);

    const levels = board.readLevels();
    if (!sameLevels(levels, sent)) {
      post({ type: 'pins', levels });
      sent = levels;
    }
    const states = devices.read();
    const key = JSON.stringify(states);
    if (key !== sentStates) {
      post({ type: 'devices', states });
      sentStates = key;
    }
    const text = board.readSerial();
    if (text) post({ type: 'serial', text });
    if (now - speedFrom >= SPEED_INTERVAL_MS) {
      post({ type: 'speed', ratio: simulated / 1000 / (now - speedFrom) });
      speedFrom = now;
      simulated = 0;
    }
    setTimeout(tick, Math.max(0, FRAME_MS - (performance.now() - now)));
  };
  tick();
}

function sameLevels(a: PinLevels, b: PinLevels) {
  const names = Object.keys(a);
  return names.length === Object.keys(b).length && names.every((name) => a[name] === b[name]);
}
