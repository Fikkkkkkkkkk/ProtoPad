import { fontA00 } from '@wokwi/elements/dist/esm/lcd1602-font-a00';
import type { BoardKind } from '../sim/board';
import type { DeviceKind, DeviceState, LcdState } from '../sim/devices';
import { KEYPAD_KEYS, KEYPAD_PINS } from '../sim/keypad';
import type { Level } from '../sim/netlist';
import {
  ESP32_PINS,
  FEATHER_ESP32_PINS,
  FEATHER_RP2040_PINS,
  MEGA_PINS,
  NANO_PINS,
  NANO_RP2040_PINS,
  PI_PINS,
  PICO_PINS,
  UNO_PINS,
} from '../sim/pins';
import { drawColorScreen } from './colorScreenImage';
import { COMPONENTS, type ComponentDefinition, type ComponentId, tagOf } from './components';
import { formatOhms } from './ohms';
import { oledImage } from './oledImage';

/** How the user has set a part, such as a knob's position. Empty until it is first touched. */
export type PartState = Record<string, number>;

/** Something that a sensor measures, which the user sets with a slider. */
export interface Setting {
  /** Its key in the part's state. */
  name: string;
  label: string;
  unit: string;
  min: number;
  max: number;
  step: number;
  initial: number;
  /** Name of a button that sets the highest value for as long as the user holds it. */
  burst?: string;
}

export const CATEGORIES = [
  'Boards',
  'Lights',
  'Controls',
  'Sensors',
  'Outputs',
  'Resistors',
] as const;

export interface PartDef {
  label: string;
  category: (typeof CATEGORIES)[number];
  /** Custom element that draws the part and exposes its `pinInfo`. */
  tag: string;
  /** Whether it comes from `components/`, so that its drawing already has the canvas's scale. */
  onGrid?: boolean;
  /** Attributes passed to the element. */
  attrs?: Record<string, string>;
  /** For boards that run the user's program: which one it is, and the pins that the program controls. */
  board?: {
    kind: BoardKind;
    pins: string[];
    /** Its supply voltage, if that is not 3.3V. */
    volts?: number;
    /** Supplies that carry 5V on a board with 3.3V. Their level is 1, as no more may reach a pin. Only the multimeter tells. */
    fiveVolts?: string[];
    /** What programs for it are written in, if not Arduino's C++. */
    language?: 'python';
    /** Whether it takes long to start, so that it is better prepared before the user runs a program. */
    isSlowToStart?: boolean;
    /** What to expect of compiling for it, if that can take long. */
    compileNote?: string;
  };
  /** Whether it has sockets instead of legs, so that it does not plug into a breadboard. */
  sockets?: boolean;
  /** Pins that the part holds at a fixed level while the simulation runs, where 1 is the board's supply voltage. */
  supplies?: Record<string, number>;
  /** Pins joined through a resistance, which the user can change on each part. */
  resistance?: {
    pins: [string, string];
    ohms: number;
    /** Element attributes that show the resistance. */
    attrs: (ohms: number) => Record<string, string>;
  };
  /** Pairs of pins that the part joins in its current state. */
  contacts?: (state: PartState) => [string, string][];
  /** Resistances between two ends, each with a tap somewhere from the first end (0) to the second (1). */
  dividers?: (
    state: PartState,
    /** The voltage of its supply, for sensors whose output does not depend on it. */
    supplyVolts: () => number,
  ) => { ends: [string, string]; tap: string; position: number }[];
  /** Whether the part's pins are holes that the legs of other parts plug into. */
  holes?: boolean;
  /** Simulates the part from the exact signals at these pins, instead of only their levels. */
  device?: {
    kind: DeviceKind;
    pins: string[];
    /** For lights that pass on what they receive: how many there are, and between which pins. */
    chain?: { input: string; output: string; count: number };
    /** Whether it gets what parts with `isRemote` send. Without wires, that reaches all of them. */
    hearsRemote?: boolean;
    /** Whether it keeps files, which the user can look at. */
    hasFiles?: boolean;
  };
  /** Whether it sends through the air. The `code` in its state is what it sends, or 0. It has no pins. */
  isRemote?: boolean;
  /** Pairs of pins that light up when current flows from the first to the second, and need a resistor for it. */
  lights?: [anode: string, cathode: string][];
  /** Pins without which it does nothing. Of several for the voltage, one is enough. */
  power?: {
    plus: string[];
    ground: string;
    /** Whether it also works with the two swapped. */
    isReversible?: boolean;
  };
  /** What the levels at its pins do to its state, such as closing the contacts of a relay. */
  reacts?: (level: (pin: string) => Level) => PartState;
  /** Pins of a diode, which `reacts` to the levels that they would have without it. */
  oneWay?: [anode: string, cathode: string];
  /** Levels that it puts on its own pins, depending on its state. */
  drives?: (state: PartState) => Record<string, number>;
  /** Outputs that repeat what is at an input at once, so that parts behind them get exact signals. */
  follows?: (state: PartState) => [output: string, input: string][];
  /** Pins that must not lead straight to a pin of the board, as it would have to give too much current. */
  fragile?: { pins: string[]; problem: string; advice: string };
  /** Element properties that show the levels at the part's pins, and what its device is doing. */
  visual?: (
    level: (pin: string) => Level,
    device?: DeviceState,
    ohms?: (pin: string) => number,
  ) => Record<string, unknown>;
  /** Draws what the element has no property for. */
  draw?: (element: HTMLElement, device?: DeviceState) => void;
  /** Events that the element sends when the user operates it, and how to read its state then. */
  controls?: { events: string[]; read: (element: HTMLElement, event: Event) => PartState };
  /** What the user sets while the part is selected, as its element has nothing to operate. */
  settings?: Setting[];
  /** For parts operated by dragging: where that is, as elsewhere a drag moves the part. */
  grip?: {
    area: string;
    /** Lets go, for elements that miss a release outside themselves. */
    release?: (element: HTMLElement) => void;
  };
}

