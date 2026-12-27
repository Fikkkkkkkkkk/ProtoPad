import type { BoardKind, PinInputs, PinLevels } from './board';
import type { DeviceStates, DeviceWiring } from './devices';

/** To stop the program, terminate the worker. */
export type ToWorker =
  /** The program is in the format that the board's compiler gives. */
  | { type: 'start'; board: BoardKind; program: string; devices: DeviceWiring[] }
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
