import type { Board, PinSignals } from './board';
import { createColorScreen } from './colorScreen';
import { createDialer } from './dialer';
import { createI2cLcd, createLcd, createOled, LCD_2004 } from './displays';
import { createEncoder } from './encoder';
import type { Sectors } from './fat';
import { createI2cWires } from './i2cWires';
import { createIrReceiver } from './infrared';
import { createKeypad } from './keypad';
import type { Level } from './netlist';
import { createPixels } from './pixels';
import { createClock, createMotionSensor } from './registerParts';
import { createSdCard } from './sdCard';
import { createDht, createSonar } from './sensors';
import { createShiftRegister } from './shiftRegister';
import { createSignalMeter } from './signalMeter';
import { createSpiWires } from './spiWires';
import { createStepper } from './stepper';
import { createMicrophone, createPulseSensor } from './waves';
import { createWeightSensor } from './weight';

/** What a device pin is connected to: a pin that the program controls, by name, or a fixed level. */
export type PinSource = string | Level;

export type DeviceKind =
  | 'servo'
  | 'buzzer'
  | 'lcd1602'
  | 'lcd1602i2c'
  | 'ssd1306'
  | 'dht22'
  | 'hcsr04'
  | 'ds1307'
  | 'mpu6050'
  | 'keypad'
  | 'lcd2004i2c'
  | 'pixels'
  | 'ky040'
  | 'stepper'
  | 'irReceiver'
  | 'hx711'
  | 'ili9341'
  | 'sdCard'
  | 'smallMicrophone'
  | 'bigMicrophone'
  | 'pulseSensor'
  | 'dialer'
  | 'shiftRegister';

/** What parts keep without power, by part id. */
export type Memories = Record<string, Sectors>;

/** A part that reacts to the timing of signals, which levels averaged for the screen do not show. */
export interface DeviceWiring {
  id: string;
  kind: DeviceKind;
  pins: Record<string, PinSource>;
  /** What a sensor measures, or how the user operates the part, by name. */
  settings?: Record<string, number>;
}

export type DeviceState =
  | { kind: 'servo'; angle: number }
  /** In hertz, or null when silent. */
  | { kind: 'buzzer'; frequency: number | null }
  /** In degrees. */
  | { kind: 'stepper'; angle: number }
  /** As 0xRRGGBB. Empty while they have no power. */
  | { kind: 'pixels'; colors: number[] }
  /** What it does to the part's `contacts`, as the user does with `controls`. */
  | { kind: 'shiftRegister'; switches: Record<string, number> }
  | LcdState
  | OledState
  | ColorScreenState;

export interface ColorScreenState {
  kind: 'ili9341';
  /** Whether its backlight is on. */
  isLit: boolean;
  /** Rows of RGB565 with the lower byte first, in base64. Null while the program has not switched it on. */
  pixels: string | null;
}

export interface OledState {
  kind: 'ssd1306';
  /**
   * In base64, or null while it is dark. Each byte is a column of eight pixels, with the top one in the
   * lowest bit, and goes from left to right through each of the eight lines.
   */
  pixels: string | null;
  /** Brightness, up to 255. */
  contrast: number;
}

export interface LcdState {
  kind: 'lcd1602';
  on: boolean;
  /** Character codes of all rows, one after the other. */
  characters: number[];
  /** Pixel rows of the eight characters that a program can define, with the leftmost pixel in bit 4. */
  custom: number[];
  cursor: boolean;
  blink: boolean;
  /** Column and row of the cursor, which can be outside the screen. */
  cursorX: number;
  cursorY: number;
  /** Whether the program has it on, if it can control it. */
  backlight?: boolean;
}

export type DeviceStates = Record<string, DeviceState>;

type IsHigh = (pin: string) => boolean;

/** How a device affects and learns about the board. Pins are the device's own. */
export interface DeviceIo {
  /** Whether the program holds a pin low. */
  isLow: IsHigh;
  isPowered: (plus: string, ground: string) => boolean;
  /** Whether a pin is connected to ground, or to a pin that the program holds low. */
  isGrounded: IsHigh;
  /** Something that the user has set, such as a temperature. */
  setting: (name: string) => number;
  /** Puts a level on a pin, or lets go of it with null. A number is a share of the part's own supply voltage. */
  drive: (pin: string, level: boolean | number | null) => void;
  /** What it kept from an earlier program, if anything. */
  memory: Sectors | undefined;
  /** See `Board`. */
  slack: number;
  /** The current time in microseconds. */
  now: () => number;
  /** Calls back at a time in microseconds. */
  at: (time: number, callback: () => void) => void;
}