/** Light from an LED between two pins, 0 to 1. It only conducts from anode to cathode. */
function glow(anode: Level, cathode: Level) {
  return anode === null || cathode === null ? 0 : Math.max(0, anode - cathode);
}

/** Up to this resistance, an LED is at its full brightness. */
const FULL_GLOW_OHMS = 220;

/** Light of an LED that gets its current through resistors. Eyes notice ten times less current as about half. */
function litThrough(
  level: (pin: string) => Level,
  ohms: ((pin: string) => number) | undefined,
  anode: string,
  cathode: string,
) {
  const light = glow(level(anode), level(cathode));
  if (light === 0 || !ohms) return light;
  const total = ohms(anode) + ohms(cathode);
  return light * Math.min(1, (FULL_GLOW_OHMS / total) ** 0.35);
}

const numberOf = (element: HTMLElement, property: string) => Number(Reflect.get(element, property));

/** A part that is described by its files in `components/`. */
function component(id: ComponentId, label?: string) {
  const { name, category, electrical, lamps = [] }: ComponentDefinition = COMPONENTS[id];
  const known = CATEGORIES.find((c) => c === category);
  if (!known) throw new Error(`Component ${id} has unknown category ${category}`);
  const base = { label: label ?? name, category: known, tag: tagOf(id), onGrid: true };
  switch (electrical.model) {
    case 'board':
      return {
        ...base,
        sockets: electrical.sockets,
        supplies: electrical.supplies,
        visual: (level) => ({
          lamps: Object.fromEntries(lamps.map(({ pin }) => [pin, level(pin) ?? 0])),
        }),
      } satisfies PartDef;
    case 'led':
      return {
        ...base,
        lights: [[electrical.anode, electrical.cathode]],
        visual: (level, _, ohms) => ({
          brightness: litThrough(level, ohms, electrical.anode, electrical.cathode),
        }),
      } satisfies PartDef;
    case 'module':
      return base;
    case 'holes':
      return { ...base, holes: true } satisfies PartDef;
    case 'switch':
      return {
        ...base,
        contacts: ({ pressed }) => (pressed ? [electrical.joins] : []),
        controls: PRESSABLE,
      } satisfies PartDef;
  }
}

const led = (label: string, color: string): PartDef => ({
  ...component('led-5mm', label),
  attrs: { color },
});

const PRESSABLE: PartDef['controls'] = {
  events: ['button-press', 'button-release'],
  read: (el) => ({ pressed: numberOf(el, 'pressed') }),
};

/** Four bands show two digits only. The element draws the wrong ones for anything between. */
const bands = (ohms: number) => ({ value: String(Number(ohms.toPrecision(2))) });

/** What a new resistor has, which suits an LED. */
const FIRST_OHMS = 220;

const potentiometer = (
  label: string,
  tag: string,
  grip: NonNullable<PartDef['grip']>,
): PartDef => ({
  label,
  category: 'Controls',
  tag,
  attrs: { min: '0', max: '1023' },
  power: { plus: ['VCC'], ground: 'GND', isReversible: true },
  dividers: ({ position = 0 }) => [{ ends: ['GND', 'VCC'], tap: 'SIG', position }],
  controls: {
    // The event itself is no use: keyboard input sends a second one that carries no value.
    events: ['input'],
    read: (el) => ({ position: numberOf(el, 'value') / 1023 }),
  },
  grip,
});

/** The power pins of most modules. */
const VCC_GND: PartDef['power'] = { plus: ['VCC'], ground: 'GND' };

const SPACE = 0x20;

function lcdScreen(state: LcdState | null, size = 32) {
  // All of them, because leaving one out would remove it from the element, which then fails to draw.
  if (!state)
    return {
      characters: Array<number>(size).fill(SPACE),
      cursor: false,
      blink: false,
      cursorX: 0,
      cursorY: 0,
      font: fontA00,
    };
  const { characters, cursor, blink, cursorX, cursorY, custom } = state;
  return { characters, cursor, blink, cursorX, cursorY, font: lcdFont(custom) };
}

/** The display's font with the program's own characters, which codes 0 to 7 and 8 to 15 both show. */
function lcdFont(custom: number[]) {
  const font = new Uint8Array(fontA00);
  custom.forEach((row, i) => {
    // Wokwi keeps the leftmost pixel in the lowest bit, and the display in the highest of five.
    const mirrored = [0, 1, 2, 3, 4].reduce(
      (sum, bit) => sum | (((row >> bit) & 1) << (4 - bit)),
      0,
    );
    font[i] = mirrored;
    font[i + custom.length] = mirrored;
  });
  return font;
}

const SEGMENTS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'DP'];
const BARS = Array.from({ length: 10 }, (_, i) => i + 1);
/** Share of the supply at which a relay's coil pulls its contacts over. */
const RELAY_THRESHOLD = 0.6;
/** An L293D has two pairs of channels, and each pair has a pin that switches it on. */
const DRIVER_CHANNELS = [1, 2, 3, 4].map((n) => ({ n, enable: n <= 2 ? 'EN1' : 'EN2' }));
const REGISTER_OUTPUTS = Array.from({ length: 8 }, (_, i) => `Q${i}`);
const DIP_SWITCHES = Array.from({ length: 8 }, (_, i) => i + 1);

