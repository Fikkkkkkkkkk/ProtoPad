import featherEsp32 from '../../components/adafruit-feather-esp32-v2/definition.json';
import featherRp2040 from '../../components/adafruit-feather-rp2040/definition.json';
import metroMini from '../../components/adafruit-metro-mini/definition.json';
import uno from '../../components/arduino-uno/definition.json';
import dcMotor from '../../components/dc-motor/definition.json';
import breadboard from '../../components/half-breadboard/definition.json';
import led from '../../components/led-5mm/definition.json';
import motorDriver from '../../components/motor-driver-l293d/definition.json';
import transistor from '../../components/npn-transistor/definition.json';
import raspberryPi from '../../components/raspberry-pi-4b/definition.json';
import pico from '../../components/raspberry-pi-pico/definition.json';
import raspberryPiZero from '../../components/raspberry-pi-zero/definition.json';
import diode from '../../components/rectifier-diode/definition.json';
import reedSwitch from '../../components/reed-switch/definition.json';
import shiftRegister from '../../components/shift-register-74hc595/definition.json';
import soilSensor from '../../components/soil-moisture-sensor/definition.json';
import pushbutton from '../../components/tactile-pushbutton/definition.json';
import tmp36 from '../../components/tmp36/definition.json';

export const PIN_TYPES = ['digital', 'analog', 'power', 'ground', 'control', 'passive'] as const;

/** All positions and lengths are in steps of the grid. */
export interface ComponentPin {
  name: string;
  type: (typeof PIN_TYPES)[number];
  x: number;
  y: number;
}

/** What a part does in a circuit. */
export type Electrical =
  /** With sockets it lies beside a breadboard. Otherwise it has legs that plug in. */
  | { model: 'board'; board: string; sockets: boolean; supplies: Record<string, number> }
  | { model: 'led'; anode: string; cathode: string }
  | { model: 'switch'; joins: [string, string] }
  /** What it does is in the registry. */
  | { model: 'module' }
  /** Legs of other parts plug into its pins. */
  | { model: 'holes' };

/** The contents of a component's `definition.json`. */
export interface ComponentDefinition {
  name: string;
  category: string;
  size: { width: number; height: number };
  pins: ComponentPin[];
  electrical: Electrical;
  /** Small lights on a board, each shining along with a pin. */
  lamps?: {
    pin: string;
    /** Whether the pin is not on the outside of the board. */
    isInternal?: boolean;
    x: number;
    y: number;
    width: number;
    height: number;
    color: string;
  }[];
  /** The end of a motor's axle, seen from the side. */
  shaft?: { x: number; y: number; width: number; height: number };
  /** Where the light of a lamp comes from. */
  light?: { x: number; y: number; radius: number };
  /** Colours that the part comes in. */
  tints?: Record<string, string>;
}

/** Checks what TypeScript cannot see in a JSON file. */
export function checkDefinition(definition: unknown): ComponentDefinition {
  const checked = definition as ComponentDefinition;
  const { name, size, pins, electrical, lamps = [] } = checked;
  const fail = (problem: string) => {
    throw new Error(`Component ${name}: ${problem}`);
  };
  const names = new Set(pins.map((pin) => pin.name));
  if (names.size !== pins.length) fail('two pins have the same name');
  for (const pin of pins) {
    if (!PIN_TYPES.includes(pin.type)) fail(`pin ${pin.name} has unknown type ${pin.type}`);
    if (!Number.isInteger(pin.x) || !Number.isInteger(pin.y))
      fail(`pin ${pin.name} is off the grid`);
    if (pin.x < 0 || pin.y < 0 || pin.x > size.width || pin.y > size.height) {
      fail(`pin ${pin.name} is outside the drawing`);
    }
  }
  const used = lamps.filter((lamp) => !lamp.isInternal).map((lamp) => lamp.pin);
  if (electrical.model === 'led') used.push(electrical.anode, electrical.cathode);
  else if (electrical.model === 'switch') used.push(...electrical.joins);
  else if (!['board', 'holes', 'module'].includes(electrical.model))
    fail('unknown electrical model');
  for (const pin of used) if (!names.has(pin)) fail(`there is no pin ${pin}`);
  return checked;
}

/** By the name of their folder in `components/`. */
export const COMPONENTS = {
  'rectifier-diode': checkDefinition(diode),
  'dc-motor': checkDefinition(dcMotor),
  'motor-driver-l293d': checkDefinition(motorDriver),
  'npn-transistor': checkDefinition(transistor),
  'adafruit-feather-esp32-v2': checkDefinition(featherEsp32),
  'adafruit-feather-rp2040': checkDefinition(featherRp2040),
  'adafruit-metro-mini': checkDefinition(metroMini),
  'raspberry-pi-zero': checkDefinition(raspberryPiZero),
  'reed-switch': checkDefinition(reedSwitch),
  'shift-register-74hc595': checkDefinition(shiftRegister),
  'soil-moisture-sensor': checkDefinition(soilSensor),
  tmp36: checkDefinition(tmp36),
  'arduino-uno': checkDefinition(uno),
  'half-breadboard': checkDefinition(breadboard),
  'led-5mm': checkDefinition(led),
  'raspberry-pi-4b': checkDefinition(raspberryPi),
  'raspberry-pi-pico': checkDefinition(pico),
  'tactile-pushbutton': checkDefinition(pushbutton),
};

export type ComponentId = keyof typeof COMPONENTS;

/** The custom element that draws a component. */
export const tagOf = (id: ComponentId) => `protopad-${id}`;