/** How a program reaches a part over I2C. Pins are the part's own. */
export interface I2cPart {
  address: number;
  sda: string;
  scl: string;
  isOn: () => boolean;
  /** Called at the start of each transfer. */
  start: () => void;
  write: (byte: number) => void;
  read: () => number;
}

/** How a program reaches a part over SPI. Pins are the part's own. */
export interface SpiPart {
  sck: string;
  mosi: string;
  miso: string;
  /** The part only listens while this is low. Without it, it always does. */
  cs?: string;
  /** Whether it follows the wires itself, bit by bit, if a program sets the pins without the SPI hardware. */
  isBitwise?: boolean;
  isOn: () => boolean;
  /** Takes a byte, and gives the one that the part sends in the meantime. */
  transfer: (byte: number) => number;
}

export interface Device {
  i2c?: I2cPart;
  spi?: SpiPart;
  /** Whether it works without power. */
  isPassive?: boolean;
  /** Called with a whole message at one of its pins, on boards that do not send it bit by bit. */
  message?: { pin: string; receive: (bits: boolean[]) => void };
  /** Called after its wires or settings changed. */
  onRewire?: () => void;
  /** Called after any pin of the board changed, at a time in microseconds. */
  update: (isHigh: IsHigh, at: number) => void;
  /** What to show, or null if the part looks the same. */
  read: (isPowered: DeviceIo['isPowered'], at: number) => DeviceState | null;
  /** Gives what changed in its memory since the previous call, if anything. */
  takeChanges?: () => Sectors | null;
}

