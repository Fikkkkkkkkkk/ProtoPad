/** Boards that a sketch can be compiled for and run on. */
export const BOARD_KINDS = ['uno', 'pico', 'esp32'] as const;
export type BoardKind = (typeof BOARD_KINDS)[number];

/** Share of the time each output pin was high, 0 to 1. Input pins are left out. */
export type PinLevels = Record<string, number>;

/** What the circuit applies to input pins, where 1 is the board's supply voltage. Pins that nothing drives are left out. */
export type PinInputs = Record<string, number>;

/** An emulated board running a program. Time is in microseconds, because clock speeds differ. */
export interface Board {
  /** Runs for at least this long and returns how long it ran. */
  run: (microseconds: number) => number;
  /** Pin levels, averaged over the time since the previous call. */
  readLevels: () => PinLevels;
  /** Text sent over the serial port since the previous call. */
  readSerial: () => string;
  /** Sends text to the serial port, at the speed that the program has set. */
  sendSerial: (text: string) => void;
  /** Replaces everything that the circuit applies to the input pins. */
  setInputs: (inputs: PinInputs) => void;
  /** Whether the program drives a pin high at this moment. */
  isHigh: (pin: string) => boolean;
  /** Calls back whenever output pins may have changed. */
  onPinChange: (listener: () => void) => void;
  /** Time since the start. */
  time: () => number;
}
