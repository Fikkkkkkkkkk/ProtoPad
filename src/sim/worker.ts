import { createDevices } from './devices';
import type { FromWorker, ToWorker } from './messages';
import { CLOCK_HZ, createUno, type PinLevels, type Uno } from './uno';

const FRAME_MS = 16;
/** Longest stretch to catch up on. A slower computer runs slow instead of falling ever further behind. */
const MAX_SLICE_MS = 50;
const SPEED_INTERVAL_MS = 1000;

const post = (message: FromWorker) => self.postMessage(message);

let uno: Uno | null = null;
let devices: ReturnType<typeof createDevices> | null = null;

self.addEventListener('message', ({ data }: MessageEvent<ToWorker>) => {
  try {
    if (data.type === 'inputs') {
      uno?.setInputs(data.inputs);
    } else if (data.type === 'serial') {
      uno?.sendSerial(data.text);
    } else if (data.type === 'devices') {
      devices?.setWiring(data.devices);
    } else {
      uno = createUno(data.hex);
      // Before the first instruction, because a display misses nothing of its setup.
      devices = createDevices(uno);
      devices.setWiring(data.devices);
      start(uno, devices);
    }
  } catch (error) {
    post({ type: 'error', message: error instanceof Error ? error.message : String(error) });
  }
});

function start(uno: Uno, devices: ReturnType<typeof createDevices>) {
  let last = performance.now();
  let sent: PinLevels = {};
  let sentStates = '{}';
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
    const states = devices.read();
    const key = JSON.stringify(states);
    if (key !== sentStates) {
      post({ type: 'devices', states });
      sentStates = key;
    }
    const text = uno.readSerial();
    if (text) post({ type: 'serial', text });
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
