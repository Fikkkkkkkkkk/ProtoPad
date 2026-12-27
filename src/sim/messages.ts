import type { PinInputs, PinLevels } from './uno';

/** To stop the program, terminate the worker. */
export type ToWorker = { type: 'start'; hex: string } | { type: 'inputs'; inputs: PinInputs };

export type FromWorker =
  | { type: 'pins'; levels: PinLevels }
  | { type: 'serial'; text: string }
  /** 1 is real time. */
  | { type: 'speed'; ratio: number }
  | { type: 'error'; message: string };
