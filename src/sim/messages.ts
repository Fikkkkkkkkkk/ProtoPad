import type { BoardKind, PinInputs, PinLevels, PinSources, ProgramEnd } from './board';
import type { DeviceStates, DeviceWiring, Memories } from './devices';

/** To stop the program, terminate the worker. */
export type ToWorker =
  /** Loads what a board needs, to start sooner later. */
  | { type: 'prepare'; board: BoardKind }
  /** The program is in the format that the board's compiler gives. */
  | {
      type: 'start';
      board: BoardKind;
      program: string;
      devices: DeviceWiring[];
      memories: Memories;
    }
  | { type: 'inputs'; inputs: PinInputs }
  | { type: 'serial'; text: string }
  | { type: 'devices'; devices: DeviceWiring[] };

export type FromWorker =
  /** The program is about to run its first instruction. */
  | { type: 'started' }
  | { type: 'pins'; levels: PinLevels }
  | { type: 'sources'; sources: PinSources }
  | { type: 'devices'; states: DeviceStates }
  /** Only what changed. */
  | { type: 'memories'; changes: Memories }
  | { type: 'serial'; text: string }
  /** 1 is real time. */
  | { type: 'speed'; ratio: number }
  /** The program ended by itself. */
  | { type: 'ended'; end: ProgramEnd }
  | { type: 'error'; message: string };
