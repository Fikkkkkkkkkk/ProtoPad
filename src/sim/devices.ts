import type { Board } from './board';
import type { Level } from './netlist';
import { createDht, createSonar } from './sensors';

/** What a device pin is connected to: a pin that the program controls, by name, or a fixed level. */
export type PinSource = string | Level;

export type DeviceKind = 'servo' | 'buzzer' | 'lcd1602' | 'dht22' | 'hcsr04';

/** A part that reacts to the timing of signals, which levels averaged for the screen do not show. */
export interface DeviceWiring {
  id: string;
  kind: DeviceKind;
  pins: Record<string, PinSource>;
  /** What a sensor measures, by the names of the part's settings. */
  settings?: Record<string, number>;
}

export type DeviceState =
  | { kind: 'servo'; angle: number }
  /** In hertz, or null when silent. */
  | { kind: 'buzzer'; frequency: number | null }
  | LcdState;

export interface LcdState {
  kind: 'lcd1602';
  on: boolean;
  /** Character codes of both lines, 32 in total. */
  characters: number[];
  /** Pixel rows of the eight characters that a program can define, with the leftmost pixel in bit 4. */
  custom: number[];
  cursor: boolean;
  blink: boolean;
  /** Column and row of the cursor, which can be outside the screen. */
  cursorX: number;
  cursorY: number;
}

export type DeviceStates = Record<string, DeviceState>;

type IsHigh = (pin: string) => boolean;

/** How a device affects and learns about the board. Pins are the device's own. */
export interface DeviceIo {
  /** Whether the program holds a pin low. */
  isLow: IsHigh;
  isPowered: (plus: string, ground: string) => boolean;
  /** Something that the user has set, such as a temperature. */
  setting: (name: string) => number;
  /** Puts a level on a pin, or lets go of it with null. */
  drive: (pin: string, level: boolean | null) => void;
  /** See `Board`. */
  slack: number;
  /** Calls back at a time in microseconds. */
  at: (time: number, callback: () => void) => void;
}

export interface Device {
  /** Called after any pin of the board changed, at a time in microseconds. */
  update: (isHigh: IsHigh, at: number) => void;
  /** What to show, or null if the part looks the same. */
  read: (isPowered: DeviceIo['isPowered'], at: number) => DeviceState | null;
}

export function createDevices(
  board: Pick<Board, 'isHigh' | 'isLow' | 'onPinChange' | 'time' | 'at' | 'setSignals' | 'slack'>,
) {
  interface Entry {
    wiring: DeviceWiring;
    device: Device;
    /** What it puts on its pins. */
    driven: Map<string, boolean>;
  }
  let devices = new Map<string, Entry>();

  const isHighAt =
    ({ pins }: DeviceWiring) =>
    (pin: string) => {
      const source = pins[pin] ?? null;
      return typeof source === 'string' ? board.isHigh(source) : (source ?? 0) >= 0.5;
    };
  const isPowered = (wiring: DeviceWiring) => (plus: string, ground: string) => {
    const isHigh = isHighAt(wiring);
    return isHigh(plus) && !isHigh(ground) && (wiring.pins[ground] ?? null) !== null;
  };

  /** Tells the board about every pin that a sensor drives. */
  const sendSignals = () => {
    const signals: Record<string, boolean> = {};
    for (const { wiring, driven } of devices.values()) {
      if (driven.size === 0 || !isPowered(wiring)('VCC', 'GND')) continue;
      for (const [pin, level] of driven) {
        const source = wiring.pins[pin];
        if (typeof source === 'string') signals[source] = level;
      }
    }
    board.setSignals(signals);
  };

  const create = (first: DeviceWiring): Entry => {
    const { id } = first;
    const driven: Entry['driven'] = new Map();
    // It keeps answering after rewiring, but not once it is gone.
    const wiring = () => devices.get(id)?.wiring ?? first;
    const device = CREATE[first.kind]({
      slack: board.slack ?? 0,
      isLow: (pin) => {
        const source = wiring().pins[pin];
        return typeof source === 'string' && board.isLow(source);
      },
      isPowered: (plus, ground) => isPowered(wiring())(plus, ground),
      setting: (name) => wiring().settings?.[name] ?? 0,
      drive: (pin, level) => {
        if (level === null) driven.delete(pin);
        else driven.set(pin, level);
        sendSignals();
      },
      at: (time, callback) =>
        board.at(time, () => {
          if (devices.get(id)?.driven === driven) callback();
        }),
    });
    return { wiring: first, device, driven };
  };

  board.onPinChange(() => {
    const at = board.time();
    for (const { wiring, device } of devices.values()) device.update(isHighAt(wiring), at);
  });

  return {
    /** Replaces the devices. Those that stay keep their state, such as the text on a display. */
    setWiring: (wirings: DeviceWiring[]) => {
      devices = new Map(
        wirings.map((wiring) => {
          const entry = devices.get(wiring.id) ?? create(wiring);
          return [wiring.id, { ...entry, wiring }];
        }),
      );
      sendSignals();
    },
    read: (): DeviceStates =>
      Object.fromEntries(
        [...devices].flatMap(([id, { wiring, device }]) => {
          const state = device.read(isPowered(wiring), board.time());
          return state ? [[id, state]] : [];
        }),
      ),
  };
}