/** What a TMP36 puts out, in volts. */
const tmp36Volts = (celsius: number) => 0.5 + celsius / 100;

const ARDUINO_SUPPLIES = { GND: 0, '5V': 1, '3.3V': 0.66 };
const ARDUINO_LAMPS: PartDef['visual'] = (level) => ({
  ledPower: level('5V') === 1,
  led13: (level('13') ?? 0) > 0,
});

const isPowered = (level: (pin: string) => Level) => glow(level('VCC'), level('GND')) > 0;

/** The digital output of a sensor module, which a comparator pulls low once the sensor detects enough. */
const comparator = (detected: boolean): [string, string] => ['DOUT', detected ? 'GND' : 'VCC'];

/** A thermistor of 10 kOhm at 25 degrees between the output and ground, with a resistor of 10 kOhm above it. */
function thermistorPosition(celsius: number) {
  const BETA = 3950;
  const ratio = Math.exp(BETA * (1 / (celsius + 273.15) - 1 / 298.15));
  return ratio / (ratio + 1);
}

/** Something that a sensor either notices or does not. */
const yesOrNo = (name: string, label: string): Setting => ({
  name,
  label,
  unit: '',
  min: 0,
  max: 1,
  step: 1,
  initial: 0,
});

/** How loud a sound is when a sound sensor's digital output goes high. */
const LOUD = 50;

const soundSensor = (label: string, tag: string, sensitivity: number) => ({
  label,
  category: 'Sensors' as const,
  tag,
  power: VCC_GND,
  settings: [
    {
      ...{ name: 'loudness', label: 'Loudness', unit: '%', min: 0, max: 100, step: 1, initial: 0 },
      burst: 'Clap',
    },
  ],
  contacts: ({ loudness = 0 }: PartState): [string, string][] => [
    ['DOUT', loudness * sensitivity > LOUD ? 'VCC' : 'GND'],
  ],
});

const colorsOf = (device?: DeviceState) => (device?.kind === 'pixels' ? device.colors : []);
const toRgb = (color: number) => ({
  r: (color >> 16) / 255,
  g: ((color >> 8) & 0xff) / 255,
  b: (color & 0xff) / 255,
});

const pixelDevice = (count: number): PartDef['device'] => ({
  kind: 'pixels',
  pins: ['VCC', 'GND', 'DIN'],
  chain: { input: 'DIN', output: 'DOUT', count },
});

/** Wokwi's lights in rows take a row and a column for each color, and those in a ring only a number. */
const drawPixels =
  (count: number): PartDef['draw'] =>
  async (element, device) => {
    // Its lights do not exist before it has drawn itself for the first time.
    await Reflect.get(element, 'updateComplete');
    const setPixel: (...args: unknown[]) => void = Reflect.get(element, 'setPixel');
    const columns = numberOf(element, 'cols');
    const colors = colorsOf(device);
    for (let i = 0; i < count; i++) {
      const place = columns ? [Math.floor(i / columns), i % columns] : [i];
      setPixel.call(element, ...place, toRgb(colors[i] ?? 0));
    }
  };

