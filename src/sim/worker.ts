import type { FromWorker, ToWorker } from './messages';
import { CLOCK_HZ, createUno, type PinLevels } from './uno';

const FRAME_MS = 16;
/** Longest stretch to catch up on. A slower computer runs slow instead of falling ever further behind. */
const MAX_SLICE_MS = 50;
const SPEED_INTERVAL_MS = 1000;

const post = (message: FromWorker) => self.postMessage(message);

self.addEventListener('message', ({ data }: MessageEvent<ToWorker>) => {
  try {
    start(data.hex);
  } catch (error) {
    post({ type: 'error', message: error instanceof Error ? error.message : String(error) });
  }
});

function start(hex: string) {
  const uno = createUno(hex);
  let last = performance.now();
  let sent: PinLevels = {};
  let speedFrom = last;
  let cycles = 0;

  const tick = () => {
    const now = performance.now();
    const slice = Math.min(now - last, MAX_SLICE_MS);
    last = now;
    cycles += uno.run((slice / 1000) * CLOCK_HZ);

    const levels = uno.readLevels();
    if (!sameLevels(levels, sent)) {
      post({ type: 'pins', levels });
      sent = levels;
    }
    if (now - speedFrom >= SPEED_INTERVAL_MS) {
      post({ type: 'speed', ratio: cycles / CLOCK_HZ / ((now - speedFrom) / 1000) });
      speedFrom = now;
      cycles = 0;
    }
    setTimeout(tick, Math.max(0, FRAME_MS - (performance.now() - now)));
  };
  tick();
}

function sameLevels(a: PinLevels, b: PinLevels) {
  const names = Object.keys(a);
  return names.length === Object.keys(b).length && names.every((name) => a[name] === b[name]);
}