const CREATE: Record<DeviceKind, (io: DeviceIo) => Device> = {
  servo: createServo,
  buzzer: createBuzzer,
  lcd1602: createLcd,
  dht22: createDht,
  hcsr04: createSonar,
};

/** Pulse lengths in microseconds at 0 and 180 degrees, as Arduino's Servo library sends them. */
const SERVO_MIN = 544;
const SERVO_MAX = 2400;
/** Longer pulses are not meant for a servo. */
const SERVO_LIMIT = 3000;

function createServo(): Device {
  let rise: number | null = null;
  let wasHigh = false;
  let pulse: number | null = null;
  let angle = 0;
  return {
    update: (isHigh, at) => {
      const high = isHigh('PWM');
      if (high === wasHigh) return;
      wasHigh = high;
      if (high) rise = at;
      else if (rise !== null) {
        const length = at - rise;
        if (length <= SERVO_LIMIT) pulse = length;
      }
    },
    read: (isPowered) => {
      if (pulse !== null && isPowered('V+', 'GND')) {
        const turned = ((pulse - SERVO_MIN) / (SERVO_MAX - SERVO_MIN)) * 180;
        angle = Math.round(Math.min(180, Math.max(0, turned)));
      }
      pulse = null;
      return { kind: 'servo', angle };
    },
  };
}

/** A buzzer is silent once its signal has not risen for this many microseconds. The lowest tone() is 31 Hz. */
const SILENCE = 60_000;

function createBuzzer(): Device {
  let wasHigh = false;
  let last: number | null = null;
  let previous: number | null = null;
  /** First rise and number of rises since the last read. */
  let first = 0;
  let rises = 0;
  let frequency: number | null = null;
  return {
    update: (isHigh, at) => {
      // Sound comes from the voltage across it, whichever way round it is connected.
      const high = isHigh('1') !== isHigh('2');
      if (high && !wasHigh) {
        previous = last;
        last = at;
        if (rises === 0) first = at;
        rises++;
      }
      wasHigh = high;
    },
    read: (_, at) => {
      if (last === null || at - last > SILENCE) frequency = null;
      else if (rises > 1) frequency = Math.round((1e6 * (rises - 1)) / (last - first));
      else if (rises === 1 && previous !== null && last - previous <= SILENCE) {
        frequency = Math.round(1e6 / (last - previous));
      }
      rises = 0;
      return { kind: 'buzzer', frequency };
    },
  };
}

