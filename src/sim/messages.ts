import type { PinLevels } from './uno';

/** Starts the program. To stop it, terminate the worker. */
export interface ToWorker {
  type: 'start';
  hex: string;
}

export type FromWorker =
  | { type: 'pins'; levels: PinLevels }
  /** 1 is real time. */
  | { type: 'speed'; ratio: number }
  | { type: 'error'; message: string };