/** Saved circuits refer to parts by these keys, so do not rename them. */
const DEFINITIONS = {
  uno: {
    ...component('arduino-uno'),
    board: { kind: 'uno', pins: UNO_PINS, volts: 5 },
  },
  nano: {
    label: 'Arduino Nano',
    category: 'Boards',
    tag: 'wokwi-arduino-nano',
    board: { kind: 'nano', pins: NANO_PINS, volts: 5 },
    supplies: ARDUINO_SUPPLIES,
    visual: ARDUINO_LAMPS,
  },
  metroMini: {
    ...component('adafruit-metro-mini'),
    board: { kind: 'uno', pins: UNO_PINS, volts: 5 },
  },
  mega: {
    label: 'Arduino Mega',
    category: 'Boards',
    tag: 'wokwi-arduino-mega',
    sockets: true,
    board: { kind: 'mega', pins: MEGA_PINS, volts: 5 },
    supplies: { ...ARDUINO_SUPPLIES, IOREF: 1 },
    // Two more holes for the same two pins.
    contacts: () => [
      ['SDA', '20'],
      ['SCL', '21'],
    ],
    visual: ARDUINO_LAMPS,
  },
  pico: {
    // VBUS and VSYS carry 5V, which counts as 3.3V in its supplies: no more may reach a pin anyway.
    ...component('raspberry-pi-pico'),
    board: {
      kind: 'pico',
      pins: PICO_PINS,
      fiveVolts: ['VBUS', 'VSYS'],
      compileNote: 'The first time takes about 2 minutes.',
    },
  },
  nanoRp2040: {
    label: 'Arduino Nano RP2040 Connect',
    category: 'Boards',
    tag: 'wokwi-nano-rp2040-connect',
    board: {
      kind: 'nanoRp2040',
      fiveVolts: ['5V', 'VIN'],
      pins: NANO_RP2040_PINS,
      compileNote: 'The first time takes about 2 minutes.',
    },
    // As for the Pico, 5V counts as 3.3V.
    supplies: { GND: 0, '3.3V': 1, '5V': 1, VIN: 1 },
    visual: (level) => ({
      ledPower: level('3.3V') === 1,
      ledBuiltIn: (level('D13') ?? 0) > 0,
    }),
  },
  featherRp2040: {
    ...component('adafruit-feather-rp2040'),
    board: {
      kind: 'featherRp2040',
      pins: FEATHER_RP2040_PINS,
      fiveVolts: ['USB'],
      compileNote: 'The first time takes about 2 minutes.',
    },
  },
  esp32: {
    label: 'ESP32',
    category: 'Boards',
    tag: 'wokwi-esp32-devkit-v1',
    board: {
      kind: 'esp32',
      fiveVolts: ['VIN'],
      pins: ESP32_PINS,
      compileNote: 'The first time takes about 2 minutes, later ones about 20 seconds.',
    },
    // VIN carries 5V, which counts as 3.3V here, as for the Pico.
    supplies: { GND: 0, '3V3': 1, VIN: 1 },
    visual: (level) => ({ led1: (level('D2') ?? 0) > 0 }),
  },
  featherEsp32: {
    ...component('adafruit-feather-esp32-v2'),
    board: {
      kind: 'featherEsp32',
      pins: FEATHER_ESP32_PINS,
      fiveVolts: ['USB'],
      compileNote: 'The first time takes about 2 minutes, later ones about 20 seconds.',
    },
  },
  raspberryPi: {
    // 5V counts as 3.3V in its supplies, as for the Pico.
    ...component('raspberry-pi-4b'),
    board: {
      kind: 'pi',
      pins: PI_PINS,
      fiveVolts: ['5V'],
      language: 'python',
      isSlowToStart: true,
    },
  },
  raspberryPiZero: {
    ...component('raspberry-pi-zero'),
    board: {
      kind: 'pi',
      pins: PI_PINS,
      fiveVolts: ['5V'],
      language: 'python',
      isSlowToStart: true,
    },
  },
  breadboard: component('half-breadboard'),
  led: led('Red LED', 'red'),
  ledYellow: led('Yellow LED', 'yellow'),
  ledGreen: led('Green LED', 'green'),
  ledBlue: led('Blue LED', 'blue'),
  ledWhite: led('White LED', 'white'),
  rgbLed: {
    label: 'RGB LED',
    category: 'Lights',
    tag: 'wokwi-rgb-led',
    lights: [
      ['R', 'COM'],
      ['G', 'COM'],
      ['B', 'COM'],
    ],
    visual: (level, _, ohms) => ({
      ledRed: litThrough(level, ohms, 'R', 'COM'),
      ledGreen: litThrough(level, ohms, 'G', 'COM'),
      ledBlue: litThrough(level, ohms, 'B', 'COM'),
    }),
  },
  sevenSegment: {
    label: '7-segment digit',
    category: 'Lights',
    tag: 'wokwi-7segment',
    lights: SEGMENTS.map((pin) => [pin, 'COM']),
    visual: (level) => ({
      values: SEGMENTS.map((pin) => (glow(level(pin), level('COM')) > 0 ? 1 : 0)),
    }),
  },
  ledBar: {
    label: 'LED bar',
    category: 'Lights',
    tag: 'wokwi-led-bar-graph',
    lights: BARS.map((n) => [`A${n}`, `C${n}`]),
    visual: (level) => ({
      values: BARS.map((n) => (glow(level(`A${n}`), level(`C${n}`)) > 0 ? 1 : 0)),
    }),
  },
  pixel: {
    label: 'Colour LED (WS2812)',
    category: 'Lights',
    tag: 'wokwi-neopixel',
    power: { plus: ['VDD'], ground: 'VSS' },
    device: {
      kind: 'pixels',
      pins: ['VDD', 'VSS', 'DIN'],
      chain: { input: 'DIN', output: 'DOUT', count: 1 },
    },
    visual: (_, device) => toRgb(colorsOf(device)[0] ?? 0),
  },
  pixelStrip: {
    label: 'Colour LED strip',
    category: 'Lights',
    tag: 'wokwi-neopixel-matrix',
    power: VCC_GND,
    attrs: { rows: '1', cols: '8' },
    device: pixelDevice(8),
    draw: drawPixels(8),
  },
  pixelRing: {
    label: 'Colour LED ring',
    category: 'Lights',
    tag: 'wokwi-led-ring',
    power: VCC_GND,
    attrs: { pixels: '16' },
    device: pixelDevice(16),
    draw: drawPixels(16),
  },
  pixelMatrix: {
    label: 'Colour LED matrix',
    category: 'Lights',
    tag: 'wokwi-neopixel-matrix',
    power: VCC_GND,
    attrs: { rows: '8', cols: '8' },
    device: pixelDevice(64),
    draw: drawPixels(64),
  },
  smallButton: component('tactile-pushbutton'),
  button: {
    label: 'Button',
    category: 'Controls',
    tag: 'wokwi-pushbutton',
    attrs: { color: 'green' },
    contacts: ({ pressed }) => (pressed ? [['1.l', '2.l']] : []),
    controls: PRESSABLE,
  },
  slideSwitch: {
    label: 'Slide switch',
    category: 'Controls',
    tag: 'wokwi-slide-switch',
    contacts: ({ right }) => [['2', right ? '3' : '1']],
    controls: { events: ['input'], read: (el) => ({ right: numberOf(el, 'value') }) },
  },
  dipSwitch: {
    label: 'DIP switch',
    category: 'Controls',
    tag: 'wokwi-dip-switch-8',
    contacts: (state) =>
      DIP_SWITCHES.filter((n) => state[n]).map((n): [string, string] => [`${n}a`, `${n}b`]),
    controls: {
      events: ['switch-change'],
      read: (el) => {
        const values: number[] = Reflect.get(el, 'values');
        return Object.fromEntries(DIP_SWITCHES.map((n) => [n, values[n - 1] ?? 0]));
      },
    },
  },
  encoder: {
    label: 'Rotary knob',
    category: 'Controls',
    tag: 'wokwi-ky-040',
    power: VCC_GND,
    device: { kind: 'ky040', pins: ['CLK', 'DT', 'SW', 'VCC', 'GND'] },
    controls: {
      events: ['rotate-cw', 'rotate-ccw', 'button-press', 'button-release'],
      // The element only updates `pressed` after its event.
      read: (el, { type }) => ({
        angle: numberOf(el, 'angle'),
        pressed: Number(type === 'button-press'),
      }),
    },
  },
  keypad: {
    label: 'Keypad',
    category: 'Controls',
    tag: 'wokwi-membrane-keypad',
    attrs: { connector: 'true' },
    device: { kind: 'keypad', pins: KEYPAD_PINS },
    controls: {
      events: ['button-press', 'button-release'],
      read: (el) => {
        const pressed: Set<string> = Reflect.get(el, 'pressedKeys');
        return Object.fromEntries(KEYPAD_KEYS.map((key) => [key, Number(pressed.has(key))]));
      },
    },
  },
  dialer: {
    label: 'Telephone dial',
    category: 'Controls',
    tag: 'wokwi-rotary-dialer',
    device: { kind: 'dialer', pins: ['GND', 'DIAL', 'PULSE'] },
    controls: {
      // It turns to the stop, goes back, and arrives.
      events: ['dial-start', 'dial', 'dial-end'],
      read: (_, event) => {
        const digit = event instanceof CustomEvent ? Number(event.detail.digit) : 0;
        return {
          turned: Number(event.type !== 'dial-end'),
          returning: event.type === 'dial' ? digit || 10 : 0,
        };
      },
    },
    grip: { area: '.text text' },
  },
  irRemote: {
    label: 'Infrared remote',
    category: 'Controls',
    tag: 'wokwi-ir-remote',
    isRemote: true,
    controls: {
      events: ['button-press', 'button-release'],
      read: (_, event) => {
        const detail: unknown = event instanceof CustomEvent ? event.detail : null;
        const code = detail instanceof Object ? Reflect.get(detail, 'irCode') : null;
        return { code: event.type === 'button-press' && typeof code === 'number' ? code : 0 };
      },
    },
    grip: {
      area: '[data-btn]',
      release: (el) => {
        const active = el.shadowRoot?.querySelector('.active');
        if (!active) return;
        active.classList.remove('active');
        el.dispatchEvent(new CustomEvent('button-release'));
      },
    },
  },
  potentiometer: potentiometer('Potentiometer', 'wokwi-potentiometer', {
    area: '#knob',
    release: (el) => Reflect.set(el, 'pressed', false),
  }),
  slidePotentiometer: potentiometer('Slide potentiometer', 'wokwi-slide-potentiometer', {
    area: '#tip',
  }),
  joystick: {
    label: 'Joystick',
    category: 'Controls',
    tag: 'wokwi-analog-joystick',
    power: VCC_GND,
    contacts: ({ pressed }) => (pressed ? [['SEL', 'GND']] : []),
    // Both axes rest in the middle. Up and left give the highest values.
    dividers: ({ x = 0, y = 0 }) => [
      { ends: ['GND', 'VCC'], tap: 'HORZ', position: (x + 1) / 2 },
      { ends: ['GND', 'VCC'], tap: 'VERT', position: (y + 1) / 2 },
    ],
    controls: {
      events: ['input', 'button-press', 'button-release'],
      read: (el) => ({
        x: numberOf(el, 'xValue'),
        y: numberOf(el, 'yValue'),
        pressed: numberOf(el, 'pressed'),
      }),
    },
    grip: {
      area: '.controls',
      release: (el) => {
        Object.assign(el, { xValue: 0, yValue: 0, pressed: false });
        el.dispatchEvent(new InputEvent('input'));
      },
    },
  },
  lightSensor: {
    label: 'Light sensor',
    category: 'Sensors',
    tag: 'wokwi-photoresistor-sensor',
    power: VCC_GND,
    settings: [
      { name: 'light', label: 'Light', unit: '%', min: 0, max: 100, step: 1, initial: 70 },
    ],
    // As on the real module, more light gives a lower voltage, and the digital output goes low.
    dividers: ({ light = 70 }) => [{ ends: ['GND', 'VCC'], tap: 'AO', position: 1 - light / 100 }],
    contacts: ({ light = 70 }) => [['DO', light > 50 ? 'GND' : 'VCC']],
    visual: (level) => {
      const ledPower = glow(level('VCC'), level('GND')) > 0;
      return { ledPower, ledDO: ledPower && level('DO') === 0 };
    },
  },
  thermistor: {
    label: 'Temperature probe (NTC)',
    category: 'Sensors',
    tag: 'wokwi-ntc-temperature-sensor',
    power: VCC_GND,
    settings: [
      {
        name: 'temperature',
        label: 'Temperature',
        unit: '°C',
        min: -24,
        max: 80,
        step: 1,
        initial: 24,
      },
    ],
    dividers: ({ temperature = 24 }) => [
      { ends: ['GND', 'VCC'], tap: 'OUT', position: thermistorPosition(temperature) },
    ],
  },
  tmp36: {
    ...component('tmp36'),
    power: VCC_GND,
    settings: [
      {
        name: 'temperature',
        label: 'Temperature',
        unit: '°C',
        min: -40,
        max: 125,
        step: 1,
        initial: 24,
      },
    ],
    dividers: ({ temperature = 24 }, supplyVolts) => [
      { ends: ['GND', 'VCC'], tap: 'VOUT', position: tmp36Volts(temperature) / supplyVolts() },
    ],
  },
  soilSensor: {
    ...component('soil-moisture-sensor'),
    power: VCC_GND,
    settings: [
      { name: 'moisture', label: 'Moisture', unit: '%', min: 0, max: 100, step: 1, initial: 30 },
    ],
    // Its transistor keeps a part of the voltage, so that even in water it gives about 880 of 1023.
    dividers: ({ moisture = 30 }) => [
      { ends: ['GND', 'VCC'], tap: 'SIG', position: 0.86 * (moisture / 100) },
    ],
  },
  gasSensor: {
    label: 'Gas sensor',
    category: 'Sensors',
    tag: 'wokwi-gas-sensor',
    power: VCC_GND,
    settings: [{ name: 'gas', label: 'Gas', unit: '%', min: 0, max: 100, step: 1, initial: 10 }],
    dividers: ({ gas = 10 }) => [{ ends: ['GND', 'VCC'], tap: 'AOUT', position: gas / 100 }],
    contacts: ({ gas = 10 }) => [comparator(gas > 50)],
    visual: (level) => ({
      ledPower: isPowered(level),
      ledD0: isPowered(level) && level('DOUT') === 0,
    }),
  },
  flameSensor: {
    label: 'Flame sensor',
    category: 'Sensors',
    tag: 'wokwi-flame-sensor',
    power: VCC_GND,
    settings: [{ name: 'flame', label: 'Flame', unit: '%', min: 0, max: 100, step: 1, initial: 0 }],
    // The brighter the flame, the lower the voltage.
    dividers: ({ flame = 0 }) => [{ ends: ['GND', 'VCC'], tap: 'AOUT', position: 1 - flame / 100 }],
    contacts: ({ flame = 0 }) => [comparator(flame > 50)],
    visual: (level) => ({
      ledPower: isPowered(level),
      ledSignal: isPowered(level) && level('DOUT') === 0,
    }),
  },
  presenceSensor: {
    label: 'Presence sensor (PIR)',
    category: 'Sensors',
    tag: 'wokwi-pir-motion-sensor',
    power: VCC_GND,
    settings: [yesOrNo('presence', 'Someone moves')],
    contacts: ({ presence }) => [['OUT', presence ? 'VCC' : 'GND']],
  },
  soundSensor: {
    ...soundSensor('Sound sensor', 'wokwi-small-sound-sensor', 1),
    device: { kind: 'smallMicrophone', pins: ['VCC', 'GND', 'AOUT'] },
    visual: (level) => ({
      ledPower: isPowered(level),
      ledSignal: isPowered(level) && level('DOUT') === level('VCC'),
    }),
  },
  bigSoundSensor: {
    ...soundSensor('Sensitive sound sensor', 'wokwi-big-sound-sensor', 2),
    device: { kind: 'bigMicrophone', pins: ['VCC', 'GND', 'AOUT'] },
    visual: (level) => ({
      led1: isPowered(level) && level('DOUT') === level('VCC'),
      led2: isPowered(level),
    }),
  },
  pulseSensor: {
    label: 'Heartbeat sensor',
    category: 'Sensors',
    tag: 'wokwi-heart-beat-sensor',
    power: VCC_GND,
    settings: [
      {
        name: 'rate',
        label: 'Heart rate',
        unit: 'bpm',
        min: 40,
        max: 200,
        step: 1,
        initial: 75,
      },
    ],
    device: { kind: 'pulseSensor', pins: ['VCC', 'GND', 'OUT'] },
  },
  tiltSwitch: {
    label: 'Tilt switch',
    category: 'Sensors',
    tag: 'wokwi-tilt-switch',
    power: VCC_GND,
    settings: [yesOrNo('tilted', 'Tilted')],
    contacts: ({ tilted }) => [['OUT', tilted ? 'VCC' : 'GND']],
  },
  reedSwitch: {
    ...component('reed-switch'),
    settings: [yesOrNo('magnet', 'Magnet nearby')],
    contacts: ({ magnet }) => (magnet ? [['1', '2']] : []),
  },
  dht22: {
    label: 'Temperature and humidity',
    category: 'Sensors',
    tag: 'wokwi-dht22',
    power: VCC_GND,
    settings: [
      {
        name: 'temperature',
        label: 'Temperature',
        unit: '°C',
        min: -40,
        max: 80,
        step: 0.5,
        initial: 24,
      },
      { name: 'humidity', label: 'Humidity', unit: '%', min: 0, max: 100, step: 1, initial: 50 },
    ],
    device: { kind: 'dht22', pins: ['VCC', 'SDA', 'GND'] },
  },
  distanceSensor: {
    label: 'Distance sensor',
    category: 'Sensors',
    tag: 'wokwi-hc-sr04',
    power: VCC_GND,
    settings: [
      { name: 'distance', label: 'Distance', unit: 'cm', min: 2, max: 400, step: 1, initial: 50 },
    ],
    device: { kind: 'hcsr04', pins: ['VCC', 'TRIG', 'ECHO', 'GND'] },
  },
  irReceiver: {
    label: 'Infrared receiver',
    category: 'Sensors',
    tag: 'wokwi-ir-receiver',
    power: VCC_GND,
    device: { kind: 'irReceiver', pins: ['GND', 'VCC', 'DAT'], hearsRemote: true },
  },
  weightSensor: {
    label: 'Weight sensor (HX711)',
    category: 'Sensors',
    tag: 'wokwi-hx711',
    power: VCC_GND,
    attrs: { type: '5kg' },
    settings: [
      { name: 'weight', label: 'Weight', unit: 'g', min: 0, max: 5000, step: 10, initial: 0 },
    ],
    device: { kind: 'hx711', pins: ['VCC', 'DT', 'SCK', 'GND'] },
  },
  motionSensor: {
    label: 'Motion sensor (MPU6050)',
    category: 'Sensors',
    tag: 'wokwi-mpu6050',
    power: VCC_GND,
    settings: [
      { name: 'roll', label: 'Roll', unit: '°', min: -180, max: 180, step: 1, initial: 0 },
      { name: 'pitch', label: 'Pitch', unit: '°', min: -90, max: 90, step: 1, initial: 0 },
      { name: 'turnX', label: 'Turn X', unit: '°/s', min: -500, max: 500, step: 5, initial: 0 },
      { name: 'turnY', label: 'Turn Y', unit: '°/s', min: -500, max: 500, step: 5, initial: 0 },
      { name: 'turnZ', label: 'Turn Z', unit: '°/s', min: -500, max: 500, step: 5, initial: 0 },
    ],
    device: { kind: 'mpu6050', pins: ['VCC', 'GND', 'SDA', 'SCL', 'AD0'] },
    visual: (level) => ({ led1: level('VCC') === 1 && level('GND') === 0 }),
  },
  clock: {
    label: 'Clock (DS1307)',
    category: 'Sensors',
    tag: 'wokwi-ds1307',
    power: { plus: ['5V'], ground: 'GND' },
    device: { kind: 'ds1307', pins: ['5V', 'GND', 'SDA', 'SCL', 'SQW'] },
  },
  servo: {
    label: 'Servo',
    category: 'Outputs',
    tag: 'wokwi-servo',
    power: { plus: ['V+'], ground: 'GND' },
    device: { kind: 'servo', pins: ['GND', 'V+', 'PWM'] },
    visual: (_, device) => ({ angle: device?.kind === 'servo' ? device.angle : 0 }),
  },
  buzzer: {
    label: 'Buzzer',
    category: 'Outputs',
    tag: 'wokwi-buzzer',
    device: { kind: 'buzzer', pins: ['1', '2'] },
    visual: (_, device) => ({
      hasSignal: device?.kind === 'buzzer' && device.frequency !== null,
    }),
  },
  lcd: {
    label: 'LCD 16×2',
    category: 'Outputs',
    tag: 'wokwi-lcd1602',
    power: { plus: ['VDD'], ground: 'VSS' },
    device: {
      kind: 'lcd1602',
      pins: ['VSS', 'VDD', 'RS', 'RW', 'E', 'D0', 'D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7'],
    },
    visual: (level, device) => ({
      backlight: glow(level('A'), level('K')) > 0,
      ...lcdScreen(device?.kind === 'lcd1602' && device.on ? device : null),
    }),
  },
  lcdI2c: {
    label: 'LCD 16×2 (I2C)',
    category: 'Outputs',
    tag: 'wokwi-lcd1602',
    power: VCC_GND,
    attrs: { pins: 'i2c' },
    device: { kind: 'lcd1602i2c', pins: ['GND', 'VCC', 'SDA', 'SCL'] },
    visual: (_, device) => {
      const state = device?.kind === 'lcd1602' ? device : null;
      return { backlight: state?.backlight === true, ...lcdScreen(state?.on ? state : null) };
    },
  },
  lcd2004: {
    label: 'LCD 20×4 (I2C)',
    category: 'Outputs',
    tag: 'wokwi-lcd2004',
    power: VCC_GND,
    attrs: { pins: 'i2c' },
    device: { kind: 'lcd2004i2c', pins: ['GND', 'VCC', 'SDA', 'SCL'] },
    visual: (_, device) => {
      const state = device?.kind === 'lcd1602' ? device : null;
      return { backlight: state?.backlight === true, ...lcdScreen(state?.on ? state : null, 80) };
    },
  },
  stepper: {
    label: 'Stepper motor',
    category: 'Outputs',
    tag: 'wokwi-stepper-motor',
    attrs: { arrow: '#d8dee9' },
    device: { kind: 'stepper', pins: ['A-', 'A+', 'B+', 'B-'] },
    visual: (_, device) => ({ angle: device?.kind === 'stepper' ? device.angle : 0 }),
  },
  dcMotor: {
    ...component('dc-motor'),
    // With one end open, no current flows.
    visual: (level) => {
      const [a, b] = [level('1'), level('2')];
      return { speed: a === null || b === null ? 0 : a - b };
    },
    fragile: {
      pins: ['1', '2'],
      problem: 'gets its power straight from a pin',
      advice: 'A real motor needs more current than a pin can give. Use a transistor or an L293D.',
    },
  },
  transistor: {
    ...component('npn-transistor'),
    // shortcut: any level at the base counts as PWM, so half the voltage switches it on half of the time.
    // It only switches loads between the supply and C, with E at GND.
    reacts: (level) => ({ on: level('E') === 0 ? (level('B') ?? 0) : 0 }),
    contacts: ({ on }) => (on === 1 ? [['C', 'E']] : []),
    drives: ({ on = 0 }) => Object.fromEntries(on > 0 && on < 1 ? [['C', 1 - on]] : []),
    fragile: {
      pins: ['B'],
      problem: 'has no resistor at its base',
      advice: 'Put 1 kΩ between the pin and B. Without it, a real pin or transistor can burn out.',
    },
  },
  diode: {
    ...component('rectifier-diode'),
    oneWay: ['A', 'C'],
    reacts: (level) => {
      const [anode, cathode] = [level('A'), level('C')];
      const conducts = anode === null ? cathode === 0 : cathode === null || anode > cathode;
      return { on: Number(conducts) };
    },
    contacts: ({ on }) => (on ? [['A', 'C']] : []),
  },
  motorDriver: {
    ...component('motor-driver-l293d'),
    power: VCC_GND,
    reacts: (level) => {
      const supply = isPowered(level) ? (level('VMOT') ?? 0) : 0;
      return Object.fromEntries([
        ['supply', supply],
        ...['EN1', 'EN2', 'IN1', 'IN2', 'IN3', 'IN4'].map((pin) => [pin, level(pin) ?? 0]),
      ]);
    },
    // A pair that is switched on for a part of the time gives its motor that part of the voltage.
    drives: ({ supply = 0, ...state }) =>
      Object.fromEntries(
        DRIVER_CHANNELS.filter(({ enable }) => supply > 0 && state[enable]).map(({ n, enable }) => [
          `OUT${n}`,
          supply * (state[enable] ?? 0) * (state[`IN${n}`] ?? 0),
        ]),
      ),
    follows: ({ supply = 0, ...state }) =>
      DRIVER_CHANNELS.filter(({ enable }) => supply > 0 && state[enable] === 1).map(({ n }) => [
        `OUT${n}`,
        `IN${n}`,
      ]),
  },
  relay: {
    label: 'Relay',
    category: 'Outputs',
    tag: 'wokwi-ks2e-m-dc5',
    reacts: (level) => {
      const [a, b] = [level('COIL1'), level('COIL2')];
      return { on: Number(a !== null && b !== null && Math.abs(a - b) >= RELAY_THRESHOLD) };
    },
    contacts: ({ on }) => [
      ['P1', on ? 'NO1' : 'NC1'],
      ['P2', on ? 'NO2' : 'NC2'],
    ],
  },
  shiftRegister: {
    ...component('shift-register-74hc595'),
    power: VCC_GND,
    device: {
      kind: 'shiftRegister',
      pins: ['VCC', 'GND', 'DS', 'SHCP', 'STCP', 'MR', 'OE'],
      chain: { input: 'DS', output: 'Q7S', count: 8 },
    },
    // shortcut: they follow the screen, about 60 times a second, which is enough for LEDs and relays.
    contacts: (state) =>
      state.on ? REGISTER_OUTPUTS.map((q): [string, string] => [q, state[q] ? 'VCC' : 'GND']) : [],
  },
  oled: {
    label: 'OLED display',
    category: 'Outputs',
    tag: 'wokwi-ssd1306',
    power: { plus: ['VIN', '3V3'], ground: 'GND' },
    device: { kind: 'ssd1306', pins: ['GND', 'VIN', '3V3', 'DATA', 'CLK'] },
    visual: (_, device) => ({
      imageData: oledImage(device?.kind === 'ssd1306' ? device : null),
    }),
  },
  colorScreen: {
    label: 'Colour screen (ILI9341)',
    category: 'Outputs',
    tag: 'wokwi-ili9341',
    power: VCC_GND,
    device: {
      kind: 'ili9341',
      pins: ['VCC', 'GND', 'CS', 'RST', 'D/C', 'MOSI', 'SCK', 'LED', 'MISO'],
    },
    draw: drawColorScreen,
  },
  sdCard: {
    label: 'microSD card',
    category: 'Outputs',
    tag: 'wokwi-microsd-card',
    power: VCC_GND,
    device: { kind: 'sdCard', pins: ['VCC', 'GND', 'CS', 'DI', 'DO', 'SCK'], hasFiles: true },
  },
  resistor: {
    label: 'Resistor',
    category: 'Resistors',
    tag: 'wokwi-resistor',
    attrs: bands(FIRST_OHMS),
    resistance: { pins: ['1', '2'], ohms: FIRST_OHMS, attrs: bands },
  },
} satisfies Record<string, PartDef>;

export type PartType = keyof typeof DEFINITIONS;

export const PARTS: Record<PartType, PartDef> = DEFINITIONS;

export const PART_TYPES = Object.keys(PARTS) as PartType[];

export const partDef = (type: PartType): PartDef => PARTS[type];

/** What a sensor measures, by name. */
export const settingsOf = (type: PartType, state: PartState = {}): PartState =>
  Object.fromEntries(
    (partDef(type).settings ?? []).map(({ name, initial }) => [name, state[name] ?? initial]),
  );

export type Language = 'arduino' | 'python';

/** The board that a circuit's program is for: the first one, as only one can run. */
export const boardOf = <T extends { type: PartType }>(parts: T[]) =>
  parts.find(({ type }) => partDef(type).board);

export function languageOf(parts: { type: PartType }[]): Language {
  const board = boardOf(parts);
  return (board && partDef(board.type).board?.language) ?? 'arduino';
}

/** What to call a part, which for a resistor depends on its value. */
export function labelOf({ type, ohms }: { type: PartType; ohms?: number }): string {
  const { label, resistance } = partDef(type);
  return resistance ? `${formatOhms(ohms ?? resistance.ohms)} resistor` : label;
}
