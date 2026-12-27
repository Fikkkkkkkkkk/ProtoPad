import type { Level } from './netlist';
import { CLOCK_HZ, type Uno } from './uno';

/** What a device pin is connected to: a pin that the program controls, by name, or a fixed level. */
export type PinSource = string | Level;

export type DeviceKind = 'servo' | 'buzzer' | 'lcd1602';

/** A part that reacts to the timing of signals, which levels averaged for the screen do not show. */
export interface DeviceWiring {
  id: string;
  kind: DeviceKind;
  pins: Record<string, PinSource>;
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

type Board = Pick<Uno, 'isHigh' | 'onPinChange' | 'cycles'>;
type IsHigh = (pin: string) => boolean;

interface Device {
  /** Called after any pin of the board changed, at a time in clock cycles. */
  update: (isHigh: IsHigh, at: number) => void;
  read: (isPowered: (plus: string, ground: string) => boolean, at: number) => DeviceState;
}

export function createDevices(board: Board) {
  const devices = new Map<string, { wiring: DeviceWiring; device: Device }>();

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

  board.onPinChange(() => {
    const at = board.cycles();
    for (const { wiring, device } of devices.values()) device.update(isHighAt(wiring), at);
  });

  return {
    /** Replaces the devices. Those that stay keep their state, such as the text on a display. */
    setWiring: (wirings: DeviceWiring[]) => {
      const previous = new Map(devices);
      devices.clear();
      for (const wiring of wirings) {
        const device = previous.get(wiring.id)?.device ?? CREATE[wiring.kind]();
        devices.set(wiring.id, { wiring, device });
      }
    },
    read: (): DeviceStates =>
      Object.fromEntries(
        [...devices].map(([id, { wiring, device }]) => [
          id,
          device.read(isPowered(wiring), board.cycles()),
        ]),
      ),
  };
}

const CREATE: Record<DeviceKind, () => Device> = {
  servo: createServo,
  buzzer: createBuzzer,
  lcd1602: createLcd,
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
        const length = ((at - rise) / CLOCK_HZ) * 1e6;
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

/** A buzzer is silent once its signal has not risen for this long. The lowest tone() is 31 Hz. */
const SILENCE_CYCLES = 0.06 * CLOCK_HZ;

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
      if (last === null || at - last > SILENCE_CYCLES) frequency = null;
      else if (rises > 1) frequency = Math.round((CLOCK_HZ * (rises - 1)) / (last - first));
      else if (rises === 1 && previous !== null && last - previous <= SILENCE_CYCLES) {
        frequency = Math.round(CLOCK_HZ / (last - previous));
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