export function createDevices(
  board: Pick<
    Board,
    | 'isHigh'
    | 'isLow'
    | 'onPinChange'
    | 'onMessage'
    | 'time'
    | 'at'
    | 'setSignals'
    | 'setI2c'
    | 'setSpi'
    | 'slack'
  >,
  memories: Memories = {},
) {
  interface Entry {
    wiring: DeviceWiring;
    device: Device;
    /** What it puts on its pins. */
    driven: Map<string, boolean | number>;
    /** Follows the wires of an I2C part. */
    listen: (() => void) | null;
    /** Follows the wires of an SPI part. */
    spiWires: ReturnType<typeof createSpiWires> | null;
  }
  const meter = createSignalMeter(board.time);
  let devices = new Map<string, Entry>();
  // A part that is removed and comes back is a new one, which has nothing in its memory.
  const kept = new Map(Object.entries(memories));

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
    const signals: PinSignals = {};
    for (const { wiring, device, driven } of devices.values()) {
      if (driven.size === 0) continue;
      const isOn = device.isPassive || (device.i2c?.isOn() ?? isPowered(wiring)('VCC', 'GND'));
      if (!isOn) continue;
      const supply = Number(wiring.pins.VCC ?? 1);
      for (const [pin, level] of driven) {
        const source = wiring.pins[pin];
        if (typeof source !== 'string') continue;
        // A program can also supply a part from one of its pins, which are always at the full voltage.
        const share = Number.isNaN(supply) ? 1 : supply;
        signals[source] = typeof level === 'number' ? level * share : level;
      }
    }
    board.setSignals(signals);
    meter.update(signals);
  };

  const create = (first: DeviceWiring): Entry => {
    const { id } = first;
    const driven: Entry['driven'] = new Map();
    // It keeps answering after rewiring, but not once it is gone.
    const wiring = () => devices.get(id)?.wiring ?? first;
    const memory = kept.get(id);
    kept.delete(id);
    const io: DeviceIo = {
      memory,
      slack: board.slack ?? 0,
      now: board.time,
      isLow: (pin) => {
        const source = wiring().pins[pin];
        return typeof source === 'string' && board.isLow(source);
      },
      isPowered: (plus, ground) => isPowered(wiring())(plus, ground),
      isGrounded: (pin) => {
        const source = wiring().pins[pin];
        return typeof source === 'string' ? board.isLow(source) : source === 0;
      },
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
    };
    const device = CREATE[first.kind](io);
    const listen = device.i2c ? createI2cWires(device.i2c, io) : null;
    const spiWires = device.spi && !device.spi.isBitwise ? createSpiWires(device.spi) : null;
    return { wiring: first, device, driven, listen, spiWires };
  };

  /**
   * The SPI parts that listen now. Found when a pin changes and not for each byte, as a screen gets a
   * million of them in a second.
   */
  let selected: { wiring: DeviceWiring; spi: SpiPart; spiWires: Entry['spiWires'] }[] = [];
  const select = () => {
    selected = [];
    for (const { wiring, device, spiWires } of devices.values()) {
      if (!device.spi) continue;
      const { cs } = device.spi;
      const source = cs === undefined ? 0 : (wiring.pins[cs] ?? null);
      const isSelected = typeof source === 'string' ? board.isLow(source) : source === 0;
      if (isSelected && device.spi.isOn()) selected.push({ wiring, spi: device.spi, spiWires });
      else spiWires?.reset();
    }
  };
  board.setSpi((wires, byte) => {
    let answer = 0xff;
    for (const { wiring, spi, spiWires } of selected) {
      if (wiring.pins[spi.sck] !== wires.sck || wiring.pins[spi.mosi] !== wires.mosi) continue;
      spiWires?.reset();
      const sent = spi.transfer(byte);
      if (wiring.pins[spi.miso] === wires.miso) answer &= sent;
    }
    return answer;
  });

  board.onPinChange(() => {
    const at = board.time();
    for (const { wiring, device, listen } of devices.values()) {
      device.update(isHighAt(wiring), at);
      listen?.();
    }
    select();
    for (const { wiring, spiWires } of selected) spiWires?.update(isHighAt(wiring));
  });

  board.onMessage?.((pin, bits) => {
    for (const { wiring, device } of devices.values()) {
      const { message } = device;
      if (message && wiring.pins[message.pin] === pin) message.receive(bits);
    }
  });

  /** The parts that take part in the current transfer. Several can have the same address. */
  let addressed: I2cPart[] = [];
  board.setI2c({
    start: (sda, scl, address) => {
      addressed = [...devices.values()].flatMap(({ wiring: { pins }, device: { i2c } }) =>
        i2c?.address === address && pins[i2c.sda] === sda && pins[i2c.scl] === scl && i2c.isOn()
          ? [i2c]
          : [],
      );
      for (const part of addressed) part.start();
      return addressed.length > 0;
    },
    write: (byte) => {
      for (const part of addressed) part.write(byte);
      return addressed.length > 0;
    },
    // Without an answer, the wires stay high. Of several, each can pull them low.
    read: () => addressed.reduce((byte, part) => byte & part.read(), 0xff),
    stop: () => {
      addressed = [];
    },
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
      for (const { wiring, device } of devices.values()) {
        device.onRewire?.();
        // Its wires can lead to other pins now, or it is new.
        if (device.spi) device.update(isHighAt(wiring), board.time());
      }
      select();
      sendSignals();
    },
    read: (): DeviceStates =>
      Object.fromEntries(
        [...devices].flatMap(([id, { wiring, device }]) => {
          const state = device.read(isPowered(wiring), board.time());
          return state ? [[id, state]] : [];
        }),
      ),
    /** What sensors put on the board's pins, averaged since the previous call. */
    readSignals: meter.read,
    /** What changed in the memories of parts since the previous call. Null if nothing did. */
    takeChanges: (): Memories | null => {
      const changes = [...devices].flatMap(([id, { device }]) => {
        const changed = device.takeChanges?.();
        return changed ? [[id, changed] as const] : [];
      });
      return changes.length > 0 ? Object.fromEntries(changes) : null;
    },
  };
}

const CREATE: Record<DeviceKind, (io: DeviceIo) => Device> = {
  servo: createServo,
  buzzer: createBuzzer,
  lcd1602: () => createLcd(),
  lcd1602i2c: (io) => createI2cLcd(io),
  lcd2004i2c: (io) => createI2cLcd(io, LCD_2004),
  ssd1306: createOled,
  dht22: createDht,
  hcsr04: createSonar,
  ds1307: createClock,
  mpu6050: createMotionSensor,
  keypad: createKeypad,
  pixels: createPixels,
  ky040: createEncoder,
  stepper: createStepper,
  irReceiver: createIrReceiver,
  hx711: createWeightSensor,
  ili9341: createColorScreen,
  sdCard: createSdCard,
  smallMicrophone: createMicrophone(1),
  bigMicrophone: createMicrophone(2),
  pulseSensor: createPulseSensor,
  dialer: createDialer,
  shiftRegister: createShiftRegister,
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
