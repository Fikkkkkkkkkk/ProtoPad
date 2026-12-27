import type { DeviceStates, DeviceWiring } from './devices';
import type { PinInputs, PinLevels } from './uno';

/** To stop the program, terminate the worker. */
export type ToWorker =
  | { type: 'start'; hex: string; devices: DeviceWiring[] }
  | { type: 'inputs'; inputs: PinInputs }
  | { type: 'serial'; text: string }
  | { type: 'devices'; devices: DeviceWiring[] };

export type FromWorker =
  | { type: 'pins'; levels: PinLevels }
  | { type: 'devices'; states: DeviceStates }
  | { type: 'serial'; text: string }
  /** 1 is real time. */
  | { type: 'speed'; ratio: number }
  | { type: 'error'; message: string };
