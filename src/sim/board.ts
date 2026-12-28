/** Boards that a program can run on. */
export const BOARD_KINDS = [
  'uno',
  'nano',
  'mega',
  'pico',
  'nanoRp2040',
  'featherRp2040',
  'esp32',
  'featherEsp32',
  'pi',
] as const;
export type BoardKind = (typeof BOARD_KINDS)[number];

/** Share of the time each output pin was high, 0 to 1. Input pins are left out. */
export type PinLevels = Record<string, number>;

/** What the circuit applies to input pins, where 1 is the board's supply voltage. Pins that nothing drives are left out. */
export type PinInputs = Record<string, number>;

/** What parts put on pins themselves: high, low, or a share of the board's supply voltage. */
export type PinSignals = Record<string, boolean | number>;

/** What else gives pins a voltage, as shares of the board's supply voltage. */
export interface PinSources {
  /** The pull-ups (1) and pull-downs (0) of input pins that the program has switched on. */
  pulls: Record<string, number>;
  /** What sensors put out, averaged over time. */
  signals: Record<string, number>;
}

/** How a program ended by itself. Without a message, there was no error. */
export interface ProgramEnd {
  message: string | null;
  /** One-based position of the error in the program, if known. */
  line: number | null;
  column: number | null;
}

/** The parts on a board's I2C pins, as a program finds them. Pins are the board's. */
export interface I2cBus {
  /** Begins a transfer. Returns whether a part has this address. */
  start: (sda: string, scl: string, address: number, isRead: boolean) => boolean;
  /** Returns whether a part accepts the byte. */
  write: (byte: number) => boolean;
  read: () => number;
  stop: () => void;
}

/** Pins of a board that its SPI hardware uses. Empty for those that it does not. */
export interface SpiWires {
  sck: string;
  mosi: string;
  miso: string;
}

/** Sends a byte to the parts on these pins, and returns what they answer. */
export type SpiTransfer = (wires: SpiWires, byte: number) => number;

/** An emulated board running a program. Time is in microseconds, because clock speeds differ. */
export interface Board {
  /** Runs for at least this long and returns how long it ran. */
  run: (microseconds: number) => number | Promise<number>;
  /** Whether the program has ended, on boards where it can. */
  end?: () => ProgramEnd | null;
  /** Pin levels, averaged over the time since the previous call. */
  readLevels: () => PinLevels;
  /** The pull-ups (1) and pull-downs (0) that the program has switched on, by input pin. */
  readPulls: () => Record<string, number>;
  /** Text sent over the serial port since the previous call. */
  readSerial: () => string;
  /** Sends text to the serial port, at the speed that the program has set. */
  sendSerial: (text: string) => void;
  /** Replaces everything that the circuit applies to the input pins. */
  setInputs: (inputs: PinInputs) => void;
  /** Whether the program drives a pin high at this moment. */
  isHigh: (pin: string) => boolean;
  /** Connects the parts that the program reaches over I2C. */
  setI2c: (bus: I2cBus) => void;
  /** Connects the parts that the program reaches over SPI. */
  setSpi: (transfer: SpiTransfer) => void;
  /**
   * Calls back with the bits of each message for color lights, on boards whose emulator sends these
   * as a whole. The pulses of such a message do not have the right length.
   */
  onMessage?: (listener: (pin: string, bits: boolean[]) => void) => void;
  /** Whether the program drives a pin low at this moment. */
  isLow: (pin: string) => boolean;
  /** Replaces what sensors apply to input pins, which goes before `setInputs`. */
  setSignals: (signals: PinSignals) => void;
  /**
   * How much longer than on a real board it takes to turn a pin around, in microseconds. Sensors that
   * answer on the same pin wait for this.
   */
  slack?: number;
  /** Calls back once at a time, or as soon as possible after it. */
  at: (time: number, callback: () => void) => void;
  /** Calls back whenever output pins may have changed. */
  onPinChange: (listener: () => void) => void;
  /** Time since the start. */
  time: () => number;
}