const LCD_COLUMNS = 16;
const LCD_ROWS = 2;
/** The memory holds more characters per line than are visible, for scrolling. */
const LCD_LINE = 40;
const LCD_SECOND_LINE = 0x40;
const SPACE = 0x20;
const DATA_PINS = ['D0', 'D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7'];

/** The HD44780 controller of character displays. It is always ready, unlike a real one. */
function createLcd(): Device {
  const text = new Uint8Array(0x80).fill(SPACE);
  const custom = new Uint8Array(64);
  let address = 0;
  let writesCustom = false;
  let isFourBit = false;
  let firstHalf: number | null = null;
  let step = 1;
  let shiftsOnWrite = false;
  let shift = 0;
  let on = false;
  let cursor = false;
  let blink = false;
  let wasEnabled = false;

  const scroll = (by: number) => {
    shift = (shift + by + LCD_LINE) % LCD_LINE;
  };
  const advance = (by: number) => {
    if (writesCustom) {
      address = (address + by) & 0x3f;
      return;
    }
    const line = address >= LCD_SECOND_LINE ? 1 : 0;
    const total = LCD_LINE * LCD_ROWS;
    const position = (line * LCD_LINE + (address % LCD_SECOND_LINE) + by + total) % total;
    address = Math.floor(position / LCD_LINE) * LCD_SECOND_LINE + (position % LCD_LINE);
  };

  const write = (value: number) => {
    if (writesCustom) custom[address] = value & 0x1f;
    else text[address] = value;
    advance(step);
    if (shiftsOnWrite && !writesCustom) scroll(step);
  };

  // The highest bit that is set says which command it is.
  const command = (value: number) => {
    if (value & 0x80) {
      address = value & 0x7f;
      writesCustom = false;
    } else if (value & 0x40) {
      address = value & 0x3f;
      writesCustom = true;
    } else if (value & 0x20) {
      isFourBit = (value & 0x10) === 0;
    } else if (value & 0x10) {
      const by = value & 0x04 ? 1 : -1;
      if (value & 0x08) scroll(-by);
      else advance(by);
    } else if (value & 0x08) {
      on = (value & 0x04) !== 0;
      cursor = (value & 0x02) !== 0;
      blink = (value & 0x01) !== 0;
    } else if (value & 0x04) {
      step = value & 0x02 ? 1 : -1;
      shiftsOnWrite = (value & 0x01) !== 0;
    } else if (value !== 0) {
      if (value === 1) {
        text.fill(SPACE);
        step = 1;
      }
      address = 0;
      shift = 0;
      writesCustom = false;
    }
  };

  return {
    update: (isHigh) => {
      const enabled = isHigh('E');
      const latches = wasEnabled && !enabled;
      wasEnabled = enabled;
      if (!latches || isHigh('RW')) return;
      const data = DATA_PINS.reduce((sum, pin, bit) => sum + (isHigh(pin) ? 1 << bit : 0), 0);
      let value = data;
      if (isFourBit) {
        if (firstHalf === null) {
          firstHalf = data & 0xf0;
          return;
        }
        value = firstHalf | (data >> 4);
        firstHalf = null;
      }
      if (isHigh('RS')) write(value);
      else command(value);
    },
    read: (isPowered) => {
      const characters: number[] = [];
      for (let row = 0; row < LCD_ROWS; row++) {
        for (let column = 0; column < LCD_COLUMNS; column++) {
          const at = row * LCD_SECOND_LINE + ((column + shift) % LCD_LINE);
          characters.push(text[at] ?? SPACE);
        }
      }
      const position = writesCustom ? 0 : address;
      return {
        kind: 'lcd1602',
        on: on && isPowered('VDD', 'VSS'),
        characters,
        custom: [...custom],
        cursor,
        blink,
        cursorX: ((position % LCD_SECOND_LINE) - shift + LCD_LINE) % LCD_LINE,
        cursorY: position >= LCD_SECOND_LINE ? 1 : 0,
      };
    },
  };
}
